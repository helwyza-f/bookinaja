package tables

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(s *Service) *Handler {
	return &Handler{service: s}
}

func tenantIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("tenantID")
	if !exists {
		return uuid.Nil, false
	}
	tID, err := uuid.Parse(raw.(string))
	return tID, err == nil
}

// --- ADMIN CRUD ---

func (h *Handler) List(c *gin.Context) {
	tID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, Tenant ID hilang"})
		return
	}
	items, err := h.service.List(c.Request.Context(), tID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, items)
}

func (h *Handler) Create(c *gin.Context) {
	tID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, Tenant ID hilang"})
		return
	}
	var req UpsertTableReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Input tidak valid: " + err.Error()})
		return
	}
	t, err := h.service.Create(c.Request.Context(), tID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, t)
}

func (h *Handler) Update(c *gin.Context) {
	tID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, Tenant ID hilang"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID meja tidak valid"})
		return
	}
	var req UpsertTableReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format update tidak valid: " + err.Error()})
		return
	}
	t, err := h.service.Update(c.Request.Context(), tID, id, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, t)
}

func (h *Handler) RotateToken(c *gin.Context) {
	tID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, Tenant ID hilang"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID meja tidak valid"})
		return
	}
	t, err := h.service.RotateToken(c.Request.Context(), tID, id)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, t)
}

func (h *Handler) Delete(c *gin.Context) {
	tID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid, Tenant ID hilang"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID meja tidak valid"})
		return
	}
	if err := h.service.Delete(c.Request.Context(), tID, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Hapus gagal: " + err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Meja berhasil dihapus"})
}

// --- PUBLIC (CUSTOMER) ---

// Resolve memetakan QR token meja → konteks tenant + nomor meja.
func (h *Handler) Resolve(c *gin.Context) {
	token := c.Param("qr_token")
	out, err := h.service.Resolve(c.Request.Context(), token)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, out)
}

// PublicListTables mengembalikan meja aktif tenant untuk picker "di tempat" tanpa
// scan. Tenant dari path :tenantId.
func (h *Handler) PublicListTables(c *gin.Context) {
	tID, err := uuid.Parse(c.Param("tenantId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tenant tidak valid"})
		return
	}
	items, err := h.service.ListActivePublic(c.Request.Context(), tID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, items)
}
