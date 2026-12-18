package midtrans

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/jmoiron/sqlx"
)

// Klaim QRIS manual: pelanggan sudah bayar QRIS Bookinaja Pay tapi QiosPay tak
// mendeteksi (HP server offline dll). Kasir mencatat + bukti → pesanan dianggap
// terbayar (paid_amount bertambah), tapi ledger bpay (saldo tenant) baru
// dikredit saat platform menyetujui setelah mencocokkan mutasi, ATAU webhook
// QiosPay lunas menyusul (otomatis disetujui).

const attemptStatusClaimed = "claimed"

var ErrClaimInvalid = errors.New("klaim tidak valid")

type claimErr struct{ msg string }

func (e claimErr) Error() string { return e.msg }
func (e claimErr) Unwrap() error { return ErrClaimInvalid }

func claimInvalid(msg string) error { return claimErr{msg} }

type QrisClaim struct {
	ID             string     `db:"id" json:"id"`
	Kind           string     `db:"kind" json:"kind"` // order | booking
	BookingID      string     `db:"booking_id" json:"booking_id"`
	PaymentScope   string     `db:"payment_scope" json:"payment_scope"`
	ByCustomer     bool       `db:"created_by_customer" json:"created_by_customer"`
	TenantID       string     `db:"tenant_id" json:"tenant_id"`
	TenantName     string     `db:"tenant_name" json:"tenant_name"`
	SalesOrderID   string     `db:"sales_order_id" json:"sales_order_id"`
	OrderNumber    string     `db:"order_number" json:"order_number"`
	GatewayOrderID string     `db:"gateway_order_id" json:"gateway_order_id"`
	Amount         int64      `db:"amount" json:"amount"`
	PayAmount      int64      `db:"pay_amount" json:"pay_amount"`
	ProofURL       string     `db:"proof_url" json:"proof_url"`
	Note           string     `db:"note" json:"note"`
	Status         string     `db:"status" json:"status"`
	CreatedByName  string     `db:"created_by_name" json:"created_by_name"`
	ReviewedBy     string     `db:"reviewed_by" json:"reviewed_by"`
	ReviewedAt     *time.Time `db:"reviewed_at" json:"reviewed_at"`
	RejectReason   string     `db:"reject_reason" json:"reject_reason"`
	CreatedAt      time.Time  `db:"created_at" json:"created_at"`
}

type ClaimQrisInput struct {
	ProofURL string `json:"proof_url"`
	Note     string `json:"note"`
}

