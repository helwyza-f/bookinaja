package review

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct{ service *Service }

func NewHandler(s *Service) *Handler { return &Handler{service: s} }

func customerID(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, silakan login kembali"})
		return uuid.Nil, false
	}
	id, err := uuid.Parse(raw.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID pelanggan tidak valid"})
		return uuid.Nil, false
	}
	return id, true
}

// Create POST /user/me/reviews
func (h *Handler) Create(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	var req CreateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data ulasan tidak lengkap"})
		return
	}
	rv, err := h.service.Create(c.Request.Context(), cid, req)
	if err != nil {
		if errors.Is(err, ErrNotEligible) {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return
		}
		if errors.Is(err, ErrBadRating) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Ulasan tersimpan", "review": rv})
}

// ListMine GET /user/me/reviews
func (h *Handler) ListMine(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	items, err := h.service.ListMine(c.Request.Context(), cid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// ListPending GET /user/me/reviews/pending
func (h *Handler) ListPending(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	items, err := h.service.ListPending(c.Request.Context(), cid, 20)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// GetForBooking GET /user/me/bookings/:id/review
func (h *Handler) GetForBooking(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	bid, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID booking tidak valid"})
		return
	}
	rv, err := h.service.GetByBooking(c.Request.Context(), cid, bid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"review": rv})
}

// PublicAggregates GET /public/tenants/review-aggregates?ids=a,b,c
// Agregat rating banyak tenant untuk kartu discover (satu request).
func (h *Handler) PublicAggregates(c *gin.Context) {
	raw := strings.Split(c.Query("ids"), ",")
	ids := make([]string, 0, len(raw))
	for _, s := range raw {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if _, err := uuid.Parse(s); err == nil {
			ids = append(ids, s)
		}
	}
	aggs, err := h.service.AggregateBatch(c.Request.Context(), ids)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"aggregates": aggs})
}

// PublicList GET /public/tenants/:tenantId/reviews — ulasan + agregat rating.
func (h *Handler) PublicList(c *gin.Context) {
	tid, err := uuid.Parse(c.Param("tenantId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tenant tidak valid"})
		return
	}
	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if parsed, e := strconv.Atoi(raw); e == nil {
			limit = parsed
		}
	}
	items, agg, err := h.service.ListForTenant(c.Request.Context(), tid, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "average": agg.Average, "count": agg.Count})
}
