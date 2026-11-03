package promo

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

func (h *Handler) List(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	items, err := h.service.List(c.Request.Context(), tenantID, ListFilter{
		Search: c.Query("search"),
		Status: c.Query("status"),
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil promo"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// PublicPromo = DTO ringkas promo aktif untuk ditampilkan ke customer.
type PublicPromo struct {
	Code              string `json:"code"`
	Name              string `json:"name"`
	Description       string `json:"description"`
	DiscountType      string `json:"discount_type"`
	DiscountValue     int64  `json:"discount_value"`
	MaxDiscountAmount *int64 `json:"max_discount_amount,omitempty"`
	MinBookingAmount  *int64 `json:"min_booking_amount,omitempty"`
	Label             string `json:"label"`
}

// PublicListActive GET /public/promos/active?tenant_id=&resource_id=
// Daftar promo aktif tenant untuk dipilih customer saat booking. Bila
// resource_id diberikan, promo yang dibatasi resource lain disaring.
func (h *Handler) PublicListActive(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	var resourceID *uuid.UUID
	if raw := strings.TrimSpace(c.Query("resource_id")); raw != "" {
		if rid, e := uuid.Parse(raw); e == nil {
			resourceID = &rid
		}
	}
	items, err := h.service.List(c.Request.Context(), tenantID, ListFilter{Status: "active"})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil promo"})
		return
	}
	out := make([]PublicPromo, 0, len(items))
	for i := range items {
		p := &items[i]
		if resourceID != nil && len(p.ResourceIDs) > 0 {
			eligible := false
			for _, rid := range p.ResourceIDs {
				if rid == *resourceID {
					eligible = true
					break
				}
			}
			if !eligible {
				continue
			}
		}
		if p.UsageLimitTotal != nil && p.UsageCount >= *p.UsageLimitTotal {
			continue
		}
		out = append(out, PublicPromo{
			Code:              p.Code,
			Name:              p.Name,
			Description:       p.Description,
			DiscountType:      p.DiscountType,
			DiscountValue:     p.DiscountValue,
			MaxDiscountAmount: p.MaxDiscountAmount,
			MinBookingAmount:  p.MinBookingAmount,
			Label:             promoLabel(p),
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

func (h *Handler) GetByID(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	promoID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id promo tidak valid"})
		return
	}
	item, err := h.service.GetByID(c.Request.Context(), tenantID, promoID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "promo tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, item)
}

func (h *Handler) ListRedemptions(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	promoID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id promo tidak valid"})
		return
	}
	items, err := h.service.ListRedemptions(c.Request.Context(), tenantID, promoID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil histori promo"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) Create(c *gin.Context) {
	h.upsert(c, nil)
}

func (h *Handler) Update(c *gin.Context) {
	promoID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id promo tidak valid"})
		return
	}
	h.upsert(c, &promoID)
}

func (h *Handler) UpdateStatus(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	promoID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id promo tidak valid"})
		return
	}
	var req struct {
		IsActive bool `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload status tidak valid"})
		return
	}
	actorID := userUUIDFromContext(c)
	if err := h.service.UpdateStatus(c.Request.Context(), tenantID, promoID, req.IsActive, actorID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memperbarui status promo"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "status promo diperbarui"})
}

// POSAvailable GET /sales-orders/available-promos?subtotal=&customer_id=
// Daftar promo yang bisa dipilih kasir tanpa mengetik kode.
func (h *Handler) POSAvailable(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	subtotal, _ := strconv.ParseFloat(strings.TrimSpace(c.Query("subtotal")), 64)
	var customerID *uuid.UUID
	if raw := strings.TrimSpace(c.Query("customer_id")); raw != "" {
		if id, err := uuid.Parse(raw); err == nil {
			customerID = &id
		}
	}
	// Booking admin: resource_id + start_time (RFC3339) agar promo per-resource
	// & batas hari/jam ikut dievaluasi. Kasir tak mengirim keduanya.
	var resourceID uuid.UUID
	if raw := strings.TrimSpace(c.Query("resource_id")); raw != "" {
		resourceID, _ = uuid.Parse(raw)
	}
	var start time.Time
	if raw := strings.TrimSpace(c.Query("start_time")); raw != "" {
		start, _ = time.Parse(time.RFC3339, raw)
	}
	items, err := h.service.ListForPOS(c.Request.Context(), tenantID, subtotal, customerID, resourceID, start)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil promo kasir"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) Delete(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	promoID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id promo tidak valid"})
		return
	}
	switch err := h.service.Delete(c.Request.Context(), tenantID, promoID, userUUIDFromContext(c)); {
	case err == nil:
		c.JSON(http.StatusOK, gin.H{"message": "promo dihapus"})
	case errors.Is(err, ErrPromoInUse):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error(), "code": "PROMO_IN_USE"})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, gin.H{"error": "promo tidak ditemukan"})
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menghapus promo"})
	}
}

func (h *Handler) Preview(c *gin.Context) {
	var req PreviewReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload preview promo tidak valid"})
		return
	}
	if req.TenantID == uuid.Nil {
		if tenantID, ok := tenantUUIDFromContext(c); ok {
			req.TenantID = tenantID
		}
	}
	if req.TenantID == uuid.Nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant promo tidak valid"})
		return
	}
	res, err := h.service.Preview(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memvalidasi promo"})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) upsert(c *gin.Context, promoID *uuid.UUID) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	var req UpsertPromoReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data promo tidak valid"})
		return
	}
	item, err := h.service.Upsert(c.Request.Context(), tenantID, promoID, userUUIDFromContext(c), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	status := http.StatusCreated
	if promoID != nil {
		status = http.StatusOK
	}
	c.JSON(status, item)
}

func tenantUUIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("tenantID")
	if !exists {
		return uuid.Nil, false
	}
	switch value := raw.(type) {
	case uuid.UUID:
		return value, true
	case string:
		id, err := uuid.Parse(strings.TrimSpace(value))
		if err != nil {
			return uuid.Nil, false
		}
		return id, true
	default:
		return uuid.Nil, false
	}
}

func userUUIDFromContext(c *gin.Context) *uuid.UUID {
	raw, exists := c.Get("userID")
	if !exists {
		return nil
	}
	switch value := raw.(type) {
	case uuid.UUID:
		return &value
	case string:
		id, err := uuid.Parse(strings.TrimSpace(value))
		if err != nil {
			return nil
		}
		return &id
	default:
		return nil
	}
}
