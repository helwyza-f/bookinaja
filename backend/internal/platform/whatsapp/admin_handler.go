package whatsapp

import (
	"errors"
	"log"
	"net/http"
	"regexp"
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

// ListThreads mengembalikan daftar percakapan untuk akun (default akun pertama),
// dengan filter opsional ?status= &assignee= &unread=1 &q=.
func (h *AdminHandler) ListThreads(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	f := ThreadFilter{
		Status:     strings.TrimSpace(c.Query("status")),
		Assignee:   strings.TrimSpace(c.Query("assignee")),
		UnreadOnly: c.Query("unread") == "1" || c.Query("unread") == "true",
		Search:     strings.TrimSpace(c.Query("q")),
	}
	if f.Status != "" && !validContactStatus[f.Status] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "status tidak valid"})
		return
	}
	threads, err := h.repo.ListThreads(c.Request.Context(), accID, f)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"threads": threads})
}

// validContactStatus = status percakapan yang diizinkan.
var validContactStatus = map[string]bool{"open": true, "pending": true, "resolved": true}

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
	notes, err := h.repo.ListNotes(c.Request.Context(), contactID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	// Membuka thread menandai sudah dibaca (unread → 0).
	if contact.UnreadIn > 0 {
		_ = h.repo.MarkRead(c.Request.Context(), contactID)
		contact.UnreadIn = 0
	}
	calls, err := h.repo.CallsByContact(c.Request.Context(), contactID, 50)
	if err != nil {
		calls = []Call{}
	}
	c.JSON(http.StatusOK, gin.H{
		"contact":     contact,
		"calls":       calls,
		"messages":    msgs,
		"notes":       notes,
		"window_open": contact.WindowOpen(time.Now()),
	})
}

// --- CRM: status / assignee / tags / notes / read ---

// PatchContact memperbarui status / assignee / tags percakapan (partial).
func (h *AdminHandler) PatchContact(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req struct {
		Status   *string   `json:"status"`
		Assignee *string   `json:"assignee"`
		Tags     *[]string `json:"tags"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	ctx := c.Request.Context()
	if req.Status != nil {
		if !validContactStatus[*req.Status] {
			c.JSON(http.StatusBadRequest, gin.H{"error": "status tidak valid"})
			return
		}
		if err := h.repo.SetStatus(ctx, contactID, *req.Status); err != nil {
			respondRepoErr(c, err)
			return
		}
	}
	if req.Assignee != nil {
		if err := h.repo.SetAssignee(ctx, contactID, strings.TrimSpace(*req.Assignee)); err != nil {
			respondRepoErr(c, err)
			return
		}
	}
	if req.Tags != nil {
		tags := normalizeTags(*req.Tags)
		if err := h.repo.SetTags(ctx, contactID, tags); err != nil {
			respondRepoErr(c, err)
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"message": "kontak diperbarui"})
}

// MarkRead menandai percakapan sudah dibaca (reset unread).
func (h *AdminHandler) MarkRead(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	if err := h.repo.MarkRead(c.Request.Context(), contactID); err != nil {
		respondRepoErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "ditandai dibaca"})
}

// AddNote menambah catatan internal pada kontak.
func (h *AdminHandler) AddNote(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req struct {
		Body   string `json:"body"`
		Author string `json:"author"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Body) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "isi catatan wajib"})
		return
	}
	author := strings.TrimSpace(req.Author)
	if author == "" {
		author = adminEmail(c)
	}
	n, err := h.repo.AddNote(c.Request.Context(), contactID, author, strings.TrimSpace(req.Body))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"note": n})
}

// normalizeTags membersihkan & men-dedup tag (lowercase, trim, buang kosong).
func normalizeTags(in []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, t := range in {
		t = strings.ToLower(strings.TrimSpace(t))
		if t == "" || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
	}
	return out
}

