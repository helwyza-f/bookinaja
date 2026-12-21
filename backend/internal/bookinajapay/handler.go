package bookinajapay

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/bpay"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func tenantIDFrom(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(fmt.Sprint(raw))
	return id, err == nil
}

func fail(c *gin.Context, err error, fallback string) {
	if errors.Is(err, ErrValidation) {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{"error": fallback})
}

// ---- Tenant ----

// Overview GET /admin/bookinaja-pay
func (h *Handler) Overview(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	ov, err := h.svc.Overview(c.Request.Context(), tenantID)
	if err != nil {
		fail(c, err, "gagal memuat Bookinaja Pay")
		return
	}
	c.JSON(http.StatusOK, ov)
}

// SaveAccount PUT /admin/bookinaja-pay/account
func (h *Handler) SaveAccount(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	var req SaveAccountReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data tidak valid"})
		return
	}
	label, actor := h.actorOf(c)
	view, err := h.svc.SaveAccount(c.Request.Context(), tenantID, actor, label, req)
	if err != nil {
		fail(c, err, "gagal menyimpan data")
		return
	}
	c.JSON(http.StatusOK, view)
}

// SetChannels PUT /admin/bookinaja-pay/channels {online_enabled, kasir_enabled}
func (h *Handler) SetChannels(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	var req struct {
		Online *bool `json:"online_enabled"`
		Kasir  *bool `json:"kasir_enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Online == nil || req.Kasir == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data tidak valid"})
		return
	}
	label, _ := h.actorOf(c)
	if err := h.svc.SetChannels(c.Request.Context(), tenantID, label, *req.Online, *req.Kasir); err != nil {
		fail(c, err, "gagal menyimpan setelan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// AcceptTerms POST /admin/bookinaja-pay/terms/accept
func (h *Handler) AcceptTerms(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	label, _ := h.actorOf(c)
	if err := h.svc.AcceptTerms(c.Request.Context(), tenantID, label); err != nil {
		fail(c, err, "gagal menyimpan persetujuan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "terms_version": TermsVersion})
}

// Ledger GET /admin/bookinaja-pay/ledger?limit=&offset=
func (h *Handler) Ledger(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	items, err := h.svc.Ledger(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		fail(c, err, "gagal memuat riwayat saldo")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// LedgerCSV GET /admin/bookinaja-pay/ledger.csv
func (h *Handler) LedgerCSV(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	items, err := h.svc.Ledger(c.Request.Context(), tenantID, 200, 0)
	if err != nil {
		fail(c, err, "gagal mengekspor")
		return
	}
	var b strings.Builder
	b.WriteString("tanggal,keterangan,referensi,arah,dibayar,biaya_qris,biaya_layanan,diterima,tersedia_mulai\n")
	for _, it := range items {
		fmt.Fprintf(&b, "%s,%q,%s,%s,%d,%d,%d,%d,%s\n",
			it.CreatedAt.Format("2006-01-02 15:04"), it.Label, it.Reference, it.Direction,
			it.Gross, it.MDR, it.Fee, it.Net, it.AvailableAt.Format("2006-01-02"))
	}
	c.Header("Content-Disposition", `attachment; filename="saldo-bookinaja-pay.csv"`)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", []byte(b.String()))
}

// ---- Admin platform ----

// AdminList GET /platform/bookinaja-pay/accounts?status=
func (h *Handler) AdminList(c *gin.Context) {
	items, err := h.svc.AdminList(c.Request.Context(), c.Query("status"))
	if err != nil {
		fail(c, err, "gagal memuat daftar")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminGet GET /platform/bookinaja-pay/accounts/:tenant_id
func (h *Handler) AdminGet(c *gin.Context) {
	id, err := uuid.Parse(c.Param("tenant_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	acc, err := h.svc.AdminGet(c.Request.Context(), id)
	if err != nil {
		fail(c, err, "gagal memuat akun")
		return
	}
	if acc == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "tenant belum mendaftar"})
		return
	}
	c.JSON(http.StatusOK, acc)
}

// AdminAction POST /platform/bookinaja-pay/accounts/:tenant_id/:action (verify|reject|suspend)
func (h *Handler) AdminAction(c *gin.Context) {
	id, err := uuid.Parse(c.Param("tenant_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	var req struct {
		Reason      string `json:"reason"`
		AccountName string `json:"account_name"` // nama penerima dari m-banking (verify)
	}
	_ = c.ShouldBindJSON(&req)
	by, _ := h.actorOf(c)
	if err := h.svc.AdminSetStatus(c.Request.Context(), id, c.Param("action"), by, req.Reason, req.AccountName); err != nil {
		fail(c, err, "gagal memperbarui status")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// AdminGetConfig GET /platform/bookinaja-pay/config
func (h *Handler) AdminGetConfig(c *gin.Context) {
	c.JSON(http.StatusOK, h.svc.AdminConfig(c.Request.Context()))
}

// AdminUpdateConfig PUT /platform/bookinaja-pay/config
func (h *Handler) AdminUpdateConfig(c *gin.Context) {
	var cfg bpay.Config
	if err := c.ShouldBindJSON(&cfg); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data tidak valid"})
		return
	}
	out, err := h.svc.AdminUpdateConfig(c.Request.Context(), cfg)
	if err != nil {
		fail(c, err, "gagal menyimpan setelan")
		return
	}
	c.JSON(http.StatusOK, out)
}

// actorOf = label pelaku utk audit: email user (staff/owner/admin platform),
// cadangan email akun, terakhir "user:<id>".
func (h *Handler) actorOf(c *gin.Context) (string, *uuid.UUID) {
	var id *uuid.UUID
	if u, err := uuid.Parse(fmt.Sprint(c.GetString("userID"))); err == nil {
		id = &u
	}
	if e := strings.TrimSpace(c.GetString("userEmail")); e != "" {
		return e, id
	}
	ctx := c.Request.Context()
	var email string
	if id != nil {
		if err := h.svc.db.GetContext(ctx, &email, `SELECT email FROM users WHERE id = $1`, *id); err == nil && email != "" {
			return email, id
		}
	}
	if raw, ok := c.Get("accountID"); ok {
		if err := h.svc.db.GetContext(ctx, &email, `SELECT email FROM accounts WHERE id::text = $1`, fmt.Sprint(raw)); err == nil && email != "" {
			return email, id
		}
	}
	if id != nil {
		return "user:" + id.String(), id
	}
	// Admin platform login lewat akun tunggal (user_id "platform-admin", tanpa
	// email di token) - beri label tetap agar audit verifikasi/cair tak kosong.
	if c.GetString("userRole") == "platform_admin" {
		return "Admin Bookinaja", id
	}
	return "", id
}

// ---- Penarikan (tenant) ----

// ListWithdrawals GET /admin/bookinaja-pay/withdrawals
func (h *Handler) ListWithdrawals(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	items, err := h.svc.ListWithdrawals(c.Request.Context(), &tenantID, "", 50)
	if err != nil {
		fail(c, err, "gagal memuat penarikan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// RequestWithdrawal POST /admin/bookinaja-pay/withdrawals {amount}
func (h *Handler) RequestWithdrawal(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	var req struct {
		Amount int64 `json:"amount"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Amount <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nominal tidak valid"})
		return
	}
	actor, actorID := h.actorOf(c)
	w, err := h.svc.RequestWithdrawal(c.Request.Context(), tenantID, actorID, actor, req.Amount)
	if err != nil {
		fail(c, err, "gagal mengajukan penarikan")
		return
	}
	c.JSON(http.StatusOK, w)
}