// ClaimQris dicatat kasir untuk QR Bookinaja Pay terakhir pesanan ini.
func (s *Service) ClaimQris(ctx context.Context, tenantID, salesOrderID uuid.UUID, actor *uuid.UUID, in ClaimQrisInput) (*QrisClaim, error) {
	in.ProofURL, in.Note = strings.TrimSpace(in.ProofURL), strings.TrimSpace(in.Note)
	if in.ProofURL == "" {
		return nil, claimInvalid("foto bukti bayar wajib dilampirkan")
	}
	var claimID string
	var gatewayOrderID, orderNumber, tenantName string
	var amount, payAmount int64
	err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		var att struct {
			ID             uuid.UUID `db:"id"`
			GatewayOrderID string    `db:"gateway_order_id"`
			Amount         int64     `db:"amount"`
			PayAmount      int64     `db:"pay_amount"`
			Status         string    `db:"status"`
			CloseOnPaid    bool      `db:"close_on_paid"`
		}
		err := tx.GetContext(ctx, &att, `
			SELECT id, gateway_order_id, amount, COALESCE(status, '') AS status,
				COALESCE(NULLIF(metadata->>'pay_amount', '')::bigint, amount) AS pay_amount,
				COALESCE((metadata->>'close_on_paid')::boolean, false) AS close_on_paid
			FROM sales_order_payment_attempts
			WHERE sales_order_id = $1 AND tenant_id = $2 AND method_code = $3 AND gateway_order_id <> ''
			  AND created_at > NOW() - INTERVAL '24 hours'
			ORDER BY created_at DESC LIMIT 1
			FOR UPDATE`, salesOrderID, tenantID, bpay.Method)
		if errors.Is(err, sql.ErrNoRows) {
			return claimInvalid("belum ada QR Bookinaja Pay untuk pesanan ini dalam 24 jam terakhir")
		}
		if err != nil {
			return err
		}
		switch att.Status {
		case "paid":
			return claimInvalid("QR ini sudah terdeteksi lunas - tidak perlu klaim")
		case attemptStatusClaimed:
			return claimInvalid("QR ini sudah diklaim dan menunggu konfirmasi")
		}
		var name string
		if actor != nil {
			_ = tx.GetContext(ctx, &name, `SELECT COALESCE(name, '') FROM users WHERE id = $1`, *actor)
		}
		method := bpay.Method
		res, err := s.repo.ApplySalesOrderGatewayPayment(ctx, tx, salesOrderID, att.Amount, &method)
		if err != nil {
			return err
		}
		if res.Kind == midtransGatewayCancelled {
			return claimInvalid("pesanan sudah dibatalkan - tidak bisa klaim QRIS")
		}
		if res.Kind == midtransGatewayPaid && att.CloseOnPaid {
			if err := s.repo.CloseSalesOrderAfterGatewayPaid(ctx, tx, salesOrderID, tenantID); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `UPDATE sales_order_payment_attempts SET status = $2, proof_url = $3,
			payer_note = $4, submitted_at = NOW(), updated_at = NOW() WHERE id = $1`,
			att.ID, attemptStatusClaimed, in.ProofURL, in.Note); err != nil {
			return err
		}
		if err := tx.GetContext(ctx, &claimID, `
			INSERT INTO bpay_qris_claims (tenant_id, sales_order_id, attempt_id, gateway_order_id, amount, pay_amount,
				proof_url, note, created_by, created_by_name)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id::text`,
			tenantID, salesOrderID, att.ID, att.GatewayOrderID, att.Amount, att.PayAmount,
			in.ProofURL, in.Note, actor, name); err != nil {
			return err
		}
		actorType := "system"
		if actor != nil {
			actorType = "admin"
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO sales_order_events
			(id, sales_order_id, tenant_id, event_type, description, amount, method_code, metadata, actor_type, actor_user_id, actor_name, created_at)
			VALUES ($1,$2,$3,'payment',$4,$5,$6,$7::jsonb,$8,$9,$10,NOW())`,
			uuid.New(), salesOrderID, tenantID, "Pembayaran QRIS (manual) · menunggu konfirmasi",
			att.Amount, bpay.Method, fmt.Sprintf(`{"qris_claim_id":%q,"proof_url":%q}`, claimID, in.ProofURL),
			actorType, actor, name); err != nil {
			return err
		}
		gatewayOrderID, amount, payAmount = att.GatewayOrderID, att.Amount, att.PayAmount
		_ = tx.GetContext(ctx, &orderNumber, `SELECT COALESCE(order_number, '') FROM sales_orders WHERE id = $1`, salesOrderID)
		_ = tx.GetContext(ctx, &tenantName, `SELECT name FROM tenants WHERE id = $1`, tenantID)
		return nil
	})
	if err != nil {
		return nil, err
	}
	opsnotify.Notify(opsnotify.EventBookinajaPay, fmt.Sprintf(
		"🧾 *QRIS manual perlu dicek*\n%s · %s\nTagihan Rp%s · dicari di mutasi: *Rp%s*\nRef %s\nCocokkan dgn mutasi %s lalu setujui/tolak:\nhttps://admin.%s/bookinaja-pay",
		tenantName, orderNumber, formatRupiahPlain(amount), formatRupiahPlain(payAmount), gatewayOrderID, bpay.Load(ctx, s.db).AccountLabel, env.AppDomain()))
	return s.getClaim(ctx, claimID)
}

const claimSelect = `
	SELECT c.id::text AS id, c.kind, COALESCE(c.booking_id::text, '') AS booking_id, c.payment_scope,
		c.created_by_customer, c.tenant_id::text AS tenant_id, t.name AS tenant_name,
		COALESCE(c.sales_order_id::text, '') AS sales_order_id,
		COALESCE(so.order_number, CASE WHEN c.kind = 'booking' THEN
			'Booking ' || CASE WHEN c.payment_scope = 'deposit' THEN 'DP' ELSE 'pelunasan' END ||
			COALESCE(' · ' || NULLIF(cu.name, ''), '') || COALESCE(' · ' || NULLIF(r.name, ''), '') END, '') AS order_number,
		c.gateway_order_id, c.amount, c.pay_amount, c.proof_url, c.note, c.status, c.created_by_name,
		c.reviewed_by, c.reviewed_at, c.reject_reason, c.created_at
	FROM bpay_qris_claims c
	JOIN tenants t ON t.id = c.tenant_id
	LEFT JOIN sales_orders so ON so.id = c.sales_order_id
	LEFT JOIN bookings b ON b.id = c.booking_id
	LEFT JOIN customers cu ON cu.id = b.customer_id
	LEFT JOIN resources r ON r.id = b.resource_id`

func (s *Service) getClaim(ctx context.Context, id string) (*QrisClaim, error) {
	var c QrisClaim
	if err := s.db.GetContext(ctx, &c, claimSelect+` WHERE c.id = $1`, id); err != nil {
		return nil, err
	}
	return &c, nil
}

// ListQrisClaims utk panel platform. status kosong = semua.
func (s *Service) ListQrisClaims(ctx context.Context, status string) ([]QrisClaim, error) {
	s.releaseStaleApprovingClaims(ctx)
	out := []QrisClaim{}
	q := claimSelect
	args := []any{}
	if status == "pending" {
		// Tab "Perlu dicek" ikut menampilkan klaim yg sedang disetujui.
		q += ` WHERE c.status IN ('pending', 'approving')`
	} else if status != "" {
		q += ` WHERE c.status = $1`
		args = append(args, status)
	}
	q += ` ORDER BY (c.status IN ('pending', 'approving')) DESC, c.created_at DESC LIMIT 200`
	return out, s.db.SelectContext(ctx, &out, q, args...)
}

// staleApprovingAfter: klaim 'approving' lebih lama dari ini dianggap
// tertinggal (proses mati di tengah setujui, mis. saat deploy) → kembali
// ke pending agar bisa disetujui/ditolak lagi. Settlement idempoten
// (key "claim-<id>"), jadi setujui ulang aman.
const staleApprovingAfter = 5 * time.Minute

func (s *Service) releaseStaleApprovingClaims(ctx context.Context) {
	_, _ = s.db.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'pending', reviewed_at = NULL
		WHERE status = 'approving' AND (reviewed_at IS NULL OR reviewed_at < NOW() - $1::interval)`,
		fmt.Sprintf("%d seconds", int(staleApprovingAfter.Seconds())))
}