// adminEmail mengambil identitas admin dari context (bila middleware menaruhnya).
func adminEmail(c *gin.Context) string {
	if v, ok := c.Get("email"); ok {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

func respondRepoErr(c *gin.Context, err error) {
	if errors.Is(err, ErrNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": "kontak tidak ditemukan"})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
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

var validTemplateCategory = map[string]bool{"MARKETING": true, "UTILITY": true, "AUTHENTICATION": true}
var templateNameRe = regexp.MustCompile(`^[a-z0-9_]{1,512}$`)

type createTemplateReq struct {
	Name     string   `json:"name"`
	Language string   `json:"language"`
	Category string   `json:"category"`
	Body     string   `json:"body"`
	Examples []string `json:"examples"`
}

// CreateTemplate mendaftarkan template baru ke Meta dari admin.
func (h *AdminHandler) CreateTemplate(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	var req createTemplateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	req.Name = strings.TrimSpace(strings.ToLower(req.Name))
	req.Body = strings.TrimSpace(req.Body)
	req.Category = strings.ToUpper(strings.TrimSpace(req.Category))
	if !templateNameRe.MatchString(req.Name) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nama hanya huruf kecil, angka, underscore"})
		return
	}
	if !validTemplateCategory[req.Category] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "kategori: MARKETING/UTILITY/AUTHENTICATION"})
		return
	}
	if req.Body == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "body wajib diisi"})
		return
	}
	// Jumlah contoh harus = jumlah {{n}} di body.
	varCount := strings.Count(req.Body, "{{")
	var examples []string
	for _, e := range req.Examples {
		if e = strings.TrimSpace(e); e != "" {
			examples = append(examples, e)
		}
	}
	if len(examples) != varCount {
		c.JSON(http.StatusBadRequest, gin.H{"error": "jumlah contoh nilai harus sama dengan jumlah variabel {{n}}"})
		return
	}
	id, status, err := h.svc.CreateTemplate(c.Request.Context(), accID, CreateTemplateInput{
		Name: req.Name, Language: orDefault(strings.TrimSpace(req.Language), "id"),
		Category: req.Category, Body: req.Body, Examples: examples,
	})
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "status": status})
}

// --- Broadcast ---

type createBroadcastReq struct {
	Name         string   `json:"name"`
	TemplateName string   `json:"template_name"`
	TemplateLang string   `json:"template_lang"`
	Category     string   `json:"category"`
	Params       []string `json:"params"`
	Audience     struct {
		Status string   `json:"status"`
		Tags   []string `json:"tags"`
	} `json:"audience"`
}

// CreateBroadcast membuat kampanye + snapshot penerima. Worker yang mengirim.
func (h *AdminHandler) CreateBroadcast(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	var req createBroadcastReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if strings.TrimSpace(req.TemplateName) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "template wajib dipilih"})
		return
	}
	if req.Audience.Status != "" && !validContactStatus[req.Audience.Status] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "status audiens tidak valid"})
		return
	}
	aud := Audience{Status: req.Audience.Status, Tags: normalizeTags(req.Audience.Tags)}
	b := &Broadcast{
		AccountID:    accID,
		Name:         strings.TrimSpace(req.Name),
		TemplateName: strings.TrimSpace(req.TemplateName),
		TemplateLang: orDefault(strings.TrimSpace(req.TemplateLang), "id"),
		Category:     orDefault(strings.TrimSpace(req.Category), "marketing"),
		Params:       req.Params,
		CreatedBy:    adminEmail(c),
	}
	id, err := h.repo.CreateBroadcast(c.Request.Context(), b, aud)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

// AudienceCount mengembalikan jumlah kontak yang cocok (pratinjau sebelum kirim).
func (h *AdminHandler) AudienceCount(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	aud := Audience{
		Status: strings.TrimSpace(c.Query("status")),
		Tags:   normalizeTags(splitCSV(c.Query("tags"))),
	}
	n, err := h.repo.CountAudience(c.Request.Context(), accID, aud)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"count": n})
}

// ListBroadcasts mengembalikan daftar kampanye akun.
func (h *AdminHandler) ListBroadcasts(c *gin.Context) {
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	bs, err := h.repo.ListBroadcasts(c.Request.Context(), accID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"broadcasts": bs})
}

// GetBroadcast mengembalikan detail kampanye + penerima.
func (h *AdminHandler) GetBroadcast(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	b, err := h.repo.GetBroadcast(c.Request.Context(), id)
	if err != nil {
		respondRepoErr(c, err)
		return
	}
	recs, err := h.repo.ListRecipients(c.Request.Context(), id, 0)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"broadcast": b, "recipients": recs})
}

// CancelBroadcast membatalkan kampanye yang belum selesai.
func (h *AdminHandler) CancelBroadcast(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	if err := h.repo.CancelBroadcast(c.Request.Context(), id); err != nil {
		respondRepoErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "kampanye dibatalkan"})
}

