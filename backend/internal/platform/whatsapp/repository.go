package whatsapp

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
)

// ErrNotFound dikembalikan bila baris tak ada.
var ErrNotFound = errors.New("whatsapp: tidak ditemukan")

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

func itoa(n int) string { return strconv.Itoa(n) }

// --- Accounts ---

// UpsertAccount menyimpan/mengganti kredensial WABA berdasarkan phone_number_id.
func (r *Repository) UpsertAccount(ctx context.Context, a *Account) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.db.QueryRowxContext(ctx, `
		INSERT INTO whatsapp_accounts (
			owner_type, owner_id, waba_id, phone_number_id, display_phone,
			display_name, access_token_enc, app_secret_enc, verify_token,
			status, billing_mode, markup_bps, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
		ON CONFLICT (phone_number_id) DO UPDATE SET
			owner_type = EXCLUDED.owner_type,
			owner_id = EXCLUDED.owner_id,
			-- Jangan timpa dengan nilai kosong: seed env / save UI parsial tak
			-- boleh menghapus waba_id/display/verify yang sudah benar.
			waba_id = COALESCE(NULLIF(EXCLUDED.waba_id, ''), whatsapp_accounts.waba_id),
			display_phone = COALESCE(NULLIF(EXCLUDED.display_phone, ''), whatsapp_accounts.display_phone),
			display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), whatsapp_accounts.display_name),
			access_token_enc = COALESCE(EXCLUDED.access_token_enc, whatsapp_accounts.access_token_enc),
			app_secret_enc = COALESCE(EXCLUDED.app_secret_enc, whatsapp_accounts.app_secret_enc),
			verify_token = COALESCE(NULLIF(EXCLUDED.verify_token, ''), whatsapp_accounts.verify_token),
			status = EXCLUDED.status,
			billing_mode = EXCLUDED.billing_mode,
			markup_bps = EXCLUDED.markup_bps,
			updated_at = now()
		RETURNING id
	`, a.OwnerType, a.OwnerID, a.WABAID, a.PhoneNumberID, a.DisplayPhone,
		a.DisplayName, a.AccessTokenEnc, a.AppSecretEnc, a.VerifyToken,
		a.Status, a.BillingMode, a.MarkupBps).Scan(&id)
	return id, err
}

func scanAccountFlags(a *Account) *Account {
	a.HasAccessToken = len(a.AccessTokenEnc) > 0
	return a
}

func (r *Repository) AccountByID(ctx context.Context, id uuid.UUID) (*Account, error) {
	var a Account
	err := r.db.GetContext(ctx, &a, `SELECT * FROM whatsapp_accounts WHERE id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return scanAccountFlags(&a), nil
}

// AccountByPhoneNumberID meresolusi webhook masuk → akun pemilik.
func (r *Repository) AccountByPhoneNumberID(ctx context.Context, pnid string) (*Account, error) {
	var a Account
	err := r.db.GetContext(ctx, &a, `SELECT * FROM whatsapp_accounts WHERE phone_number_id = $1`, pnid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return scanAccountFlags(&a), nil
}

// ListAccounts mengembalikan semua akun (Fase 1 biasanya 1, milik platform).
func (r *Repository) ListAccounts(ctx context.Context) ([]Account, error) {
	var out []Account
	if err := r.db.SelectContext(ctx, &out, `SELECT * FROM whatsapp_accounts ORDER BY created_at`); err != nil {
		return nil, err
	}
	for i := range out {
		scanAccountFlags(&out[i])
	}
	return out, nil
}

// --- Contacts ---

// UpsertContactInbound menyimpan kontak untuk pesan MASUK: set last_inbound_at,
// naikkan unread, dan "buka kembali" percakapan yang sudah resolved. Mengembalikan
// apakah kontak baru dibuat (xmax=0 = INSERT, andal - bukan heuristik timestamp).
func (r *Repository) UpsertContactInbound(ctx context.Context, accountID uuid.UUID, phone, name string, inboundAt *time.Time) (c *Contact, inserted bool, err error) {
	c = &Contact{}
	err = r.db.QueryRowxContext(ctx, `
		INSERT INTO whatsapp_contacts (account_id, wa_phone, profile_name, last_inbound_at, unread_in, status, updated_at)
		VALUES ($1,$2,$3,$4, 1, 'open', now())
		ON CONFLICT (account_id, wa_phone) DO UPDATE SET
			profile_name = CASE WHEN EXCLUDED.profile_name <> '' THEN EXCLUDED.profile_name ELSE whatsapp_contacts.profile_name END,
			last_inbound_at = COALESCE(EXCLUDED.last_inbound_at, whatsapp_contacts.last_inbound_at),
			unread_in = whatsapp_contacts.unread_in + 1,
			status = CASE WHEN whatsapp_contacts.status = 'resolved' THEN 'open' ELSE whatsapp_contacts.status END,
			updated_at = now()
		RETURNING id, account_id, wa_phone, profile_name, status, assignee, tags,
		          unread_in, last_read_at, last_inbound_at, created_at, updated_at,
		          (xmax = 0) AS inserted
	`, accountID, phone, name, inboundAt).Scan(
		&c.ID, &c.AccountID, &c.WAPhone, &c.ProfileName, &c.Status, &c.Assignee,
		&c.Tags, &c.UnreadIn, &c.LastReadAt, &c.LastInboundAt, &c.CreatedAt, &c.UpdatedAt,
		&inserted,
	)
	return c, inserted, err
}

// MarkRead menandai percakapan sudah dibaca admin: unread=0 & last_read_at=now.
func (r *Repository) MarkRead(ctx context.Context, contactID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_contacts SET unread_in = 0, last_read_at = now(), updated_at = now()
		WHERE id = $1`, contactID)
	return err
}

