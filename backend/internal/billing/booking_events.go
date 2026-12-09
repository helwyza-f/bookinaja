package billing

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// Riwayat booking (booking_events) untuk pembayaran manual: upload bukti oleh
// customer, verifikasi/tolak oleh staf, dan pembayaran yang dicatat staf.

type actorUserKey struct{}

// WithActorUser menempelkan staf (users.id) yang memicu aksi ke context, supaya
// riwayat booking bisa menampilkan siapa yang memverifikasi/menolak.
func WithActorUser(ctx context.Context, userID uuid.UUID) context.Context {
	return context.WithValue(ctx, actorUserKey{}, userID)
}

func actorUserFrom(ctx context.Context) *uuid.UUID {
	if v, ok := ctx.Value(actorUserKey{}).(uuid.UUID); ok && v != uuid.Nil {
		return &v
	}
	return nil
}

type paymentEvent struct {
	BookingID   uuid.UUID
	TenantID    uuid.UUID
	CustomerID  *uuid.UUID
	ActorType   string // customer | admin | platform
	ActorUserID *uuid.UUID
	ActorName   string
	EventType   string
	Title       string
	Description string
	Metadata    map[string]any
}

// logPaymentEvent menulis satu baris riwayat di dalam tx. Opsional: gagal tulis
// tidak membatalkan pembayaran (dibungkus savepoint).
func logPaymentEvent(ctx context.Context, tx *sqlx.Tx, e paymentEvent) {
	meta, _ := json.Marshal(e.Metadata)
	if len(meta) == 0 || string(meta) == "null" {
		meta = []byte(`{}`)
	}
	_, _ = tx.ExecContext(ctx, `SAVEPOINT payment_booking_event`)
	_, err := tx.ExecContext(ctx, `
		INSERT INTO booking_events (
			id, booking_id, tenant_id, customer_id, actor_user_id, actor_type, actor_name, actor_email, actor_role, event_type, title, description, metadata, created_at
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			COALESCE(NULLIF($7, ''), (SELECT name FROM users WHERE id = $5), ''),
			COALESCE((SELECT email FROM users WHERE id = $5), ''),
			COALESCE((SELECT role FROM users WHERE id = $5), ''),
			$8, $9, $10, $11, NOW()
		)`,
		uuid.New(), e.BookingID, e.TenantID, e.CustomerID, e.ActorUserID, e.ActorType, e.ActorName,
		e.EventType, e.Title, e.Description, meta,
	)
	if err != nil {
		_, _ = tx.ExecContext(ctx, `ROLLBACK TO SAVEPOINT payment_booking_event`)
		return
	}
	_, _ = tx.ExecContext(ctx, `RELEASE SAVEPOINT payment_booking_event`)
}

func rupiah(v int64) string {
	s := fmt.Sprintf("%d", v)
	out := ""
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			out += "."
		}
		out += string(c)
	}
	return "Rp" + out
}

func scopeLabel(scope string) string {
	if scope == "settlement" {
		return "pelunasan"
	}
	return "DP"
}

// verifyEvent: riwayat hasil verifikasi/tolak bukti, berisi jam upload aslinya.
func verifyEvent(ctx context.Context, a BookingPaymentAttempt, approve bool, note string, platform bool, platformActor string) paymentEvent {
	ev := paymentEvent{
		BookingID:   a.BookingID,
		TenantID:    a.TenantID,
		CustomerID:  a.CustomerID,
		ActorType:   "admin",
		ActorUserID: actorUserFrom(ctx),
		Metadata: map[string]any{
			"attempt_id": a.ID, "scope": a.PaymentScope, "amount": a.Amount,
			"method": a.MethodCode, "method_label": a.MethodLabel,
			"reference": a.ReferenceCode, "proof_url": a.ProofURL, "notes": note,
			"submitted_at": a.SubmittedAt,
		},
	}
	if platform {
		ev.ActorType = "platform"
		ev.ActorName = platformActor
		if ev.ActorName == "" {
			ev.ActorName = "Tim Bookinaja"
		}
	}
	label := scopeLabel(a.PaymentScope)
	if approve {
		ev.EventType = "payment.proof.verified"
		ev.Title = fmt.Sprintf("Bukti %s diverifikasi", label)
		ev.Description = fmt.Sprintf("%s via %s diterima.", rupiah(a.Amount), a.MethodLabel)
	} else {
		ev.EventType = "payment.proof.rejected"
		ev.Title = fmt.Sprintf("Bukti %s ditolak", label)
		ev.Description = fmt.Sprintf("Bukti %s %s via %s ditolak.", label, rupiah(a.Amount), a.MethodLabel)
	}
	if note != "" {
		ev.Description += " Catatan: " + note
	}
	return ev
}
