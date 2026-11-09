package wasender

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/fonnte"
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
	available := fonnte.AccountToken() != ""
	appID, cfgID := whatsapp.ESConfig()
	waba := gin.H{"available": whatsapp.ESReady(), "app_id": appID, "config_id": cfgID}
	x, err := h.svc.Get(c.Request.Context(), tid)
	if errors.Is(err, ErrNotFound) {
		c.JSON(http.StatusOK, gin.H{"configured": false, "available": available, "waba": waba})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	res := gin.H{"configured": true, "available": available, "waba": waba}
	if info, rerr := h.svc.Refresh(c.Request.Context(), tid); rerr == nil {
		if info != nil {
			res["package"], res["quota"], res["expired"] = info.Package, info.Quota, info.Expired
		}
		x, _ = h.svc.Get(c.Request.Context(), tid)
	}
	res["template_status"], res["coexist"] = x.TemplateStat, x.Coexist
	res["provider"], res["device_number"], res["status"] = x.Provider, x.DeviceNumber, x.Status
	res["enabled"], res["last_error"], res["connected_at"] = x.Enabled, x.LastError, x.ConnectedAt
	res["active"] = x.Enabled && x.Status == "connected" && (x.Provider != "waba" || x.TemplateStat == "APPROVED")
	c.JSON(http.StatusOK, res)
}

// POST /admin/wa-sender/connect {number, token?} → {qr, connected}
func (h *Handler) Connect(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	var req struct {
		Number string `json:"number"`
		Token  string `json:"token"`
	}
	_ = c.ShouldBindJSON(&req)
	qr, connected, err := h.svc.Connect(c.Request.Context(), tid, req.Number, req.Token)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"qr": qr, "connected": connected})
}

// GET /admin/wa-sender/qr → {qr, connected} (dipoll klien saat menunggu scan)
func (h *Handler) QR(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		return
	}
	qr, connected, err := h.svc.QR(c.Request.Context(), tid)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"qr": qr, "connected": connected})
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
