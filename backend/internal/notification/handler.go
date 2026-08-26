package notification

import (
	"net/http"
	"strconv"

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

// List GET /user/me/notifications?limit=50
func (h *Handler) List(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	items, err := h.service.ListForCustomer(c.Request.Context(), cid, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	unread, _ := h.service.CountUnread(c.Request.Context(), cid)
	c.JSON(http.StatusOK, gin.H{"items": items, "unread": unread})
}

// UnreadCount GET /user/me/notifications/unread-count
func (h *Handler) UnreadCount(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	n, err := h.service.CountUnread(c.Request.Context(), cid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"unread": n})
}

// MarkRead POST /user/me/notifications/read  body: {"id": "..."}
func (h *Handler) MarkRead(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	var req struct {
		ID string `json:"id" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID notifikasi wajib diisi"})
		return
	}
	id, err := uuid.Parse(req.ID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID notifikasi tidak valid"})
		return
	}
	if err := h.service.MarkRead(c.Request.Context(), cid, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Ditandai dibaca"})
}

// ---- Inbox tenant (admin/staff) ----

func tenantID(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("tenantID")
	if !exists {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return uuid.Nil, false
	}
	str, _ := raw.(string)
	id, err := uuid.Parse(str)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return uuid.Nil, false
	}
	return id, true
}

// TenantList GET /notifications?limit=50
func (h *Handler) TenantList(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	items, err := h.service.ListForTenant(c.Request.Context(), tid, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	unread, _ := h.service.CountUnreadTenant(c.Request.Context(), tid)
	c.JSON(http.StatusOK, gin.H{"items": items, "unread": unread})
}

// TenantUnreadCount GET /notifications/unread-count
func (h *Handler) TenantUnreadCount(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	n, err := h.service.CountUnreadTenant(c.Request.Context(), tid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"unread": n})
}

// TenantMarkRead POST /notifications/read  body: {"id": "..."}
func (h *Handler) TenantMarkRead(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		ID string `json:"id" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID notifikasi wajib diisi"})
		return
	}
	id, err := uuid.Parse(req.ID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID notifikasi tidak valid"})
		return
	}
	if err := h.service.MarkReadTenant(c.Request.Context(), tid, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Ditandai dibaca"})
}

// TenantMarkAllRead POST /notifications/read-all
func (h *Handler) TenantMarkAllRead(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	if err := h.service.MarkAllReadTenant(c.Request.Context(), tid); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Semua ditandai dibaca"})
}

// MarkAllRead POST /user/me/notifications/read-all
func (h *Handler) MarkAllRead(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	if err := h.service.MarkAllRead(c.Request.Context(), cid); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Semua ditandai dibaca"})
}