// ApproveQrisClaim: dana sudah dicocokkan di mutasi → kredit saldo tenant
// lewat pipeline settlement yang sama dgn webhook (idempoten).
func (s *Service) ApproveQrisClaim(ctx context.Context, id, by string) (*QrisClaim, error) {
	// Kunci klaim agar setujui & tolak bersamaan tak saling timpa: klaim
	// ditandai 'approving' dulu, tolak hanya memproses 'pending'.
	s.releaseStaleApprovingClaims(ctx)
	var c *QrisClaim
	if err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		var st string
		if err := tx.GetContext(ctx, &st, `SELECT status FROM bpay_qris_claims WHERE id = $1 FOR UPDATE`, id); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return claimInvalid("klaim tidak ditemukan")
			}
			return err
		}
		if st != "pending" {
			return claimInvalid("klaim sudah diproses")
		}
		_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approving', reviewed_by = $2, reviewed_at = NOW() WHERE id = $1`, id, by)
		return err
	}); err != nil {
		return nil, err
	}
	c, err := s.getClaim(ctx, id)
	if err != nil {
		return nil, err
	}
	c.Status = "pending"
	// Gagal di tengah → kembalikan ke pending agar bisa dicoba lagi.
	approved := false
	defer func() {
		if !approved {
			_, _ = s.db.ExecContext(context.WithoutCancel(ctx), `UPDATE bpay_qris_claims SET status = 'pending', reviewed_at = NULL WHERE id = $1 AND status = 'approving'`, id)
		}
	}()
	if c.Kind == "booking" {
		// Booking sudah terkonfirmasi saat klaim; cukup lepas kredit yg ditahan.
		if err := s.withTx(ctx, func(tx *sqlx.Tx) error {
			if _, err := tx.ExecContext(ctx, `UPDATE tenant_ledger_entries e SET status = 'settled', updated_at = NOW(),
					balance_after = `+bpay.BalanceSQL("e.tenant_id")+` + e.net_amount
				WHERE e.source_ref = $1 AND e.status = 'held'`, c.GatewayOrderID); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `UPDATE booking_payment_attempts SET status = 'paid',
				verified_at = COALESCE(verified_at, NOW()), updated_at = NOW() WHERE gateway_order_id = $1`, c.GatewayOrderID); err != nil {
				return err
			}
			_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approved', reviewed_by = $2, reviewed_at = NOW()
				WHERE id = $1 AND status = 'approving'`, c.ID, by)
			return err
		}); err != nil {
			return nil, err
		}
		approved = true
		s.notifyClaim(ctx, c, "QRIS manual dikonfirmasi",
			fmt.Sprintf("Pembayaran QRIS Rp%s (%s) sudah dicocokkan & masuk saldo Bookinaja Pay.", formatRupiahPlain(c.Amount), c.OrderNumber))
		return s.getClaim(ctx, c.ID)
	}
	payload := map[string]any{"source": "qris_claim", "claim_id": c.ID, "approved_by": by}
	if err := s.processNotification(ctx, c.GatewayOrderID, "settlement", "accept", "qris",
		"claim-"+c.ID, fmt.Sprintf("%d", c.Amount), payload); err != nil {
		return nil, err
	}
	approved = true
	_, _ = s.db.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approved', reviewed_by = $2,
		reviewed_at = NOW() WHERE id = $1 AND status IN ('approving', 'approved')`, c.ID, by)
	s.notifyClaim(ctx, c, "QRIS manual dikonfirmasi",
		fmt.Sprintf("Pembayaran QRIS Rp%s (%s) sudah dicocokkan & masuk saldo Bookinaja Pay.", formatRupiahPlain(c.Amount), c.OrderNumber))
	return s.getClaim(ctx, c.ID)
}

