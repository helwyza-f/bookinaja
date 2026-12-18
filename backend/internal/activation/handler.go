package activation

import (
	"crypto/hmac"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

// List - GET /platform/activation: tenant trial yang belum mulai dipakai.
func (h *Handler) List(c *gin.Context) {
	ctx := c.Request.Context()
	rows, err := h.svc.stuck(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat daftar"})
		return
	}
	st, err := h.svc.loadSettings(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat setelan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows, "settings": st})
}

// SaveSettings - PUT /platform/activation/settings {enabled}.
func (h *Handler) SaveSettings(c *gin.Context) {
	var req struct {
		Enabled *bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Enabled == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	st, err := h.svc.saveEnabled(c.Request.Context(), *req.Enabled)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan setelan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": st})
}

// Preview - GET /platform/activation/preview: contoh isi tiap pesan.
func (h *Handler) Preview(c *gin.Context) {
	stage := c.DefaultQuery("stage", StageSetup)
	out := []gin.H{}
	for _, step := range []string{StepD1, StepD4, StepD10} {
		m := compose(step, stage, "Studio Kenari", false)
		out = append(out, gin.H{
			"step": step, "subject": m.Subject, "intro": m.Intro, "body": m.Body, "button": m.Button,
			"push_title": m.PushTitle, "push_body": m.PushBody,
		})
	}
	c.JSON(http.StatusOK, gin.H{"messages": out})
}

const stopPage = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Email pengingat Bookinaja</title>
<body style="font-family:system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;color:#0f172a">`

// StopPage - GET: halaman konfirmasi. Tidak langsung berhenti, karena pemindai
// email sering membuka link secara otomatis.
func (h *Handler) StopPage(c *gin.Context) {
	if _, ok := stopAccount(c); !ok {
		c.Data(http.StatusBadRequest, "text/html; charset=utf-8", []byte(stopPage+`<h1 style="font-size:20px">Link tidak valid</h1><p>Buka lagi link dari email terakhir kami.</p>`))
		return
	}
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(stopPage+`<h1 style="font-size:20px">Berhenti menerima email pengingat?</h1>
<p>Email penting seperti reset password dan masa langganan tetap dikirim.</p>
<form method="post"><button style="background:#174ea6;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:16px">Ya, berhenti</button></form>`))
}

// Stop - POST: dari tombol di atas atau "unsubscribe" bawaan aplikasi email.
func (h *Handler) Stop(c *gin.Context) {
	id, ok := stopAccount(c)
	if !ok {
		c.Data(http.StatusBadRequest, "text/html; charset=utf-8", []byte(stopPage+`<h1 style="font-size:20px">Link tidak valid</h1>`))
		return
	}
	if err := h.svc.optOut(c.Request.Context(), id); err != nil {
		c.Data(http.StatusInternalServerError, "text/html; charset=utf-8", []byte(stopPage+`<h1 style="font-size:20px">Belum berhasil</h1><p>Coba lagi sebentar lagi.</p>`))
		return
	}
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(stopPage+`<h1 style="font-size:20px">Sudah berhenti</h1><p>Kamu tidak akan menerima email pengingat lagi.</p>`))
}

func stopAccount(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Query("a"))
	if err != nil {
		return id, false
	}
	return id, hmac.Equal([]byte(c.Query("t")), []byte(stopToken(id)))
}
