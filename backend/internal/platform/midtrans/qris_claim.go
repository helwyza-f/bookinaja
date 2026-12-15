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
		"🧾 *QRIS manual perlu dicek*\n%s · %s\nTagihan Rp%s · dicari di mutasi: *Rp%s*\nRef %s\nCocokkan dgn mutasi Livin lalu setujui/tolak:\nhttps://admin.%s/bookinaja-pay",
		tenantName, orderNumber, formatRupiahPlain(amount), formatRupiahPlain(payAmount), gatewayOrderID, env.AppDomain()))
	return s.getClaim(ctx, claimID)
}

const claimSelect = `
	SELECT c.id::text AS id, c.tenant_id::text AS tenant_id, t.name AS tenant_name,
		c.sales_order_id::text AS sales_order_id, COALESCE(so.order_number, '') AS order_number,
		c.gateway_order_id, c.amount, c.pay_amount, c.proof_url, c.note, c.status, c.created_by_name,
		c.reviewed_by, c.reviewed_at, c.reject_reason, c.created_at
	FROM bpay_qris_claims c
	JOIN tenants t ON t.id = c.tenant_id
	LEFT JOIN sales_orders so ON so.id = c.sales_order_id`

func (s *Service) getClaim(ctx context.Context, id string) (*QrisClaim, error) {
	var c QrisClaim
	if err := s.db.GetContext(ctx, &c, claimSelect+` WHERE c.id = $1`, id); err != nil {
		return nil, err
	}
	return &c, nil
}

// ListQrisClaims utk panel platform. status kosong = semua.
func (s *Service) ListQrisClaims(ctx context.Context, status string) ([]QrisClaim, error) {
	out := []QrisClaim{}
	q := claimSelect
	args := []any{}
	if status != "" {
		q += ` WHERE c.status = $1`
		args = append(args, status)
	}
	q += ` ORDER BY (c.status = 'pending') DESC, c.created_at DESC LIMIT 200`
	return out, s.db.SelectContext(ctx, &out, q, args...)
}

// ApproveQrisClaim: dana sudah dicocokkan di mutasi → kredit saldo tenant
// lewat pipeline settlement yang sama dgn webhook (idempoten).
func (s *Service) ApproveQrisClaim(ctx context.Context, id, by string) (*QrisClaim, error) {
	c, err := s.getClaim(ctx, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, claimInvalid("klaim tidak ditemukan")
		}
		return nil, err
	}
	if c.Status != "pending" {
		return nil, claimInvalid("klaim sudah diproses")
	}
	payload := map[string]any{"source": "qris_claim", "claim_id": c.ID, "approved_by": by}
	if err := s.processNotification(ctx, c.GatewayOrderID, "settlement", "accept", "qris",
		"claim-"+c.ID, fmt.Sprintf("%d", c.Amount), payload); err != nil {
		return nil, err
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE bpay_qris_claims SET reviewed_by = $2 WHERE id = $1`, c.ID, by)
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
		if _, err := tx.ExecContext(ctx, `
			UPDATE sales_orders SET
				paid_amount = GREATEST(COALESCE(paid_amount, 0) - $2, 0),
				balance_due = GREATEST(grand_total - GREATEST(COALESCE(paid_amount, 0) - $2, 0), 0),
				payment_status = CASE WHEN GREATEST(COALESCE(paid_amount, 0) - $2, 0) <= 0 THEN 'unpaid' ELSE 'partial_paid' END,
				status = CASE WHEN status IN ('paid', 'completed') THEN 'open' ELSE status END,
				completed_at = CASE WHEN status = 'completed' THEN NULL ELSE completed_at END,
				updated_at = NOW()
			WHERE id = $1 AND status <> 'cancelled'`, c.SalesOrderID, c.Amount); err != nil {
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
	go s.notifier.NotifyTenantStaff(context.Background(), c.TenantID, "", title, body, data)
}

// markClaimApprovedTx dipanggil pipeline settlement: klaim pending utk
// attempt ini otomatis disetujui (webhook QiosPay menyusul / approve admin).
func markClaimApprovedTx(ctx context.Context, tx *sqlx.Tx, attemptID uuid.UUID) error {
	_, err := tx.ExecContext(ctx, `UPDATE bpay_qris_claims SET status = 'approved', reviewed_at = NOW(),
		reviewed_by = CASE WHEN reviewed_by = '' THEN 'otomatis (QiosPay)' ELSE reviewed_by END
		WHERE attempt_id = $1 AND status = 'pending'`, attemptID)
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
