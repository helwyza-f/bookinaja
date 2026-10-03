package membership

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func tenantUUIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("tenantID")
	if !exists {
		return uuid.Nil, false
	}
	switch v := raw.(type) {
	case uuid.UUID:
		return v, true
	case string:
		id, err := uuid.Parse(strings.TrimSpace(v))
		if err != nil {
			return uuid.Nil, false
		}
		return id, true
	default:
		return uuid.Nil, false
	}
}

// GET /admin/membership/program
func (h *Handler) GetProgram(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	p, err := h.service.GetProgram(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil program"})
		return
	}
	c.JSON(http.StatusOK, p)
}

// PUT /admin/membership/program
func (h *Handler) UpsertProgram(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	var req UpsertProgramReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	p, err := h.service.UpsertProgram(c.Request.Context(), tenantID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, p)
}

// GET /admin/memberships
func (h *Handler) ListMembers(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	rows, err := h.service.ListMembers(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil member"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// GET /admin/memberships/:id
func (h *Handler) MemberDetail(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id member tidak valid"})
		return
	}
	detail, err := h.service.MemberDetail(c.Request.Context(), tenantID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "member tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, detail)
}

// GET /user/me/memberships — kartu stempel pelanggan (app customer).
func (h *Handler) MyMemberships(c *gin.Context) {
	raw, ok := c.Get("customerID")
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	customerID, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	rows, err := h.service.ListCustomerMemberships(c.Request.Context(), customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil kartu stempel"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// GET /user/me/memberships/:id/history — histori stempel satu kartu (app customer).
func (h *Handler) MyMembershipHistory(c *gin.Context) {
	raw, ok := c.Get("customerID")
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	customerID, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	membershipID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id kartu tidak valid"})
		return
	}
	items, err := h.service.CustomerMembershipHistory(c.Request.Context(), membershipID, customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil histori"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// GET /admin/memberships/customer/:customerId — ringkasan utk detail pelanggan admin.
func (h *Handler) CustomerSummary(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	customerID, err := uuid.Parse(c.Param("customerId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id pelanggan tidak valid"})
		return
	}
	sum, err := h.service.Summary(c.Request.Context(), tenantID, customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil ringkasan"})
		return
	}
	c.JSON(http.StatusOK, sum)
}