// SetStatus mengubah status percakapan (open/pending/resolved).
func (r *Repository) SetStatus(ctx context.Context, contactID uuid.UUID, status string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_contacts SET status = $2, updated_at = now() WHERE id = $1`,
		contactID, status)
	return affected(res, err)
}

// SetAssignee menetapkan PIC (kosong = lepas penugasan).
func (r *Repository) SetAssignee(ctx context.Context, contactID uuid.UUID, assignee string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE whatsapp_contacts SET assignee=$2,updated_at=now() WHERE id=$1`, contactID, assignee)
	if err = affected(res, err); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `
		UPDATE leads SET owner_admin=$2,
			owner_pic_id=(SELECT id FROM crm_pic_members WHERE lower(email)=lower($2) LIMIT 1),
			updated_at=now()
		WHERE contact_id=$1`, contactID, strings.TrimSpace(assignee)); err != nil {
		return err
	}
	return tx.Commit()
}

// SetTags mengganti seluruh tag kontak.
func (r *Repository) SetTags(ctx context.Context, contactID uuid.UUID, tags []string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_contacts SET tags = $2, updated_at = now() WHERE id = $1`,
		contactID, pq.StringArray(tags))
	return affected(res, err)
}

func affected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// --- Notes (catatan internal) ---

// AddNote menambah catatan internal pada kontak.
func (r *Repository) AddNote(ctx context.Context, contactID uuid.UUID, author, body string) (*Note, error) {
	var n Note
	err := r.db.GetContext(ctx, &n, `
		INSERT INTO whatsapp_notes (contact_id, author, body)
		VALUES ($1,$2,$3) RETURNING *`, contactID, author, body)
	return &n, err
}

// ListNotes mengembalikan catatan kontak (terbaru dulu).
func (r *Repository) ListNotes(ctx context.Context, contactID uuid.UUID) ([]Note, error) {
	out := []Note{} // [] bukan null di JSON
	err := r.db.SelectContext(ctx, &out, `
		SELECT * FROM whatsapp_notes WHERE contact_id = $1 ORDER BY created_at DESC`, contactID)
	return out, err
}

func (r *Repository) ContactByID(ctx context.Context, id uuid.UUID) (*Contact, error) {
	var c Contact
	err := r.db.GetContext(ctx, &c, `SELECT * FROM whatsapp_contacts WHERE id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &c, err
}

// --- Messages ---

// InsertMessage menyimpan pesan. Idempotent terhadap wa_message_id (retry Meta).
func (r *Repository) InsertMessage(ctx context.Context, m *Message) error {
	_, err := r.InsertMessageNew(ctx, m)
	return err
}

// InsertMessageNew = InsertMessage + melaporkan apakah baris benar-benar baru
// (false = duplikat retry webhook → jangan picu balasan otomatis lagi).
func (r *Repository) InsertMessageNew(ctx context.Context, m *Message) (bool, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO whatsapp_messages (
			account_id, contact_id, direction, wa_message_id, msg_type, body,
			template_name, category, status, error,
			media_id, media_mime, media_filename, media_url,
			billable, cost_micros, auto_reply)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
		ON CONFLICT DO NOTHING
	`, m.AccountID, m.ContactID, m.Direction, m.WAMessageID, m.MsgType, m.Body,
		m.TemplateName, m.Category, m.Status, m.Error,
		m.MediaID, m.MediaMime, m.MediaFilename, m.MediaURL,
		m.Billable, m.CostMicros, m.AutoReply)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	// Balasan bot tidak dihitung sebagai outreach tim (stage lead tetap).
	if m.Direction == "out" && m.AutoReply == "" {
		_, err = tx.ExecContext(ctx, `
			UPDATE leads SET first_contacted_at=COALESCE(first_contacted_at,now()),
				stage=CASE WHEN stage='new' THEN 'contacted' ELSE stage END,
				last_activity_at=now(),updated_at=now()
			WHERE contact_id=$1`, m.ContactID)
		if err != nil {
			return false, err
		}
		_, _ = tx.ExecContext(ctx, `
			INSERT INTO crm_lead_activities(lead_id,pic_id,event_type,to_value)
			SELECT id,owner_pic_id,'outreach',$2 FROM leads WHERE contact_id=$1`, m.ContactID, m.MsgType)
	}
	return n > 0, tx.Commit()
}

// SetContactSource mengisi sumber chat bila belum pernah terisi.
func (r *Repository) SetContactSource(ctx context.Context, contactID uuid.UUID, source, detail string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_contacts SET source=$2, source_detail=$3
		WHERE id=$1 AND source=''`, contactID, truncateStr(source, 32), truncateStr(detail, 255))
	return err
}