// RejectQrisClaim: dana TIDAK ada di mutasi → batalkan pembayaran di pesanan
// (paid_amount dikurangi, bon dibuka lagi bila sudah ditutup).
func (s *Service) RejectQrisClaim(ctx context.Context, id, by, reason string) (*QrisClaim, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, claimInvalid("alasan penolakan wajib diisi")
	}
	s.releaseStaleApprovingClaims(ctx)
	var c QrisClaim
	err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		if err := tx.GetContext(ctx, &c, claimSelect+` WHERE c.id = $1 FOR UPDATE OF c`, id); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return claimInvalid("klaim tidak ditemukan")
			}
			return err
		}
		if c.Status != "pending" {
			return claimInvalid("klaim sudah diproses")
		}
		if c.Kind == "booking" {
			return rejectBookingClaimTx(ctx, tx, &c, by, reason)
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE sales_orders SET
				paid_amount = GREATEST(COALESCE(paid_amount, 0) - $2, 0),
				balance_due = GREATEST(grand_total - GREATEST(COALESCE(paid_amount, 0) - $2, 0), 0),
				payment_status = CASE WHEN GREATEST(COALESCE(paid_amount, 0) - $2, 0) <= 0 THEN 'unpaid' ELSE 'partial_paid' END,
				status = CASE WHEN status IN ('paid', 'completed') THEN 'open' ELSE status END,
				completed_at = CASE WHEN status = 'completed' THEN NULL ELSE completed_at END,
				updated_at = NOW()
			WHERE id = $1`, c.SalesOrderID, c.Amount); err != nil {
			return err
		}
		// Hapus baris pembayaran klaim agar laporan per-metode/Z-Report tak menghitungnya.
		if _, err := tx.ExecContext(ctx, `DELETE FROM sales_order_events
			WHERE sales_order_id = $1 AND event_type = 'payment' AND metadata->>'qris_claim_id' = $2`, c.SalesOrderID, c.ID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO sales_order_events
			(id, sales_order_id, tenant_id, event_type, description, amount, method_code, actor_type, actor_name, created_at)
			VALUES ($1,$2,$3,'note',$4,0,'','system','Bookinaja',NOW())`,
			uuid.New(), c.SalesOrderID, c.TenantID,
			fmt.Sprintf("QRIS manual Rp%s ditolak (dana tak ditemukan): %s - tagih ulang pelanggan", formatRupiahPlain(c.Amount), reason)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE sales_order_payment_attempts SET status = 'rejected', rejected_at = NOW(),
			admin_note = $2, updated_at = NOW() WHERE gateway_order_id = $1`, c.GatewayOrderID, reason); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'rejected', reviewed_by = $2,
			reviewed_at = NOW(), reject_reason = $3 WHERE id = $1`, c.ID, by, reason)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.notifyClaim(ctx, &c, "QRIS manual ditolak",
		fmt.Sprintf("Pembayaran QRIS Rp%s (%s) tidak ditemukan di mutasi: %s. Pesanan kembali belum lunas - tagih ulang pelanggan.",
			formatRupiahPlain(c.Amount), c.OrderNumber, reason))
	return s.getClaim(ctx, c.ID)
}

func (s *Service) notifyClaim(ctx context.Context, c *QrisClaim, title, body string) {
	if s.notifier == nil || c == nil {
		return
	}
	data := map[string]string{"type": "qris_claim", "order_id": c.SalesOrderID}
	if c.Kind == "booking" {
		data = map[string]string{"type": "qris_claim", "booking_id": c.BookingID}
	}
	go s.notifier.NotifyTenantStaff(context.Background(), c.TenantID, "", title, body, data)
}

