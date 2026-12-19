package whatsapp

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/lib/pq"
)

// --- Model ---

// Audience = kriteria pemilihan penerima broadcast (snapshot saat dibuat).
type Audience struct {
	Status string   `json:"status,omitempty"` // filter status kontak (opsional)
	Tags   []string `json:"tags,omitempty"`   // kontak dengan salah satu tag ini
}

// Broadcast = satu kampanye kirim-template ke banyak kontak.
type Broadcast struct {
	ID           uuid.UUID      `db:"id" json:"id"`
	AccountID    uuid.UUID      `db:"account_id" json:"account_id"`
	Name         string         `db:"name" json:"name"`
	TemplateName string         `db:"template_name" json:"template_name"`
	TemplateLang string         `db:"template_lang" json:"template_lang"`
	Category     string         `db:"category" json:"category"`
	Params       pq.StringArray `db:"params" json:"params"`
	Audience     []byte         `db:"audience" json:"-"`
	Status       string         `db:"status" json:"status"`
	Total        int            `db:"total" json:"total"`
	Sent         int            `db:"sent" json:"sent"`
	Failed       int            `db:"failed" json:"failed"`
	CreatedBy    string         `db:"created_by" json:"created_by"`
	CreatedAt    time.Time      `db:"created_at" json:"created_at"`
	StartedAt    *time.Time     `db:"started_at" json:"started_at,omitempty"`
	FinishedAt   *time.Time     `db:"finished_at" json:"finished_at,omitempty"`
}

// BroadcastRecipient = penerima per kampanye + status pengirimannya.
type BroadcastRecipient struct {
	ID          uuid.UUID `db:"id" json:"id"`
	BroadcastID uuid.UUID `db:"broadcast_id" json:"broadcast_id"`
	ContactID   uuid.UUID `db:"contact_id" json:"contact_id"`
	WAPhone     string    `db:"wa_phone" json:"wa_phone"`
	Status      string    `db:"status" json:"status"`
	WAMessageID string    `db:"wa_message_id" json:"wa_message_id"`
	Error       string    `db:"error" json:"error"`
	UpdatedAt   time.Time `db:"updated_at" json:"updated_at"`
}

// --- Repository ---

// audienceWhere membangun klausa WHERE + args untuk memilih kontak (mulai $2;
// $1 dicadangkan untuk account_id oleh pemanggil bila perlu). Selalu kecualikan
// opt-out marketing.
func audienceWhere(startIdx int, a Audience) (string, []any) {
	where := "marketing_opt_out = false"
	args := []any{}
	idx := startIdx
	if a.Status != "" {
		args = append(args, a.Status)
		where += " AND status = $" + itoa(idx)
		idx++
	}
	if len(a.Tags) > 0 {
		args = append(args, pq.StringArray(a.Tags))
		where += " AND tags && $" + itoa(idx) + "::text[]"
		idx++
	}
	return where, args
}

// CountAudience menghitung jumlah kontak yang cocok (untuk pratinjau sebelum kirim).
func (r *Repository) CountAudience(ctx context.Context, accountID uuid.UUID, a Audience) (int, error) {
	where, extra := audienceWhere(2, a)
	args := append([]any{accountID}, extra...)
	var n int
	err := r.db.GetContext(ctx, &n,
		`SELECT count(*) FROM whatsapp_contacts WHERE account_id = $1 AND `+where, args...)
	return n, err
}

// CreateBroadcast menyimpan kampanye + snapshot penerima dari audiens. Status awal
// 'queued'; worker yang akan mengirim.
func (r *Repository) CreateBroadcast(ctx context.Context, b *Broadcast, a Audience) (uuid.UUID, error) {
	audJSON, _ := json.Marshal(a)
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return uuid.Nil, err
	}
	defer tx.Rollback() //nolint:errcheck

	var id uuid.UUID
	err = tx.QueryRowxContext(ctx, `
		INSERT INTO whatsapp_broadcasts
			(account_id, name, template_name, template_lang, category, params, audience, created_by, status)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'queued')
		RETURNING id
	`, b.AccountID, b.Name, b.TemplateName, orDefault(b.TemplateLang, "id"),
		orDefault(b.Category, "marketing"), b.Params, audJSON, b.CreatedBy).Scan(&id)
	if err != nil {
		return uuid.Nil, err
	}

	// Snapshot penerima.
	where, extra := audienceWhere(3, a)
	args := append([]any{id, b.AccountID}, extra...)
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO whatsapp_broadcast_recipients (broadcast_id, contact_id, wa_phone)
		SELECT $1, id, wa_phone FROM whatsapp_contacts
		WHERE account_id = $2 AND `+where+`
		ON CONFLICT DO NOTHING
	`, args...); err != nil {
		return uuid.Nil, err
	}

	// Set total = jumlah penerima ter-snapshot.
	if _, err := tx.ExecContext(ctx, `
		UPDATE whatsapp_broadcasts SET total =
			(SELECT count(*) FROM whatsapp_broadcast_recipients WHERE broadcast_id = $1)
		WHERE id = $1`, id); err != nil {
		return uuid.Nil, err
	}
	return id, tx.Commit()
}

func (r *Repository) ListBroadcasts(ctx context.Context, accountID uuid.UUID) ([]Broadcast, error) {
	var out []Broadcast
	err := r.db.SelectContext(ctx, &out,
		`SELECT * FROM whatsapp_broadcasts WHERE account_id = $1 ORDER BY created_at DESC LIMIT 100`, accountID)
	return out, err
}

func (r *Repository) GetBroadcast(ctx context.Context, id uuid.UUID) (*Broadcast, error) {
	var b Broadcast
	err := r.db.GetContext(ctx, &b, `SELECT * FROM whatsapp_broadcasts WHERE id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &b, err
}

