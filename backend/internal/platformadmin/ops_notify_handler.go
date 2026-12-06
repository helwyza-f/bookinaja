package platformadmin

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/opsnotify"
)

// GET /platform/ops-notify — setelan notifikasi grup WA tim (Fonnte).
func (h *Handler) GetOpsNotify(c *gin.Context) {
	s, err := opsnotify.Load(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat setelan notifikasi grup"})
		return
	}
	c.JSON(http.StatusOK, s)
}

// PUT /platform/ops-notify — simpan setelan.
func (h *Handler) UpdateOpsNotify(c *gin.Context) {
	var req opsnotify.Settings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	s, err := opsnotify.Save(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan setelan notifikasi grup"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Setelan notifikasi grup disimpan", "settings": s})
}

// POST /platform/ops-notify/test — kirim pesan tes ke grup (body {group_id} opsional).
func (h *Handler) TestOpsNotify(c *gin.Context) {
	var req struct {
		GroupID string `json:"group_id"`
	}
	_ = c.ShouldBindJSON(&req)
	if err := opsnotify.SendTest(c.Request.Context(), req.GroupID); err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "gagal kirim tes: " + err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pesan tes terkirim ke grup"})
}
