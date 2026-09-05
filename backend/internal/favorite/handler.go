package favorite

import (
	"net/http"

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

// List GET /user/me/favorites — daftar tenant favorit.
func (h *Handler) List(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	items, err := h.service.List(c.Request.Context(), cid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// IDs GET /user/me/favorites/ids — hanya himpunan tenant_id (untuk penanda hati).
func (h *Handler) IDs(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	ids, err := h.service.IDs(c.Request.Context(), cid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"tenant_ids": ids})
}

// Status GET /user/me/favorites/:tenantId/status → cek satu tenant (hemat, tak
// menarik seluruh daftar favorit). Dipakai penanda hati di detail tenant.
func (h *Handler) Status(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	tid, err := uuid.Parse(c.Param("tenantId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tenant tidak valid"})
		return
	}
	fav, err := h.service.Exists(c.Request.Context(), cid, tid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"favorited": fav})
}

// Add POST /user/me/favorites/:tenantId
func (h *Handler) Add(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	tid, err := uuid.Parse(c.Param("tenantId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tenant tidak valid"})
		return
	}
	if err := h.service.Add(c.Request.Context(), cid, tid); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Ditambahkan ke favorit", "favorited": true})
}

// Remove DELETE /user/me/favorites/:tenantId
func (h *Handler) Remove(c *gin.Context) {
	cid, ok := customerID(c)
	if !ok {
		return
	}
	tid, err := uuid.Parse(c.Param("tenantId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tenant tidak valid"})
		return
	}
	if err := h.service.Remove(c.Request.Context(), cid, tid); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Dihapus dari favorit", "favorited": false})
}
