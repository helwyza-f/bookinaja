package sales

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/pricing"
	"github.com/jmoiron/sqlx"
)

func TestComputeOrderPricingUsesFrozenRules(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	xdb := sqlx.NewDb(db, "sqlmock")
	r := NewRepository(xdb)
	orderID, tenantID := uuid.New(), uuid.New()
	raw, err := json.Marshal([]pricing.Rule{{Name: "Saat order dibuat", Active: true, Scope: "all",
		StartMinute: 14 * 60, EndMinute: 17 * 60, EffectType: "percent", EffectValue: -20}})
	if err != nil {
		t.Fatal(err)
	}
	mock.ExpectBegin()
	mock.ExpectQuery("SELECT so.tenant_id AS tenant_id").WithArgs(orderID).WillReturnRows(
		sqlmock.NewRows([]string{"tenant_id", "created_at", "pricing_rule_config_snapshot", "pricing_rule_snapshot", "pricing_rule_discount", "pricing_rule_timezone", "subtotal"}).
			AddRow(tenantID, time.Date(2024, 1, 1, 15, 0, 0, 0, time.UTC), raw, nil, 0.0, "UTC", 100.0),
	)
	tx, err := xdb.BeginTxx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	delta, snapshot, config, base, err := r.computeOrderPricingTx(context.Background(), tx, orderID)
	if err != nil {
		t.Fatal(err)
	}
	if delta != -20 || base != 100 || snapshot == nil || config == nil {
		t.Fatalf("delta=%v base=%v snapshot=%v config=%v", delta, base, snapshot, config)
	}
	mock.ExpectRollback()
	_ = tx.Rollback()
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestLegacyOrderRulesFreezeRecordedDelta(t *testing.T) {
	rules, err := legacyOrderRules(pricing.JSONB(`[{"name":"Happy hour","delta":-19.5}]`), -20)
	if err != nil {
		t.Fatal(err)
	}
	eff, applied := pricing.Apply(rules, uuid.Nil, time.Date(2024, 1, 1, 23, 0, 0, 0, time.UTC), 100, false)
	if eff != 80 || len(applied) != 1 || applied[0].Name != "Happy hour" {
		t.Fatalf("effective=%v applied=%+v", eff, applied)
	}
}

func TestCreateOrderStoresEmptyRuleSnapshotWhenFeatureUnavailable(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	r := NewRepository(sqlx.NewDb(db, "sqlmock"))
	tenantID := uuid.New()
	mock.ExpectQuery("SELECT COALESCE\\(timezone").WithArgs(tenantID).WillReturnRows(
		sqlmock.NewRows([]string{"timezone"}).AddRow("Asia/Jakarta"),
	)
	mock.ExpectExec("INSERT INTO sales_orders").WillReturnResult(sqlmock.NewResult(1, 1))
	created, err := r.CreateOrder(context.Background(), Order{ID: uuid.New(), TenantID: tenantID, CreatedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	if string(created.PricingRuleConfigSnapshot) != "[]" || created.PricingRuleTimezone == nil || *created.PricingRuleTimezone != "Asia/Jakarta" {
		t.Fatalf("snapshot=%s timezone=%v", created.PricingRuleConfigSnapshot, created.PricingRuleTimezone)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