// CancelWithdrawal POST /admin/bookinaja-pay/withdrawals/:id/cancel
func (h *Handler) CancelWithdrawal(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	actor, _ := h.actorOf(c)
	if err := h.svc.CancelWithdrawal(c.Request.Context(), tenantID, actor, c.Param("id")); err != nil {
		fail(c, err, "gagal membatalkan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ---- Penarikan & ringkasan (admin platform) ----

// AdminSummary GET /platform/bookinaja-pay/summary
func (h *Handler) AdminSummary(c *gin.Context) {
	p, err := h.svc.PlatformSummary(c.Request.Context())
	if err != nil {
		fail(c, err, "gagal memuat ringkasan")
		return
	}
	c.JSON(http.StatusOK, p)
}

// AdminListWithdrawals GET /platform/bookinaja-pay/withdrawals?status=&tenant_id=
func (h *Handler) AdminListWithdrawals(c *gin.Context) {
	var tid *uuid.UUID
	if id, err := uuid.Parse(c.Query("tenant_id")); err == nil {
		tid = &id
	}
	items, err := h.svc.ListWithdrawals(c.Request.Context(), tid, c.Query("status"), 200)
	if err != nil {
		fail(c, err, "gagal memuat penarikan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminProcessWithdrawal POST /platform/bookinaja-pay/withdrawals/:id/:action (approve|paid|reject)
func (h *Handler) AdminProcessWithdrawal(c *gin.Context) {
	var req ProcessWithdrawalReq
	_ = c.ShouldBindJSON(&req)
	actor, _ := h.actorOf(c)
	if err := h.svc.ProcessWithdrawal(c.Request.Context(), c.Param("id"), c.Param("action"), actor, req); err != nil {
		fail(c, err, "gagal memproses penarikan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// AdminAudit GET /platform/bookinaja-pay/accounts/:tenant_id/audit
func (h *Handler) AdminAudit(c *gin.Context) {
	id, err := uuid.Parse(c.Param("tenant_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	items, err := h.svc.AuditLog(c.Request.Context(), id, 100)
	if err != nil {
		fail(c, err, "gagal memuat audit")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminReconcile POST /platform/bookinaja-pay/reconcile?days=
func (h *Handler) AdminReconcile(c *gin.Context) {
	days, _ := strconv.Atoi(c.Query("days"))
	rep, err := h.svc.Reconcile(c.Request.Context(), days)
	if err != nil {
		fail(c, err, "gagal rekonsiliasi")
		return
	}
	c.JSON(http.StatusOK, rep)
}

// AdminLastReconcile GET /platform/bookinaja-pay/reconcile
func (h *Handler) AdminLastReconcile(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"report": LastReconcile()})
}

// Refund POST /admin/bookinaja-pay/refunds {ledger_id, amount, reason}
func (h *Handler) Refund(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	var req RefundReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data tidak valid"})
		return
	}
	actor, _ := h.actorOf(c)
	res, err := h.svc.Refund(c.Request.Context(), tenantID, actor, req)
	if err != nil {
		fail(c, err, "gagal memproses refund")
		return
	}
	c.JSON(http.StatusOK, res)
}

// ---- Pencairan (QiosPay, manual H+1) ----

// PayoutTransactions GET /admin/bookinaja-pay/payouts/:id/transactions
func (h *Handler) PayoutTransactions(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	items, err := h.svc.PayoutTransactions(c.Request.Context(), &tenantID, c.Param("id"))
	if err != nil {
		fail(c, err, "gagal memuat transaksi")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminPayoutTransactions GET /platform/bookinaja-pay/payouts/:id/transactions
func (h *Handler) AdminPayoutTransactions(c *gin.Context) {
	items, err := h.svc.PayoutTransactions(c.Request.Context(), nil, c.Param("id"))
	if err != nil {
		fail(c, err, "gagal memuat transaksi")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminPosition GET /platform/bookinaja-pay/position
func (h *Handler) AdminPosition(c *gin.Context) {
	p, err := h.svc.MoneyPosition(c.Request.Context())
	if err != nil {
		fail(c, err, "gagal memuat ringkasan")
		return
	}
	c.JSON(http.StatusOK, p)
}

// AdminPayoutsDue GET /platform/bookinaja-pay/payouts/due
func (h *Handler) AdminPayoutsDue(c *gin.Context) {
	items, err := h.svc.PayoutsDue(c.Request.Context())
	if err != nil {
		fail(c, err, "gagal memuat antrean pencairan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// AdminMarkPayout POST /platform/bookinaja-pay/payouts/:tenant_id/paid
func (h *Handler) AdminMarkPayout(c *gin.Context) {
	id, err := uuid.Parse(c.Param("tenant_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	var req MarkPayoutReq
	_ = c.ShouldBindJSON(&req)
	by, _ := h.actorOf(c)
	w, err := h.svc.MarkPayoutPaid(c.Request.Context(), id, by, req)
	if err != nil {
		fail(c, err, "gagal mencatat pencairan")
		return
	}
	c.JSON(http.StatusOK, w)
}

// AdminUndoPayout POST /platform/bookinaja-pay/payouts/:tenant_id/undo/:id
func (h *Handler) AdminUndoPayout(c *gin.Context) {
	by, _ := h.actorOf(c)
	if err := h.svc.UndoPayout(c.Request.Context(), c.Param("id"), by); err != nil {
		fail(c, err, "gagal membatalkan pencairan")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// AdminCashbook GET /platform/bookinaja-pay/cashbook?month=YYYY-MM[&format=csv]
func (h *Handler) AdminCashbook(c *gin.Context) {
	days, err := h.svc.Cashbook(c.Request.Context(), c.Query("month"))
	if err != nil {
		fail(c, err, "gagal memuat buku kas")
		return
	}
	if c.Query("format") != "csv" {
		c.JSON(http.StatusOK, gin.H{"items": days})
		return
	}
	var b strings.Builder
	b.WriteString("tanggal,masuk_qris,jumlah_transaksi,cair_ke_tenant,pendapatan,biaya_qiospay,pendapatan_bersih\n")
	for _, d := range days {
		fmt.Fprintf(&b, "%s,%d,%d,%d,%d,%d,%d\n", d.Date, d.QRISIn, d.TxCount, d.PaidOut, d.Revenue, d.QiosFee, d.NetRevenue)
	}
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="buku-kas-bookinaja-pay-%s.csv"`, strings.TrimSpace(c.Query("month"))))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", []byte(b.String()))
}