// markClaimApprovedTx dipanggil pipeline settlement: klaim pending utk
// attempt ini otomatis disetujui (webhook QiosPay menyusul / approve admin).
func markClaimApprovedTx(ctx context.Context, tx *sqlx.Tx, attemptID uuid.UUID) error {
	_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approved', reviewed_at = NOW(),
		reviewed_by = CASE WHEN reviewed_by = '' THEN 'otomatis (QiosPay)' ELSE reviewed_by END
		WHERE attempt_id = $1 AND status IN ('pending', 'approving')`, attemptID)
	return err
}

// ---- HTTP ----

func claimFail(c *gin.Context, err error) {
	if errors.Is(err, ErrClaimInvalid) {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memproses klaim QRIS"})
}

// ClaimQris POST /admin/sales-orders/:id/qris-claim (kasir).
func (h *Handler) ClaimQris(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.GetString("tenantID")))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "tenant tidak dikenali"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id pesanan tidak valid"})
		return
	}
	var actor *uuid.UUID
	if u, err := uuid.Parse(strings.TrimSpace(c.GetString("userID"))); err == nil {
		actor = &u
	}
	var in ClaimQrisInput
	_ = c.ShouldBindJSON(&in)
	out, err := h.svc.ClaimQris(c.Request.Context(), tenantID, orderID, actor, in)
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

func platformActor(c *gin.Context) string {
	if e := strings.TrimSpace(c.GetString("userEmail")); e != "" {
		return e
	}
	if u := strings.TrimSpace(c.GetString("userID")); u != "" {
		return u
	}
	return "admin"
}

// AdminListQrisClaims GET /platform/bookinaja-pay/qris-claims?status=
func (h *Handler) AdminListQrisClaims(c *gin.Context) {
	out, err := h.svc.ListQrisClaims(c.Request.Context(), strings.TrimSpace(c.Query("status")))
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

// AdminReviewQrisClaim POST /platform/bookinaja-pay/qris-claims/:id/:action (approve|reject)
func (h *Handler) AdminReviewQrisClaim(c *gin.Context) {
	var req struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&req)
	var (
		out *QrisClaim
		err error
	)
	switch c.Param("action") {
	case "approve":
		out, err = h.svc.ApproveQrisClaim(c.Request.Context(), c.Param("id"), platformActor(c))
	case "reject":
		out, err = h.svc.RejectQrisClaim(c.Request.Context(), c.Param("id"), platformActor(c), req.Reason)
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "aksi tidak dikenal"})
		return
	}
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

// ---- Booking (DP & pelunasan) ----

type holdLedgerKey struct{}

// ledgerStatus: kredit dari klaim manual ditahan ('held') sampai disetujui -
// saldo/pencairan hanya menghitung 'settled'.
func ledgerStatus(ctx context.Context) string {
	if v, _ := ctx.Value(holdLedgerKey{}).(bool); v {
		return "held"
	}
	return "settled"
}

// settleHeldCredit: webhook asli menyusul utk QR yg sudah diklaim → kredit
// 'held' dilepas jadi 'settled' + klaim disetujui otomatis. done=true bila
// kredit utk QR ini sudah ada (jangan kredit dobel).
func settleHeldCredit(ctx context.Context, tx *sqlx.Tx, orderID string) (bool, error) {
	if ledgerStatus(ctx) == "held" {
		return false, nil
	}
	var st []string
	if err := tx.SelectContext(ctx, &st, `SELECT status FROM tenant_ledger_entries
		WHERE source_ref = $1 AND direction = 'credit' AND source_type LIKE 'bpay_%'`, orderID); err != nil {
		return false, err
	}
	if len(st) == 0 {
		return false, nil
	}
	if _, err := tx.ExecContext(ctx, `UPDATE tenant_ledger_entries e SET status = 'settled', updated_at = NOW(),
			balance_after = `+bpay.BalanceSQL("e.tenant_id")+` + e.net_amount
		WHERE e.source_ref = $1 AND e.status = 'held'`, orderID); err != nil {
		return true, err
	}
	_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approved', reviewed_at = NOW(),
		reviewed_by = CASE WHEN reviewed_by = '' THEN 'otomatis (QiosPay)' ELSE reviewed_by END
		WHERE gateway_order_id = $1 AND status IN ('pending', 'approving')`, orderID)
	return true, err
}

