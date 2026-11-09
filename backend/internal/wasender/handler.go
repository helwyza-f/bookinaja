package wasender

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/whatsapp"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func tenantID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(strings.TrimSpace(c.GetString("tenantID")))
	if err != nil || id == uuid.Nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return uuid.Nil, false
	}
	return id, true
}

// GET /admin/wa-sender
func (h *Handler) Status(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	appID, cfgID := whatsapp.ESConfig()
	waba := gin.H{"available": whatsapp.ESReady(), "app_id": appID, "config_id": cfgID}
	autoOn, _ := h.svc.CustomerAutoNotif(c.Request.Context(), tid.String())
	x, err := h.svc.Get(c.Request.Context(), tid)
	if errors.Is(err, ErrNotFound) {
		c.JSON(http.StatusOK, gin.H{"configured": false, "waba": waba, "customer_auto_notif": autoOn})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if h.svc.Refresh(c.Request.Context(), tid) == nil {
		if y, gerr := h.svc.Get(c.Request.Context(), tid); gerr == nil {
			x = y
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"configured": true, "waba": waba, "provider": x.Provider, "customer_auto_notif": autoOn,
		"device_number": x.DeviceNumber, "status": x.Status, "enabled": x.Enabled,
		"last_error": x.LastError, "connected_at": x.ConnectedAt,
		"template_status": x.TemplateStat, "coexist": x.Coexist,
		"active": x.Enabled && x.Status == "connected" && x.TemplateStat == "APPROVED",
	})
}

// PUT /admin/wa-sender/enabled {enabled}
func (h *Handler) SetEnabled(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "body invalid"})
		return
	}
	if err := h.svc.SetEnabled(c.Request.Context(), tid, req.Enabled); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.Status(c)
}

// POST /admin/wa-sender/test {phone?}
func (h *Handler) Test(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		Phone string `json:"phone"`
	}
	_ = c.ShouldBindJSON(&req)
	if err := h.svc.Test(c.Request.Context(), tid, req.Phone); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// POST /admin/wa-sender/disconnect
func (h *Handler) Disconnect(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	if err := h.svc.Disconnect(c.Request.Context(), tid); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.Status(c)
}

// POST /admin/wa-sender/waba {code, waba_id, phone_number_id, coexist}
// — hasil Embedded Signup dari web.
func (h *Handler) ConnectWABA(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		Code          string `json:"code"`
		WABAID        string `json:"waba_id"`
		PhoneNumberID string `json:"phone_number_id"`
		Coexist       bool   `json:"coexist"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "body invalid"})
		return
	}
	if err := h.svc.ConnectWABA(c.Request.Context(), tid, req.Code, req.WABAID, req.PhoneNumberID, req.Coexist); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.Status(c)
}

// PUT /admin/wa-sender/customer-notif {enabled} — saklar notifikasi WA
// otomatis ke pelanggan.
func (h *Handler) SetCustomerNotif(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "body invalid"})
		return
	}
	if err := h.svc.SetCustomerAutoNotif(c.Request.Context(), tid, req.Enabled); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	h.Status(c)
}
