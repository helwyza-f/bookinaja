package sales

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/customer"
	"github.com/helwiza/backend/internal/middleware"
	"github.com/helwiza/backend/internal/tables"
)

func TestGuestOrderOnlyScopesAccess(t *testing.T) {
	customerID, tenantID, orderID := uuid.New(), uuid.New(), uuid.New()
	order := &Order{ID: orderID, TenantID: tenantID, CustomerID: &customerID}
	orderToken, err := issueGuestOrderToken(order)
	if err != nil {
		t.Fatal(err)
	}
	claims := jwt.MapClaims{}
	if _, _, err := jwt.NewParser().ParseUnverified(orderToken, claims); err != nil {
		t.Fatal(err)
	}
	if _, exists := claims["customer_id"]; exists {
		t.Fatal("guest order token must not include a customer session claim")
	}

	accountToken, err := customer.GenerateAuthToken(customerID.String(), tenantID.String(), "", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/guest-orders/:id", GuestOrderOnly, func(c *gin.Context) {
		if c.GetString("customerID") != customerID.String() || c.GetString("tenantID") != tenantID.String() {
			t.Error("order context does not match token")
		}
		c.Status(http.StatusOK)
	})

	router.GET("/user/me", middleware.AuthMiddleware(nil), func(c *gin.Context) {
		t.Error("guest order credentials reached the authenticated account handler")
	})
	req := httptest.NewRequest(http.MethodGet, "/user/me", nil)
	req.Header.Set("Authorization", "Bearer "+orderToken)
	resp := httptest.NewRecorder()
	router.ServeHTTP(resp, req)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("guest order token used on account route: got %d", resp.Code)
	}

	for _, tc := range []struct {
		name  string
		id    uuid.UUID
		token string
		want  int
	}{
		{"own order", orderID, orderToken, http.StatusOK},
		{"other order", uuid.New(), orderToken, http.StatusForbidden},
		{"customer session", orderID, accountToken, http.StatusUnauthorized},
		{"no session", orderID, "", http.StatusUnauthorized},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/guest-orders/"+tc.id.String(), nil)
			req.Header.Set("Authorization", "Bearer "+tc.token)
			resp := httptest.NewRecorder()
			router.ServeHTTP(resp, req)
			if resp.Code != tc.want {
				t.Fatalf("got %d, want %d", resp.Code, tc.want)
			}
		})
	}
}

type qrTableValidator struct {
	TableValidator
	table *tables.ResolvedTable
}

func (v qrTableValidator) Resolve(context.Context, string) (*tables.ResolvedTable, error) {
	return v.table, nil
}

func TestSelfOrderTableRequiresValidMatchingQR(t *testing.T) {
	tenantID, tableID := uuid.New(), uuid.New()
	s := &Service{tables: qrTableValidator{table: &tables.ResolvedTable{
		TenantID: tenantID, TableID: tableID, AllowsDineIn: true,
	}}}
	if table, err := s.selfOrderTable(context.Background(), tenantID, "", "table-qr"); err != nil || table == nil || *table != tableID {
		t.Fatalf("valid table = %v, error = %v", table, err)
	}
	if table, err := s.selfOrderTable(context.Background(), uuid.New(), tableID.String(), "table-qr"); err == nil || table != nil {
		t.Fatalf("cross-tenant QR must fail: table = %v, error = %v", table, err)
	}
	s.tables = qrTableValidator{}
	if table, err := s.selfOrderTable(context.Background(), tenantID, tableID.String(), "inactive-qr"); err == nil || table != nil {
		t.Fatalf("inactive QR must not use table ID fallback: table = %v, error = %v", table, err)
	}
	if table, err := s.selfOrderTable(context.Background(), tenantID, "", ""); err != nil || table != nil {
		t.Fatalf("regular takeaway = %v, error = %v", table, err)
	}
}
