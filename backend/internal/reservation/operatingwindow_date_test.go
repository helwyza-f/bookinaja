package reservation

import (
	"context"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// GetOperatingWindowForDate harus memetakan kolom hasil resolusi (override >
// weekly > base) dan mengirim weekday + tanggal lokal yang benar sebagai arg.
func TestGetOperatingWindowForDate_MapsRowAndArgs(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	defer db.Close()
	repo := NewRepository(sqlx.NewDb(db, "sqlmock"))

	tenantID := uuid.New()
	// 2024-01-04 = Kamis → weekday 4; anggap tenant tutup hari itu.
	localDate := time.Date(2024, 1, 4, 10, 0, 0, 0, time.UTC)

	rows := sqlmock.NewRows([]string{"is_closed", "is_24h", "open_time", "close_time"}).
		AddRow(true, false, "16:00", "22:00")
	mock.ExpectQuery("tenant_date_overrides").
		WithArgs(tenantID, 4, "2024-01-04").
		WillReturnRows(rows)

	open, closeT, is24h, isClosed, err := repo.GetOperatingWindowForDate(context.Background(), tenantID, localDate)
	if err != nil {
		t.Fatalf("GetOperatingWindowForDate error = %v", err)
	}
	if !isClosed {
		t.Fatalf("isClosed = false, want true (Kamis libur)")
	}
	if is24h {
		t.Fatalf("is24h = true, want false")
	}
	if open != "16:00" || closeT != "22:00" {
		t.Fatalf("window = (%q,%q), want (16:00,22:00)", open, closeT)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}
