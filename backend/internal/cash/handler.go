package cash

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"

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
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	str, ok := raw.(string)
	if !ok || strings.TrimSpace(str) == "" {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(str)
	if err != nil {
		return uuid.Nil, false
	}
	return id, true
}

func actorID(c *gin.Context) (uuid.UUID, bool) {
	raw := strings.TrimSpace(c.GetString("userID"))
	if raw == "" {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return uuid.Nil, false
	}
	return id, true
}

// GET /admin/cash/settings
func (h *Handler) GetSettings(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	s, err := h.service.GetSettings(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, s)
}

// PUT /admin/cash/settings
func (h *Handler) UpdateSettings(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req Settings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var actor *uuid.UUID
	if id, ok := actorID(c); ok {
		actor = &id
	}
	saved, err := h.service.UpdateSettings(c.Request.Context(), tenantID, actor, req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, saved)
}

// PUT /admin/cash/drawer/pin — set/ubah/hapus PIN laci kas.
// Body {"pin":"1234","current_pin":"0000"} (pin "" = hapus). Bila PIN sudah ada,
// current_pin wajib benar (diverifikasi server).
func (h *Handler) SetDrawerPin(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		Pin        string `json:"pin"`
		CurrentPin string `json:"current_pin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var actor *uuid.UUID
	if id, ok := actorID(c); ok {
		actor = &id
	}
	if err := h.service.SetDrawerPin(c.Request.Context(), tenantID, actor, req.Pin, req.CurrentPin); err != nil {
		if writePinError(c, err) {
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// writePinError memetakan error PIN ke status HTTP; false bila bukan error PIN.
func writePinError(c *gin.Context, err error) bool {
	switch {
	case errors.Is(err, ErrInvalidPin):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "INVALID_PIN"})
	case errors.Is(err, ErrWrongPin):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "WRONG_PIN"})
	case errors.Is(err, ErrPinLocked):
		c.JSON(http.StatusTooManyRequests, gin.H{"error": err.Error(), "code": "PIN_LOCKED"})
	default:
		return false
	}
	return true
}

// POST /admin/cash/drawer/pin/verify — cocokkan PIN laci di server. Body {"pin"}.
// 200 {"ok":true} bila benar (atau tak ada PIN); 400 salah; 429 terkunci.
func (h *Handler) VerifyDrawerPin(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		Pin string `json:"pin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.service.VerifyDrawerPin(c.Request.Context(), tenantID, req.Pin); err != nil {
		if writePinError(c, err) {
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// POST /admin/cash/drawer/pin/forgot — reset PIN via password pemilik ("lupa
// PIN"). Owner-only. Body {"password":"..."}.
func (h *Handler) ForgotDrawerPin(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	// Hanya pemilik yang boleh reset — mencegah staf berizin kas membypass PIN.
	if strings.ToLower(strings.TrimSpace(c.GetString("userRole"))) != "owner" {
		c.JSON(http.StatusForbidden, gin.H{"error": "hanya pemilik yang bisa reset PIN"})
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var actor, accountID, userID *uuid.UUID
	if id, ok := actorID(c); ok {
		actor = &id
		userID = &id
	}
	if raw := strings.TrimSpace(c.GetString("accountID")); raw != "" {
		if id, err := uuid.Parse(raw); err == nil {
			accountID = &id
		}
	}
	if err := h.service.ResetDrawerPin(c.Request.Context(), tenantID, actor, accountID, userID, req.Password); err != nil {
		switch {
		case errors.Is(err, ErrWrongPassword), errors.Is(err, ErrNoPassword):
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		}
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// GET /admin/cash/session/open-bills — bon terbuka & pembayaran menunggu
// verifikasi, ditampilkan sebagai peringatan sebelum tutup shift.
func (h *Handler) OpenBills(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	res, err := h.service.OpenBills(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/cash/session/current  (body null bila tak ada shift terbuka)
func (h *Handler) CurrentSession(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	view, err := h.service.CurrentSessionView(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"session": view})
}

type openReq struct {
	OpeningFloat int64  `json:"opening_float"`
	Note         string `json:"note"`
}

// POST /admin/cash/session/open
func (h *Handler) OpenSession(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	actor, ok := actorID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "userID invalid"})
		return
	}
	var req openReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	view, err := h.service.OpenSession(c.Request.Context(), tenantID, actor, req.OpeningFloat, req.Note)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"session": view})
}

type closeReq struct {
	CountedAmount int64  `json:"counted_amount"`
	Note          string `json:"note"`
}

// POST /admin/cash/session/close
func (h *Handler) CloseSession(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	actor, ok := actorID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "userID invalid"})
		return
	}
	var req closeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	view, err := h.service.CloseSession(c.Request.Context(), tenantID, actor, req.CountedAmount, req.Note)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"session": view})
}

type adjustCountReq struct {
	CountedAmount int64  `json:"counted_amount"`
	Note          string `json:"note"`
}

// POST /admin/cash/session/:id/adjust-count — koreksi hitung fisik shift yang
// sudah ditutup (owner salah ketik saat closing). Variance dihitung ulang.
func (h *Handler) AdjustCount(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	actor, ok := actorID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "userID invalid"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id sesi invalid"})
		return
	}
	var req adjustCountReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	view, err := h.service.AdjustClosedCount(c.Request.Context(), tenantID, actor, id, req.CountedAmount, req.Note)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"session": view})
}

type movementReq struct {
	Kind      string `json:"kind"`
	Amount    int64  `json:"amount"`
	BookingID string `json:"booking_id"`
	Reason    string `json:"reason"`
}

// POST /admin/cash/movement
func (h *Handler) RecordMovement(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	actor, ok := actorID(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "userID invalid"})
		return
	}
	var req movementReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var bookingID *uuid.UUID
	if s := strings.TrimSpace(req.BookingID); s != "" {
		if id, err := uuid.Parse(s); err == nil {
			bookingID = &id
		}
	}
	m, err := h.service.RecordMovement(c.Request.Context(), tenantID, actor, req.Kind, req.Amount, bookingID, req.Reason)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"movement": m})
}

// GET /admin/cash/session/:id/report
func (h *Handler) SessionReport(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "session id invalid"})
		return
	}
	view, moves, err := h.service.SessionReport(c.Request.Context(), tenantID, id)
	if err != nil {
		// 404 hanya untuk sesi yang memang tak ada; error lain (mis. query) jangan
		// tersamar jadi "tidak ditemukan" — surfacekan agar bisa didiagnosis.
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "shift tidak ditemukan"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"session": view, "movements": moves})
}

// GET /admin/cash/sessions?month=YYYY-MM (month opsional → bulan berjalan).
// Riwayat sesi kas untuk halaman "Rekap Kas & Shift".
func (h *Handler) ListSessions(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	rows, err := h.service.ListSessions(c.Request.Context(), tenantID, c.Query("month"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// GET /admin/cash/daily-report?date=YYYY-MM-DD (date opsional → hari ini)
func (h *Handler) DailyReport(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	rep, err := h.service.DailyReport(c.Request.Context(), tenantID, c.Query("date"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, rep)
}