func (r *Repository) ListRecipients(ctx context.Context, broadcastID uuid.UUID, limit int) ([]BroadcastRecipient, error) {
	if limit <= 0 || limit > 1000 {
		limit = 500
	}
	var out []BroadcastRecipient
	err := r.db.SelectContext(ctx, &out,
		`SELECT * FROM whatsapp_broadcast_recipients WHERE broadcast_id = $1 ORDER BY updated_at DESC LIMIT $2`,
		broadcastID, limit)
	return out, err
}

// CancelBroadcast membatalkan kampanye yang belum selesai (queued/running).
func (r *Repository) CancelBroadcast(ctx context.Context, id uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_broadcasts SET status = 'canceled', finished_at = now()
		WHERE id = $1 AND status IN ('queued','running')`, id)
	return affected(res, err)
}

// --- Worker helpers ---

// nextRunnableBroadcast mengambil satu kampanye queued/running & menandainya running.
func (r *Repository) nextRunnableBroadcast(ctx context.Context) (*Broadcast, error) {
	var b Broadcast
	err := r.db.GetContext(ctx, &b, `
		SELECT * FROM whatsapp_broadcasts
		WHERE status IN ('queued','running')
		ORDER BY created_at ASC LIMIT 1`)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if b.Status == "queued" {
		_, _ = r.db.ExecContext(ctx,
			`UPDATE whatsapp_broadcasts SET status = 'running', started_at = COALESCE(started_at, now()) WHERE id = $1`, b.ID)
	}
	return &b, nil
}

// queuedRecipients mengambil sebatch penerima yang belum terkirim.
func (r *Repository) queuedRecipients(ctx context.Context, broadcastID uuid.UUID, limit int) ([]BroadcastRecipient, error) {
	var out []BroadcastRecipient
	err := r.db.SelectContext(ctx, &out, `
		SELECT * FROM whatsapp_broadcast_recipients
		WHERE broadcast_id = $1 AND status = 'queued'
		ORDER BY id LIMIT $2`, broadcastID, limit)
	return out, err
}

// markRecipient memutakhirkan status penerima + counter kampanye (atomik).
func (r *Repository) markRecipient(ctx context.Context, rec *BroadcastRecipient, status, waMsgID, errMsg string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck
	if _, err := tx.ExecContext(ctx, `
		UPDATE whatsapp_broadcast_recipients
		SET status = $2, wa_message_id = $3, error = $4, updated_at = now()
		WHERE id = $1`, rec.ID, status, waMsgID, errMsg); err != nil {
		return err
	}
	col := "sent"
	if status == "failed" {
		col = "failed"
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE whatsapp_broadcasts SET `+col+` = `+col+` + 1 WHERE id = $1`, rec.BroadcastID); err != nil {
		return err
	}
	return tx.Commit()
}

// finalizeIfDone menandai kampanye 'done' bila tak ada lagi penerima queued.
func (r *Repository) finalizeIfDone(ctx context.Context, broadcastID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_broadcasts SET status = 'done', finished_at = now()
		WHERE id = $1 AND status = 'running'
		  AND NOT EXISTS (
			SELECT 1 FROM whatsapp_broadcast_recipients
			WHERE broadcast_id = $1 AND status = 'queued')`, broadcastID)
	return err
}

// broadcastStatus mengembalikan status kampanye saat ini (untuk cek pembatalan).
func (r *Repository) broadcastStatus(ctx context.Context, id uuid.UUID) (string, error) {
	var s string
	err := r.db.GetContext(ctx, &s, `SELECT status FROM whatsapp_broadcasts WHERE id = $1`, id)
	return s, err
}

// SetOptOut menandai kontak berhenti/berlangganan broadcast marketing.
func (r *Repository) SetOptOut(ctx context.Context, contactID uuid.UUID, out bool) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE whatsapp_contacts SET marketing_opt_out = $2, updated_at = now() WHERE id = $1`, contactID, out)
	return affected(res, err)
}

// UpsertOptOut mencatat BERHENTI/MULAI dari nomor tenant (tanpa isi chat).
func (r *Repository) UpsertOptOut(ctx context.Context, accountID uuid.UUID, phone, name string, out bool) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO whatsapp_contacts (account_id, wa_phone, profile_name, status, marketing_opt_out, updated_at)
		VALUES ($1,$2,$3,'resolved',$4,now())
		ON CONFLICT (account_id, wa_phone) DO UPDATE SET
			marketing_opt_out = EXCLUDED.marketing_opt_out, updated_at = now()`,
		accountID, phone, name, out)
	return err
}
