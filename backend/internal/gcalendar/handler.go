package gcalendar

import (
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func tenantID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(strings.TrimSpace(c.GetString("tenantID")))
	return id, err == nil && id != uuid.Nil
}

// redirectURL diturunkan dari host API yang dipanggil (api / dev-api) — keduanya
// terdaftar di OAuth client. Override: GOOGLE_CALENDAR_REDIRECT_URL.
func redirectURL(c *gin.Context) string {
	if v := strings.TrimSpace(envOr("GOOGLE_CALENDAR_REDIRECT_URL")); v != "" {
		return v
	}
	host := c.GetHeader("X-Forwarded-Host")
	if host == "" {
		host = c.Request.Host
	}
	scheme := "https"
	if strings.HasPrefix(host, "localhost") || strings.HasPrefix(host, "127.0.0.1") {
		scheme = "http"
	}
	// API bisa dipanggil lewat host apa saja (bookinaja.com, <slug>.bookinaja.com,
	// dev.bookinaja.com, ...) tapi OAuth client hanya mendaftarkan api./dev-api.
	// → patok ke host resmi supaya tidak redirect_uri_mismatch.
	h := strings.ToLower(strings.Split(host, ":")[0])
	switch {
	case h == "dev.bookinaja.com" || strings.HasSuffix(h, ".dev.bookinaja.com"):
		host = "dev-api.bookinaja.com"
	case h == "bookinaja.com" || (strings.HasSuffix(h, ".bookinaja.com") && h != "dev-api.bookinaja.com"):
		host = "api.bookinaja.com"
	}
	return scheme + "://" + host + CallbackPath
}

// GET /admin/integrations/google-calendar
func (h *Handler) Status(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	conn, err := h.svc.Get(c.Request.Context(), tid)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"connected": false, "available": Configured()})
		return
	}
	// Tanpa ?cid= — kalender buatan app sudah ada di daftar akun pemilik; cid
	// memicu dialog "Tambahkan kalender?" di app Google Calendar.
	// authuser=email → buka akun Google yg terhubung (bukan akun pertama /u/0).
	calURL := "https://calendar.google.com/calendar/r"
	if conn.GoogleEmail != "" {
		calURL += "?authuser=" + url.QueryEscape(conn.GoogleEmail)
	}
	c.JSON(http.StatusOK, gin.H{
		"connected":      true,
		"available":      Configured(),
		"google_email":   conn.GoogleEmail,
		"status":         conn.Status,
		"last_error":     conn.LastError,
		"last_synced_at": conn.LastSyncedAt,
		"connected_at":   conn.CreatedAt,
		"calendar_url":   calURL,
	})
}

// POST /admin/integrations/google-calendar/connect — body {"return_to":"https://…"}
// → {"auth_url": "..."}; klien membuka URL itu (tab baru / browser eksternal).
func (h *Handler) Connect(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		ReturnTo string `json:"return_to"`
	}
	_ = c.ShouldBindJSON(&req)
	u, err := h.svc.AuthURL(tid, c.GetString("userID"), req.ReturnTo, redirectURL(c))
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"auth_url": u})
}

// POST /admin/integrations/google-calendar/disconnect
func (h *Handler) Disconnect(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	if err := h.svc.Disconnect(c.Request.Context(), tid); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// POST /admin/integrations/google-calendar/sync — sinkron sekarang (sinkron, ≤60 dtk).
func (h *Handler) SyncNow(c *gin.Context) {
	tid, ok := tenantID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	if err := h.svc.SyncTenant(c.Request.Context(), tid); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.Status(c)
}

// GET /api/v1/integrations/google-calendar/callback — redirect dari Google (publik).
func (h *Handler) Callback(c *gin.Context) {
	if e := c.Query("error"); e != "" {
		h.finish(c, "", "cancelled", "Koneksi dibatalkan.")
		return
	}
	ret, err := h.svc.HandleCallback(c.Request.Context(), c.Query("state"), c.Query("code"))
	if err != nil {
		h.finish(c, ret, "error", err.Error())
		return
	}
	h.finish(c, ret, "ok", "")
}

func (h *Handler) finish(c *gin.Context, returnTo, status, msg string) {
	// Dari aplikasi mobile: tampilkan halaman yg langsung membuka app lagi
	// (redirect 302 ke custom scheme kadang diblok browser tanpa gestur), plus
	// tombol cadangan "Kembali ke aplikasi".
	if returnTo == AppReturnTo {
		q := url.Values{}
		q.Set("gcal", status)
		if msg != "" {
			q.Set("gcal_msg", msg)
		}
		h.page(c, status, msg, AppReturnTo+"?"+q.Encode())
		return
	}
	if returnTo != "" {
		u, err := url.Parse(returnTo)
		if err == nil {
			q := u.Query()
			q.Set("gcal", status)
			if msg != "" {
				q.Set("gcal_msg", msg)
			}
			u.RawQuery = q.Encode()
			c.Redirect(http.StatusFound, u.String())
			return
		}
	}
	// Tanpa return_to (klien lama): halaman sederhana.
	h.page(c, status, msg, "")
}

// page = halaman hasil sederhana; appLink != "" → buka app otomatis + tombol.
func (h *Handler) page(c *gin.Context, status, msg, appLink string) {
	title := "Google Calendar terhubung ✅"
	body := "Booking akan muncul di kalender \"Bookinaja\" dalam beberapa detik. Silakan kembali ke aplikasi Bookinaja."
	if status != "ok" {
		title = "Gagal menghubungkan Google Calendar"
		body = msg + " Silakan kembali ke aplikasi dan coba lagi."
	}
	extraHead, button := "", ""
	if appLink != "" {
		esc := htmlEscape(appLink)
		extraHead = `<meta http-equiv="refresh" content="0;url=` + esc + `">`
		button = `<a class="b" href="` + esc + `">Kembali ke aplikasi</a>`
	}
	c.Header("Content-Type", "text/html; charset=utf-8")
	c.String(http.StatusOK, `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bookinaja</title>`+extraHead+`
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#eef1f6;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}
.c{background:#fff;border-radius:20px;padding:28px;max-width:380px;text-align:center;box-shadow:0 8px 30px rgba(13,21,38,.08)}h1{font-size:18px;color:#0d1526;margin:0 0 8px}p{color:#5b6475;font-size:14px;line-height:1.5;margin:0}.b{display:inline-block;margin-top:18px;background:#2f6bff;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px}</style>
</head><body><div class="c"><h1>`+htmlEscape(title)+`</h1><p>`+htmlEscape(body)+`</p>`+button+`</div></body></html>`)
}

func htmlEscape(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	return r.Replace(s)
}

func envOr(k string) string { return os.Getenv(k) }