// SetOptOut menandai kontak berhenti/berlangganan broadcast marketing.
func (h *AdminHandler) SetOptOut(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req struct {
		OptOut bool `json:"opt_out"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if err := h.repo.SetOptOut(c.Request.Context(), contactID, req.OptOut); err != nil {
		respondRepoErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "preferensi disimpan"})
}

func splitCSV(s string) []string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// GetMedia mem-proxy media dari Meta ke browser admin (butuh access token akun).
func (h *AdminHandler) GetMedia(c *gin.Context) {
	mediaID := strings.TrimSpace(c.Param("mediaId"))
	if mediaID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "mediaId wajib"})
		return
	}
	accID, ok := h.resolveAccountID(c)
	if !ok {
		return
	}
	m, err := h.svc.GetMedia(c.Request.Context(), accID, mediaID)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	mime := m.MimeType
	if mime == "" {
		mime = "application/octet-stream"
	}
	// Cache singkat: media Meta immutable per id.
	c.Header("Cache-Control", "private, max-age=3600")
	if m.Filename != "" {
		c.Header("Content-Disposition", "inline; filename=\""+m.Filename+"\"")
	}
	c.Data(http.StatusOK, mime, m.Data)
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
		c.JSON(http.StatusConflict, gin.H{"error": "di luar 24 jam window, gunakan template", "code": "window_closed"})
		return
	}
	if err != nil {
		// Pesan tetap tercatat sebagai failed; kembalikan 502 agar UI tahu.
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "message": msg})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": msg})
}

// --- Bot balasan otomatis ---

// GetBotSettings mengembalikan setelan sapaan otomatis.
func (h *AdminHandler) GetBotSettings(c *gin.Context) {
	b, err := h.svc.LoadBotSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": b})
}

// SaveBotSettings menyimpan setelan bot (berlaku < 1 menit).
func (h *AdminHandler) SaveBotSettings(c *gin.Context) {
	var b BotSettings
	if err := c.ShouldBindJSON(&b); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if len([]rune(b.GreetingDefault)) > 1000 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "teks maksimal 1000 karakter"})
		return
	}
	out, err := h.svc.SaveBotSettings(c.Request.Context(), b)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": out})
}

// --- Telepon WhatsApp ---

// GetCallPermission: status izin telepon pelanggan (dari Meta).
func (h *AdminHandler) GetCallPermission(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	p, err := h.svc.GetCallPermission(c.Request.Context(), contactID)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"permission": p})
}

// RequestCallPermission: kirim pesan "izinkan ditelepon" ke pelanggan.
func (h *AdminHandler) RequestCallPermission(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req struct {
		Text string `json:"text"`
	}
	_ = c.ShouldBindJSON(&req)
	msg, err := h.svc.SendCallPermissionRequest(c.Request.Context(), contactID, req.Text, "")
	if errors.Is(err, ErrWindowClosed) {
		c.JSON(http.StatusConflict, gin.H{"error": "di luar 24 jam window, pelanggan harus chat dulu", "code": "window_closed"})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "message": msg})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": msg})
}

// StartCall: mulai panggilan keluar dgn SDP offer dari browser admin.
func (h *AdminHandler) StartCall(c *gin.Context) {
	contactID, err := uuid.Parse(c.Param("contactId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contactId tidak valid"})
		return
	}
	var req struct {
		SDP string `json:"sdp"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.SDP) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sdp offer wajib"})
		return
	}
	call, err := h.svc.StartCall(c.Request.Context(), contactID, req.SDP, adminEmail(c))
	if err != nil {
		log.Printf("[whatsapp] gagal mulai panggilan ke kontak %s: %v", contactID, err)
	}
	if errors.Is(err, ErrNoCallPermission) {
		c.JSON(http.StatusConflict, gin.H{"error": "pelanggan belum mengizinkan ditelepon", "code": "no_permission"})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"call": call})
}

// CallAction: pre_accept | accept | reject | terminate.
func (h *AdminHandler) CallAction(c *gin.Context) {
	var req struct {
		Action string `json:"action"`
		SDP    string `json:"sdp"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	switch req.Action {
	case "pre_accept", "accept", "reject", "terminate":
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "aksi tidak dikenal"})
		return
	}
	err := h.svc.CallAction(c.Request.Context(), c.Param("callId"), req.Action, req.SDP, adminEmail(c))
	if err != nil {
		log.Printf("[whatsapp] aksi panggilan %s %s gagal: %v", req.Action, c.Param("callId"), err)
	}
	if errors.Is(err, ErrNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": "panggilan tidak ditemukan"})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
