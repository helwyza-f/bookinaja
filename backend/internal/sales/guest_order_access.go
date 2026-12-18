package sales

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/security"
)

type guestOrderClaims struct {
	OrderCustomerID uuid.UUID `json:"order_customer_id"`
	OrderTenantID   uuid.UUID `json:"order_tenant_id"`
	jwt.RegisteredClaims
}

// GuestOrderAccessTTL = umur akses pesanan tamu (sesi perangkat tanpa OTP).
// Token hanya membuka SATU pesanan, bukan akun pelanggan.
const GuestOrderAccessTTL = 30 * 24 * time.Hour

func issueGuestOrderToken(order *Order) (string, error) {
	if order == nil || order.CustomerID == nil {
		return "", errors.New("data akses pesanan tidak tersedia")
	}
	claims := guestOrderClaims{
		OrderCustomerID: *order.CustomerID,
		OrderTenantID:   order.TenantID,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   order.ID.String(),
			Audience:  jwt.ClaimStrings{security.GuestOrderAudience},
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(GuestOrderAccessTTL)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(security.JWTSecret()))
}

func GuestOrderOnly(c *gin.Context) {
	bearer, _ := strings.CutPrefix(c.GetHeader("Authorization"), "Bearer ")
	claims := new(guestOrderClaims)
	token, err := jwt.ParseWithClaims(bearer, claims, func(*jwt.Token) (any, error) {
		return []byte(security.JWTSecret()), nil
	}, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithAudience(security.GuestOrderAudience), jwt.WithExpirationRequired())
	if err != nil || !token.Valid || claims.OrderCustomerID == uuid.Nil || claims.OrderTenantID == uuid.Nil {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Akses pesanan tidak valid atau sudah kedaluwarsa"})
		return
	}
	if claims.Subject != c.Param("id") {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Akses hanya berlaku untuk pesanan ini"})
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Set("customerID", claims.OrderCustomerID.String())
	c.Set("tenantID", claims.OrderTenantID.String())
	c.Set("authType", "guest_order")
	c.Next()
}

func (s *Service) selfOrderTable(ctx context.Context, tenantID uuid.UUID, rawID, token string) (*uuid.UUID, error) {
	if token = strings.TrimSpace(token); token != "" {
		if s.tables == nil {
			return nil, errors.New("fitur pesan di meja belum aktif")
		}
		table, err := s.tables.Resolve(ctx, token)
		if err != nil || table == nil || table.TenantID != tenantID || !table.AllowsDineIn {
			return nil, errors.New("Meja ini tidak dapat menerima pesanan. Scan ulang QR meja atau hubungi staf.")
		}
		return &table.TableID, nil
	}
	if rawID = strings.TrimSpace(rawID); rawID != "" {
		id, err := uuid.Parse(rawID)
		if err != nil {
			return nil, errors.New("table_id tidak valid")
		}
		return &id, nil
	}
	return nil, nil
}
