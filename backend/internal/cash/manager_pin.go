package cash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// PIN Manajer = PIN laci kas yang dinaikkan jadi PIN global per tenant (hash
// tetap di cash_drawer_pin_code). Satu akun owner sering dipakai bergantian
// beberapa kasir di satu tablet - role akun tak bisa membedakan siapa yang
// pegang, jadi aksi krusial dikunci dgn PIN yang cuma diketahui 1 orang.
//
// Aksi yang bisa dilindungi (disimpan koma di tenants.manager_pin_actions):
const (
	ManagerActionDrawerOpen   = "drawer_open"    // buka laci manual (dicek di klien + server verify)
	ManagerActionOrderDelete  = "order_delete"   // hapus transaksi POS / booking
	ManagerActionOrderCancel  = "order_cancel"   // batalkan pesanan (lihat CancelNeedsPin di sales)
	ManagerActionCashOut      = "cash_out"       // catat kas keluar dari laci (sesi kas)
	ManagerActionPayVerify    = "payment_verify" // tandai lunas transfer/QRIS manual
	ManagerActionShiftAdjust  = "shift_adjust"   // koreksi hitung kas shift yang sudah ditutup
	ManagerActionBpayPayout   = "bpay_payout"    // refund & tarik saldo Bookinaja Pay
	ManagerActionMemberManage = "member_manage"  // tandai/cabut member & atur stempel manual
	ManagerActionOrderRefund  = "order_refund"   // refund pesanan (uang dikembalikan ke pelanggan)
)

// ManagerPinHeader = header tempat klien mengirim PIN untuk aksi berpelindung.
const ManagerPinHeader = "X-Manager-Pin"

var managerActions = []string{
	ManagerActionDrawerOpen, ManagerActionOrderDelete, ManagerActionOrderCancel,
	ManagerActionCashOut, ManagerActionPayVerify, ManagerActionShiftAdjust, ManagerActionBpayPayout,
	ManagerActionMemberManage, ManagerActionOrderRefund,
}

var ErrUnknownAction = errors.New("aksi PIN Manajer tidak dikenal")

func parseManagerPinActions(raw string) []string {
	out := []string{}
	for _, a := range strings.Split(raw, ",") {
		a = strings.TrimSpace(a)
		if slices.Contains(managerActions, a) && !slices.Contains(out, a) {
			out = append(out, a)
		}
	}
	return out
}

// PinRequired: true bila tenant punya PIN DAN [action] termasuk yang dilindungi.
func (s *Service) PinRequired(ctx context.Context, tenantID uuid.UUID, action string) (bool, error) {
	st, err := s.repo.GetSettings(ctx, tenantID)
	if err != nil {
		return false, err
	}
	if strings.TrimSpace(st.PinCode) == "" {
		return false, nil
	}
	return slices.Contains(parseManagerPinActions(st.ActionsRaw), action), nil
}

// SetManagerPinActions mengganti daftar aksi berpelindung. Bila PIN sudah ada,
// [pin] wajib benar (agar kasir tak bisa mematikan perlindungan sendiri).
func (s *Service) SetManagerPinActions(ctx context.Context, tenantID uuid.UUID, actor *uuid.UUID, actions []string, pin string) ([]string, error) {
	if err := s.VerifyDrawerPin(ctx, tenantID, pin); err != nil {
		return nil, err
	}
	clean := []string{}
	for _, a := range actions {
		a = strings.TrimSpace(a)
		if !slices.Contains(managerActions, a) {
			return nil, ErrUnknownAction
		}
		if !slices.Contains(clean, a) {
			clean = append(clean, a)
		}
	}
	if err := s.repo.SetManagerPinActions(ctx, tenantID, strings.Join(clean, ",")); err != nil {
		return nil, err
	}
	s.repo.LogAudit(ctx, tenantID, actor, "manager_pin_actions_updated", "cash_settings", nil, map[string]any{
		"actions": clean,
	})
	return clean, nil
}

// --- HTTP ---

// GET /admin/manager-pin - status PIN + aksi berpelindung (tanpa hash).
func (h *Handler) GetManagerPin(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	st, err := h.service.GetSettings(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"pin_set":        st.PinSet,
		"pin_length":     st.PinLength,
		"actions":        st.Actions,
		"drawer_enabled": st.DrawerEnabled,
	})
}

// PUT /admin/manager-pin/actions - body {"actions":[...],"pin":"1234"}.
func (h *Handler) SetManagerPinActions(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		Actions []string `json:"actions"`
		Pin     string   `json:"pin"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var actor *uuid.UUID
	if id, ok := actorID(c); ok {
		actor = &id
	}
	out, err := h.service.SetManagerPinActions(c.Request.Context(), tenantID, actor, req.Actions, req.Pin)
	if err != nil {
		if writePinError(c, err) {
			return
		}
		if errors.Is(err, ErrUnknownAction) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"actions": out})
}

// RequireManagerPin = middleware untuk aksi berpelindung. [needed] (opsional)
// memutuskan per-request apakah PIN perlu (mis. batal draft kasir yang baru
// dibuat tak perlu PIN). Bila PIN wajib: header X-Manager-Pin harus benar →
// 403 {code: MANAGER_PIN_REQUIRED|WRONG_PIN} / 429 PIN_LOCKED. Lolos = dicatat audit.
func (h *Handler) RequireManagerPin(action string, needed func(c *gin.Context) bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		tenantID, ok := tenantIDFromContext(c)
		if !ok {
			c.Next()
			return
		}
		ctx := c.Request.Context()
		req, err := h.service.PinRequired(ctx, tenantID, action)
		if err != nil || !req {
			c.Next()
			return
		}
		if needed != nil && !needed(c) {
			c.Next()
			return
		}
		pin := strings.TrimSpace(c.GetHeader(ManagerPinHeader))
		if pin == "" {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error":  "Aksi ini butuh PIN Manajer",
				"code":   "MANAGER_PIN_REQUIRED",
				"action": action,
			})
			return
		}
		if err := h.service.VerifyDrawerPin(ctx, tenantID, pin); err != nil {
			switch {
			case errors.Is(err, ErrWrongPin):
				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "PIN Manajer salah", "code": "WRONG_PIN", "action": action})
			case errors.Is(err, ErrPinLocked):
				c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": err.Error(), "code": "PIN_LOCKED", "action": action})
			default:
				c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			}
			return
		}
		var actor *uuid.UUID
		if id, ok := actorID(c); ok {
			actor = &id
		}
		meta := map[string]any{"action": action, "path": c.FullPath()}
		var resID *uuid.UUID
		if id, perr := uuid.Parse(c.Param("id")); perr == nil {
			resID = &id
		}
		h.service.repo.LogAudit(ctx, tenantID, actor, "manager_pin_used", "manager_pin", resID, meta)
		c.Next()
	}
}

// MovementNeedsManagerPin: PIN hanya untuk kas KELUAR (kas masuk tak berisiko).
// Body dibaca lalu dikembalikan agar handler tetap bisa bind JSON.
func MovementNeedsManagerPin(c *gin.Context) bool {
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		return true
	}
	c.Request.Body = io.NopCloser(bytes.NewReader(raw))
	var req struct {
		Kind string `json:"kind"`
	}
	_ = json.Unmarshal(raw, &req)
	return strings.TrimSpace(req.Kind) == "cash_out"
}
