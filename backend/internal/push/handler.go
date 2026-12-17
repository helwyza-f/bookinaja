package push

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

// ownerFromContext memetakan authType → (owner_type, owner_id) untuk token.
func ownerFromContext(c *gin.Context) (ownerType, ownerID string) {
	switch c.GetString("authType") {
	case "account":
		return "account", strings.TrimSpace(c.GetString("accountID"))
	case "customer":
		return "customer", strings.TrimSpace(c.GetString("customerID"))
	default: // admin/staff
		return "user", strings.TrimSpace(c.GetString("userID"))
	}
}

// Register - POST /app/devices {token, platform, app_version}.
func (h *Handler) Register(c *gin.Context) {
	var req RegisterReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Token) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token perangkat wajib diisi"})
		return
	}
	ownerType, ownerID := ownerFromContext(c)
	if ownerID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	var tenantID *string
	if t := strings.TrimSpace(c.GetString("tenantID")); t != "" {
		tenantID = &t
	}
	if err := h.svc.Register(c.Request.Context(), ownerType, ownerID, tenantID, req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan token perangkat"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// Unregister - DELETE /app/devices {token} (atau ?token=).
func (h *Handler) Unregister(c *gin.Context) {
	token := strings.TrimSpace(c.Query("token"))
	if token == "" {
		var body struct {
			Token string `json:"token"`
		}
		_ = c.ShouldBindJSON(&body)
		token = strings.TrimSpace(body.Token)
	}
	if token == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token wajib diisi"})
		return
	}
	if err := h.svc.Unregister(c.Request.Context(), token); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menghapus token"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// WebConfig - GET /devices/web-config. Config Firebase Web (publik, bukan
// rahasia) untuk notifikasi browser di dashboard. Dibaca dari env saat runtime
// supaya tak perlu di-bake ke build frontend. enabled=false bila belum diisi.
func (h *Handler) WebConfig(c *gin.Context) {
	cfg := gin.H{
		"apiKey":            strings.TrimSpace(os.Getenv("FIREBASE_WEB_API_KEY")),
		"projectId":         strings.TrimSpace(os.Getenv("FIREBASE_WEB_PROJECT_ID")),
		"messagingSenderId": strings.TrimSpace(os.Getenv("FIREBASE_WEB_SENDER_ID")),
		"appId":             strings.TrimSpace(os.Getenv("FIREBASE_WEB_APP_ID")),
	}
	vapid := strings.TrimSpace(os.Getenv("FIREBASE_WEB_VAPID_KEY"))
	enabled := vapid != ""
	for _, v := range cfg {
		if v == "" {
			enabled = false
		}
	}
	if !enabled {
		c.JSON(http.StatusOK, gin.H{"enabled": false})
		return
	}
	c.JSON(http.StatusOK, gin.H{"enabled": true, "firebase": cfg, "vapid_key": vapid})
}

// RegisterPlatform - POST /platform/devices {token, platform, app_version}.
// Perangkat admin platform (notifikasi telepon WhatsApp masuk, dst).
func (h *Handler) RegisterPlatform(c *gin.Context) {
	var req RegisterReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Token) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token perangkat wajib diisi"})
		return
	}
	if err := h.svc.Register(c.Request.Context(), "platform", PlatformOwnerID, nil, req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan token perangkat"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
