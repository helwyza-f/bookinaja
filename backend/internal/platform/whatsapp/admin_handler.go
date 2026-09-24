package whatsapp

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// AdminHandler mengekspos konfigurasi WABA + inbox untuk platform admin
// (admin.bookinaja.com). Semua rute di bawah /api/v1/platform (PlatformOnly).
type AdminHandler struct {
	repo *Repository
	svc  *Service
}

func NewAdminHandler(repo *Repository, svc *Service) *AdminHandler {
	return &AdminHandler{repo: repo, svc: svc}
}

// --- Accounts ---

type saveAccountReq struct {
	OwnerType     string `json:"owner_type"`
	WABAID        string `json:"waba_id"`
	PhoneNumberID string `json:"phone_number_id"`
	DisplayPhone  string `json:"display_phone"`
	DisplayName   string `json:"display_name"`
	AccessToken   string `json:"access_token"` // plaintext masuk, dienkripsi at-rest
	AppSecret     string `json:"app_secret"`
	VerifyToken   string `json:"verify_token"`
	Status        string `json:"status"`
}

// SaveAccount menyimpan/mengganti kredensial WABA (upsert by phone_number_id).
func (h *AdminHandler) SaveAccount(c *gin.Context) {
	var req saveAccountReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	req.WABAID = strings.TrimSpace(req.WABAID)
	req.PhoneNumberID = strings.TrimSpace(req.PhoneNumberID)
	if req.WABAID == "" || req.PhoneNumberID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "waba_id & phone_number_id wajib"})
		return
	}
	if !MasterKeyReady() {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "master key belum diset (WHATSAPP_SECRET_KEY/PAYMENT_SECRET_KEY)"})
		return
	}

	tokenEnc, err := encrypt(strings.TrimSpace(req.AccessToken))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal enkripsi token"})
		return
	}
	secretEnc, err := encrypt(strings.TrimSpace(req.AppSecret))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal enkripsi app secret"})
		return
	}

	acc := &Account{
		OwnerType:      orDefault(req.OwnerType, "platform"),
		WABAID:         req.WABAID,
		PhoneNumberID:  req.PhoneNumberID,
		DisplayPhone:   strings.TrimSpace(req.DisplayPhone),
		DisplayName:    strings.TrimSpace(req.DisplayName),
		AccessTokenEnc: tokenEnc,
		AppSecretEnc:   secretEnc,
		VerifyToken:    strings.TrimSpace(req.VerifyToken),
		Status:         orDefault(req.Status, "active"),
		BillingMode:    "self",
	}
	id, err := h.repo.UpsertAccount(c.Request.Context(), acc)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": id})
}

// ListAccounts mengembalikan akun WABA (tanpa kredensial).
func (h *AdminHandler) ListAccounts(c *gin.Context) {
	accs, err := h.repo.ListAccounts(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"accounts": accs})
}

// resolveAccountID memakai query ?account_id= atau akun pertama (Fase 1: 1 akun).
func (h *AdminHandler) resolveAccountID(c *gin.Context) (uuid.UUID, bool) {
	if q := strings.TrimSpace(c.Query("account_id")); q != "" {
		id, err := uuid.Parse(q)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "account_id tidak valid"})
			return uuid.Nil, false
		}
		return id, true
	}
	accs, err := h.repo.ListAccounts(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return uuid.Nil, false
	}
	if len(accs) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "belum ada akun WABA terkonfigurasi"})
		return uuid.Nil, false
	}
	return accs[0].ID, true
}

// --- Inbox ---

// ListThreads mengembalikan daftar percakapan untuk akun (default akun pertama).
func (h *AdminHandler) ListThreads(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	threads, err := h.repo.ListThreads(c.Request.Context(), accID, 0)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"threads": threads})
}

// GetThread mengembalikan riwayat pesan satu kontak.
func (h *AdminHandler) GetThread(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	contact, err := h.repo.ContactByID(c.Request.Context(), contactID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "kontak tidak ditemukan"})
		return
	}
	msgs, err := h.repo.MessagesByContact(c.Request.Context(), contactID, 0)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"contact":     contact,
		"messages":    msgs,
		"window_open": contact.WindowOpen(time.Now()),
	})
}

// ListTemplates mengembalikan template WABA (untuk picker di inbox).
func (h *AdminHandler) ListTemplates(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	tpls, err := h.svc.ListTemplates(c.Request.Context(), accID)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"templates": tpls})
}

type replyReq struct {
	Kind     string   `json:"kind"` // "text" | "template"
	Body     string   `json:"body"`
	Template string   `json:"template"`
	Lang     string   `json:"lang"`
	Category string   `json:"category"`
	Params   []string `json:"params"` // isi {{1}}, {{2}}, … untuk body template
}

// Reply mengirim balasan ke kontak (teks dalam window, atau template).
func (h *AdminHandler) Reply(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req replyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}

	var msg *Message
	if req.Kind == "template" {
		if strings.TrimSpace(req.Template) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "nama template wajib"})
			return
		}
		msg, err = h.svc.SendTemplate(c.Request.Context(), contactID, req.Template, req.Lang, bodyComponents(req.Params), req.Category)
	} else {
		if strings.TrimSpace(req.Body) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "isi pesan wajib"})
			return
		}
		msg, err = h.svc.SendText(c.Request.Context(), contactID, req.Body)
	}

	if errors.Is(err, ErrWindowClosed) {
		c.JSON(http.StatusConflict, gin.H{"error": "di luar 24 jam window — gunakan template", "code": "window_closed"})
		return
	}
	if err != nil {
		// Pesan tetap tercatat sebagai failed; kembalikan 502 agar UI tahu.
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "message": msg})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": msg})
}