// ClaimBookingQris: DP/pelunasan booking dibayar QRIS tapi tak terdeteksi.
// Booking langsung diproses spt lunas (pipeline yg sama), kredit ledger ditahan.
// customerID != nil = diklaim pelanggan sendiri (wajib pemilik booking).
func (s *Service) ClaimBookingQris(ctx context.Context, tenantID, bookingID uuid.UUID, customerID, actor *uuid.UUID, in ClaimQrisInput) (*QrisClaim, error) {
	in.ProofURL, in.Note = strings.TrimSpace(in.ProofURL), strings.TrimSpace(in.Note)
	if in.ProofURL == "" {
		return nil, claimInvalid("foto bukti bayar wajib dilampirkan")
	}
	if customerID != nil {
		var owner uuid.UUID
		if err := s.db.GetContext(ctx, &owner, `SELECT customer_id FROM bookings WHERE id = $1 AND tenant_id = $2`, bookingID, tenantID); err != nil || owner != *customerID {
			return nil, claimInvalid("booking tidak ditemukan")
		}
	}
	var att struct {
		ID             uuid.UUID `db:"id"`
		GatewayOrderID string    `db:"gateway_order_id"`
		Scope          string    `db:"payment_scope"`
		Amount         int64     `db:"amount"`
		PayAmount      int64     `db:"pay_amount"`
		Status         string    `db:"status"`
	}
	err := s.db.GetContext(ctx, &att, `
		SELECT id, gateway_order_id, payment_scope, amount, COALESCE(status, '') AS status,
			COALESCE(NULLIF(metadata->>'pay_amount', '')::bigint, amount) AS pay_amount
		FROM booking_payment_attempts
		WHERE booking_id = $1 AND tenant_id = $2 AND method_code = $3 AND gateway_order_id <> ''
		  AND created_at > NOW() - INTERVAL '24 hours'
		ORDER BY created_at DESC LIMIT 1`, bookingID, tenantID, bpay.Method)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, claimInvalid("belum ada QR Bookinaja Pay untuk booking ini dalam 24 jam terakhir")
	}
	if err != nil {
		return nil, err
	}
	switch att.Status {
	case "paid":
		return nil, claimInvalid("QR ini sudah terdeteksi lunas - tidak perlu klaim")
	case attemptStatusClaimed:
		return nil, claimInvalid("QR ini sudah diklaim dan menunggu konfirmasi")
	}
	var name string
	if actor != nil {
		_ = s.db.GetContext(ctx, &name, `SELECT COALESCE(name, '') FROM users WHERE id = $1`, *actor)
	} else if customerID != nil {
		_ = s.db.GetContext(ctx, &name, `SELECT COALESCE(name, '') || ' (pelanggan)' FROM customers WHERE id = $1`, *customerID)
	}
	// Snapshot booking utk dipulihkan bila klaim ditolak.
	var prev string
	if err := s.db.GetContext(ctx, &prev, `SELECT json_build_object('status', status, 'payment_status', payment_status,
		'paid_amount', paid_amount, 'balance_due', balance_due, 'settled_at', settled_at, 'completed_at', completed_at,
		'payment_method', payment_method)::text FROM bookings WHERE id = $1`, bookingID); err != nil {
		return nil, err
	}
	var claimID string
	if err := s.db.GetContext(ctx, &claimID, `
		INSERT INTO bpay_qris_claims (kind, tenant_id, booking_id, attempt_id, gateway_order_id, payment_scope, amount,
			pay_amount, proof_url, note, created_by, created_by_name, created_by_customer, prev_state)
		VALUES ('booking',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
		ON CONFLICT (attempt_id) DO NOTHING RETURNING id::text`,
		tenantID, bookingID, att.ID, att.GatewayOrderID, att.Scope, att.Amount, att.PayAmount,
		in.ProofURL, in.Note, actor, name, customerID != nil, prev); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, claimInvalid("QR ini sudah diklaim dan menunggu konfirmasi")
		}
		return nil, err
	}
	holdCtx := context.WithValue(ctx, holdLedgerKey{}, true)
	payload := map[string]any{"source": "qris_claim", "claim_id": claimID}
	if err := s.processNotification(holdCtx, att.GatewayOrderID, "settlement", "accept", "qris",
		"claim-"+claimID, fmt.Sprintf("%d", att.Amount), payload); err != nil {
		_, _ = s.db.ExecContext(ctx, `DELETE FROM bpay_qris_claims WHERE id = $1`, claimID)
		return nil, err
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE booking_payment_attempts SET status = $2, proof_url = $3, payer_note = $4,
		submitted_at = NOW(), updated_at = NOW() WHERE id = $1`, att.ID, attemptStatusClaimed, in.ProofURL, in.Note)
	if info, err := s.repo.GetBookingNotificationContext(ctx, s.db, bookingID); err == nil {
		_ = s.repo.CreateBookingEvent(ctx, s.db, info, "payment", "payment.qris_claim", "QRIS manual · menunggu konfirmasi",
			fmt.Sprintf("Pembayaran QRIS Rp%s dicatat manual oleh %s (belum terdeteksi otomatis). Saldo menunggu dicocokkan tim Bookinaja.",
				formatRupiahPlain(att.Amount), firstNonEmpty(name, "staf")), map[string]any{"claim_id": claimID, "proof_url": in.ProofURL})
	}
	c, err := s.getClaim(ctx, claimID)
	if err != nil {
		return nil, err
	}
	opsnotify.Notify(opsnotify.EventBookinajaPay, fmt.Sprintf(
		"🧾 *QRIS manual perlu dicek*\n%s · %s\nTagihan Rp%s · dicari di mutasi: *Rp%s*\nRef %s\nCocokkan dgn mutasi %s lalu setujui/tolak:\nhttps://admin.%s/bookinaja-pay",
		c.TenantName, c.OrderNumber, formatRupiahPlain(att.Amount), formatRupiahPlain(att.PayAmount), att.GatewayOrderID, bpay.Load(ctx, s.db).AccountLabel, env.AppDomain()))
	if customerID != nil {
		s.notifyClaim(ctx, c, "Pelanggan klaim sudah bayar QRIS",
			fmt.Sprintf("%s: pembayaran Rp%s belum terdeteksi otomatis - sedang dicocokkan tim Bookinaja.", c.OrderNumber, formatRupiahPlain(att.Amount)))
	}
	return c, nil
}

func firstNonEmpty(v ...string) string {
	for _, x := range v {
		if strings.TrimSpace(x) != "" {
			return x
		}
	}
	return ""
}

// rejectBookingClaimTx: hapus kredit yg ditahan & pulihkan booking ke kondisi
// sebelum klaim (status, status bayar, nominal).
func rejectBookingClaimTx(ctx context.Context, tx *sqlx.Tx, c *QrisClaim, by, reason string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_ledger_entries WHERE source_ref = $1 AND status = 'held'`, c.GatewayOrderID); err != nil {
		return err
	}
	// Tak ada pembayaran lain sejak klaim → pulihkan snapshot persis.
	// Ada pembayaran lain (mis. pelunasan tunai) → cukup kurangi nominal
	// klaim agar pembayaran itu tidak ikut hilang.
	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings b SET
			status = CASE WHEN p.untouched THEN COALESCE(p.prev->>'status', b.status) ELSE b.status END,
			payment_status = CASE
				WHEN p.untouched THEN COALESCE(p.prev->>'payment_status', b.payment_status)
				WHEN GREATEST(COALESCE(b.paid_amount, 0) - $3, 0) <= 0 THEN COALESCE(p.prev->>'payment_status', 'unpaid')
				ELSE 'partial_paid' END,
			paid_amount = CASE WHEN p.untouched THEN COALESCE((p.prev->>'paid_amount')::numeric, b.paid_amount)
				ELSE GREATEST(COALESCE(b.paid_amount, 0) - $3, 0) END,
			balance_due = CASE WHEN p.untouched THEN COALESCE((p.prev->>'balance_due')::numeric, b.balance_due)
				ELSE COALESCE(b.balance_due, 0) + LEAST($3, COALESCE(b.paid_amount, 0)) END,
			settled_at = CASE WHEN p.untouched THEN (p.prev->>'settled_at')::timestamptz ELSE b.settled_at END,
			completed_at = CASE WHEN p.untouched THEN (p.prev->>'completed_at')::timestamptz ELSE b.completed_at END,
			payment_method = CASE WHEN p.untouched THEN p.prev->>'payment_method' ELSE b.payment_method END,
			last_status_changed_at = NOW()
		FROM (
			SELECT c.prev_state AS prev,
				ABS(COALESCE(bk.paid_amount, 0) - COALESCE((c.prev_state->>'paid_amount')::numeric, 0) - $3) < 1 AS untouched
			FROM bpay_qris_claims c JOIN bookings bk ON bk.id = c.booking_id WHERE c.id = $2
		) p
		WHERE b.id = $1`, c.BookingID, c.ID, c.Amount); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE booking_payment_attempts SET status = 'rejected', rejected_at = NOW(),
		admin_note = $2, updated_at = NOW() WHERE gateway_order_id = $1`, c.GatewayOrderID, reason); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'rejected', reviewed_by = $2,
		reviewed_at = NOW(), reject_reason = $3 WHERE id = $1`, c.ID, by, reason)
	return err
}

// ClaimBookingQris POST /admin/bookings/:id/qris-claim (staf tenant).
func (h *Handler) ClaimBookingQris(c *gin.Context) {
	bookingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id booking tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(c.GetString("tenantID")))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "tenant tidak dikenali"})
		return
	}
	var actor *uuid.UUID
	if u, err := uuid.Parse(strings.TrimSpace(c.GetString("userID"))); err == nil {
		actor = &u
	}
	var in ClaimQrisInput
	_ = c.ShouldBindJSON(&in)
	out, err := h.svc.ClaimBookingQris(c.Request.Context(), tenantID, bookingID, nil, actor, in)
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

// CustomerClaimBookingQris POST /customer|/user/me/bookings/:id/qris-claim
// (pelanggan pemilik booking; wajib token customer).
func (h *Handler) CustomerClaimBookingQris(c *gin.Context) {
	bookingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id booking tidak valid"})
		return
	}
	raw, _ := c.Get("customerID")
	cu, err := uuid.Parse(strings.TrimSpace(fmt.Sprint(raw)))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "masuk sebagai pelanggan dulu"})
		return
	}
	var tenantID uuid.UUID
	if err := h.svc.db.GetContext(c.Request.Context(), &tenantID, `SELECT tenant_id FROM bookings WHERE id = $1 AND customer_id = $2`, bookingID, cu); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "booking tidak ditemukan"})
		return
	}
	var in ClaimQrisInput
	_ = c.ShouldBindJSON(&in)
	out, err := h.svc.ClaimBookingQris(c.Request.Context(), tenantID, bookingID, &cu, nil, in)
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

// ---- Lapor ke kasir (pelanggan pesanan menu) ----
//
// Pelanggan sudah bayar QRIS tapi belum terdeteksi → LAPOR (bukan klaim):
// pesanan TIDAK dianggap lunas; kasir dapat notifikasi, mengecek bukti/mutasi,
// lalu mencatat klaim via ClaimQris. Mencegah bukti palsu langsung memicu
// dapur (pesanan meja = bayar dulu baru diproses).

// minReportAge: QR harus sudah tampil sekian lama sebelum boleh dilapor -
// beri waktu deteksi otomatis & cegah lapor terburu-buru.
const minReportAge = 60 * time.Second

type ReportQrisResult struct {
	ReportedAt time.Time `json:"reported_at"`
	Already    bool      `json:"already"`
}

func (s *Service) ReportQris(ctx context.Context, salesOrderID, customerID uuid.UUID, in ClaimQrisInput) (*ReportQrisResult, error) {
	in.ProofURL, in.Note = strings.TrimSpace(in.ProofURL), strings.TrimSpace(in.Note)
	if len(in.Note) > 300 {
		in.Note = in.Note[:300]
	}
	var head struct {
		TenantID    uuid.UUID `db:"tenant_id"`
		OrderNumber string    `db:"order_number"`
		Status      string    `db:"status"`
	}
	if err := s.db.GetContext(ctx, &head, `SELECT tenant_id, COALESCE(order_number, '') AS order_number, status
		FROM sales_orders WHERE id = $1 AND customer_id = $2`, salesOrderID, customerID); err != nil {
		return nil, claimInvalid("pesanan tidak ditemukan")
	}
	if head.Status == "cancelled" {
		return nil, claimInvalid("pesanan sudah dibatalkan")
	}
	var att struct {
		ID         uuid.UUID  `db:"id"`
		Amount     int64      `db:"amount"`
		PayAmount  int64      `db:"pay_amount"`
		Status     string     `db:"status"`
		CreatedAt  time.Time  `db:"created_at"`
		ReportedAt *time.Time `db:"reported_at"`
	}
	err := s.db.GetContext(ctx, &att, `
		SELECT id, amount, COALESCE(status, '') AS status, created_at,
			COALESCE(NULLIF(metadata->>'pay_amount', '')::bigint, amount) AS pay_amount,
			NULLIF(metadata->>'reported_at', '')::timestamptz AS reported_at
		FROM sales_order_payment_attempts
		WHERE sales_order_id = $1 AND tenant_id = $2 AND method_code = $3 AND gateway_order_id <> ''
		  AND created_at > NOW() - INTERVAL '24 hours'
		ORDER BY created_at DESC LIMIT 1`, salesOrderID, head.TenantID, bpay.Method)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, claimInvalid("belum ada QRIS untuk pesanan ini")
	}
	if err != nil {
		return nil, err
	}
	switch att.Status {
	case "paid":
		return nil, claimInvalid("pembayaran sudah terdeteksi lunas")
	case attemptStatusClaimed:
		return nil, claimInvalid("pembayaran sudah dicatat kasir dan sedang dikonfirmasi")
	}
	if att.ReportedAt != nil {
		return &ReportQrisResult{ReportedAt: *att.ReportedAt, Already: true}, nil
	}
	if time.Since(att.CreatedAt) < minReportAge {
		return nil, claimInvalid("tunggu sebentar - pembayaran biasanya terdeteksi otomatis dalam 1 menit")
	}
	now := time.Now()
	if _, err := s.db.ExecContext(ctx, `UPDATE sales_order_payment_attempts
		SET metadata = metadata || jsonb_build_object('reported_at', $2::text, 'report_proof_url', $3::text, 'report_note', $4::text),
			updated_at = NOW()
		WHERE id = $1`, att.ID, now.UTC().Format(time.RFC3339), in.ProofURL, in.Note); err != nil {
		return nil, err
	}
	var name string
	_ = s.db.GetContext(ctx, &name, `SELECT COALESCE(name, '') FROM customers WHERE id = $1`, customerID)
	_, _ = s.db.ExecContext(ctx, `INSERT INTO sales_order_events
		(id, sales_order_id, tenant_id, event_type, description, amount, method_code, metadata, actor_type, actor_name, created_at)
		VALUES ($1,$2,$3,'payment',$4,$5,$6,$7::jsonb,'customer',$8,NOW())`,
		uuid.New(), salesOrderID, head.TenantID, "Pelanggan melapor sudah bayar QRIS · perlu dicek kasir",
		att.Amount, bpay.Method, fmt.Sprintf(`{"report_proof_url":%q}`, in.ProofURL), name)
	if s.notifier != nil {
		// Tagihan = hak tenant; nominal di HP pelanggan = tagihan + kode unik
		// verifikasi (milik platform) - ditampilkan terpisah agar tak rancu.
		body := fmt.Sprintf("%s: pelanggan lapor sudah bayar QRIS tapi belum terdeteksi. Tagihan Rp%s · di HP pelanggan Rp%s (termasuk kode unik). Cek bukti lalu catat klaim.",
			head.OrderNumber, formatRupiahPlain(att.Amount), formatRupiahPlain(att.PayAmount))
		go s.notifier.NotifyTenantStaff(context.Background(), head.TenantID.String(), "", "Pelanggan lapor sudah bayar", body,
			map[string]string{"type": "qris_report", "order_id": salesOrderID.String()})
	}
	return &ReportQrisResult{ReportedAt: now}, nil
}

// CustomerReportQris POST /public/guest-orders/:id/qris-report |
// /user/me/orders/:id/qris-report (pelanggan pemilik pesanan).
func (h *Handler) CustomerReportQris(c *gin.Context) {
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id pesanan tidak valid"})
		return
	}
	raw, _ := c.Get("customerID")
	cu, err := uuid.Parse(strings.TrimSpace(fmt.Sprint(raw)))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akses pesanan tidak valid"})
		return
	}
	var in ClaimQrisInput
	_ = c.ShouldBindJSON(&in)
	out, err := h.svc.ReportQris(c.Request.Context(), orderID, cu, in)
	if err != nil {
		claimFail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}