// PrevInboundAt = waktu pesan MASUK terakhir kontak sebelum pesan tsb (nil bila tidak ada).
func (r *Repository) PrevInboundAt(ctx context.Context, contactID uuid.UUID, excludeWAID string) (*time.Time, error) {
	var t sql.NullTime
	err := r.db.GetContext(ctx, &t, `
		SELECT max(created_at) FROM whatsapp_messages
		WHERE contact_id=$1 AND direction='in' AND wa_message_id <> $2`, contactID, excludeWAID)
	if err != nil || !t.Valid {
		return nil, err
	}
	return &t.Time, nil
}

func truncateStr(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// UpdateStatusByWAID memutakhirkan status pengiriman dari webhook status.
func (r *Repository) UpdateStatusByWAID(ctx context.Context, accountID uuid.UUID, waID, status, errMsg string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_messages SET status = $3, error = $4
		WHERE account_id = $1 AND wa_message_id = $2 AND wa_message_id <> ''
	`, accountID, waID, status, errMsg)
	return err
}

// MessagesByContact mengembalikan riwayat 1 kontak (lama→baru).
func (r *Repository) MessagesByContact(ctx context.Context, contactID uuid.UUID, limit int) ([]Message, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	out := []Message{} // [] bukan null di JSON
	err := r.db.SelectContext(ctx, &out, `
		SELECT * FROM whatsapp_messages WHERE contact_id = $1
		ORDER BY created_at ASC LIMIT $2
	`, contactID, limit)
	return out, err
}

// ThreadFilter menyaring daftar percakapan inbox.
type ThreadFilter struct {
	Status     string // "" = semua, atau open/pending/resolved
	Assignee   string // "" = semua, "me:<val>" cocokkan persis
	UnreadOnly bool
	Search     string // cocokkan nama/nomor (ILIKE)
	Limit      int
}

// ListThreads mengembalikan ringkasan percakapan per kontak untuk 1 akun, dengan
// kolom CRM (status/assignee/tags/unread) dan filter opsional.
func (r *Repository) ListThreads(ctx context.Context, accountID uuid.UUID, f ThreadFilter) ([]Thread, error) {
	limit := f.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	args := []any{accountID}
	where := "c.account_id = $1"
	if f.Status != "" {
		args = append(args, f.Status)
		where += " AND c.status = $" + itoa(len(args))
	}
	if f.Assignee != "" {
		args = append(args, f.Assignee)
		where += " AND c.assignee = $" + itoa(len(args))
	}
	if f.UnreadOnly {
		where += " AND c.unread_in > 0"
	}
	if s := strings.TrimSpace(f.Search); s != "" {
		args = append(args, "%"+s+"%")
		where += " AND (c.profile_name ILIKE $" + itoa(len(args)) + " OR c.wa_phone ILIKE $" + itoa(len(args)) + ")"
	}
	args = append(args, limit)
	q := `
		SELECT c.id, c.account_id, c.wa_phone, c.profile_name, c.status, c.assignee,
		       c.tags, c.unread_in, c.last_read_at, c.last_inbound_at,
		       c.created_at, c.updated_at, c.source, c.source_detail,
		       COALESCE(lm.body, '') AS last_message,
		       COALESCE(lm.direction, '') AS last_direction,
		       lm.created_at AS last_at
		FROM whatsapp_contacts c
		LEFT JOIN LATERAL (
			SELECT body, direction, created_at FROM whatsapp_messages m
			WHERE m.contact_id = c.id ORDER BY m.created_at DESC LIMIT 1
		) lm ON true
		WHERE ` + where + `
		ORDER BY COALESCE(lm.created_at, c.updated_at) DESC
		LIMIT $` + itoa(len(args))
	rows, err := r.db.QueryxContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Thread
	for rows.Next() {
		var t Thread
		var lastAt sql.NullTime
		if err := rows.Scan(
			&t.Contact.ID, &t.Contact.AccountID, &t.Contact.WAPhone,
			&t.Contact.ProfileName, &t.Contact.Status, &t.Contact.Assignee,
			&t.Contact.Tags, &t.Contact.UnreadIn, &t.Contact.LastReadAt,
			&t.Contact.LastInboundAt, &t.Contact.CreatedAt, &t.Contact.UpdatedAt,
			&t.Contact.Source, &t.Contact.SourceDetail,
			&t.LastMessage, &t.LastDirection, &lastAt,
		); err != nil {
			return nil, err
		}
		t.UnreadIn = t.Contact.UnreadIn
		if lastAt.Valid {
			t.LastAt = &lastAt.Time
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// SetTenantSendError menyimpan alasan gagal kirim terakhir dari nomor tenant.
func (r *Repository) SetTenantSendError(ctx context.Context, accountID uuid.UUID, reason string) error {
	if n := []rune(reason); len(n) > 300 {
		reason = string(n[:300])
	}
	_, err := r.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET last_error=$2, updated_at=now() WHERE waba_account_id=$1`, accountID, reason)
	return err
}
