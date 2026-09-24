package whatsapp

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// ErrNotFound dikembalikan bila baris tak ada.
var ErrNotFound = errors.New("whatsapp: tidak ditemukan")

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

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
			waba_id = EXCLUDED.waba_id,
			display_phone = EXCLUDED.display_phone,
			display_name = EXCLUDED.display_name,
			access_token_enc = COALESCE(EXCLUDED.access_token_enc, whatsapp_accounts.access_token_enc),
			app_secret_enc = COALESCE(EXCLUDED.app_secret_enc, whatsapp_accounts.app_secret_enc),
			verify_token = EXCLUDED.verify_token,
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

// UpsertContact menyimpan kontak & (opsional) menyetel last_inbound_at.
func (r *Repository) UpsertContact(ctx context.Context, accountID uuid.UUID, phone, name string, inboundAt *time.Time) (*Contact, error) {
	var c Contact
	err := r.db.GetContext(ctx, &c, `
		INSERT INTO whatsapp_contacts (account_id, wa_phone, profile_name, last_inbound_at, updated_at)
		VALUES ($1,$2,$3,$4, now())
		ON CONFLICT (account_id, wa_phone) DO UPDATE SET
			profile_name = CASE WHEN EXCLUDED.profile_name <> '' THEN EXCLUDED.profile_name ELSE whatsapp_contacts.profile_name END,
			last_inbound_at = COALESCE(EXCLUDED.last_inbound_at, whatsapp_contacts.last_inbound_at),
			updated_at = now()
		RETURNING *
	`, accountID, phone, name, inboundAt)
	return &c, err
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
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO whatsapp_messages (
			account_id, contact_id, direction, wa_message_id, msg_type, body,
			template_name, category, status, error, billable, cost_micros)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		ON CONFLICT DO NOTHING
	`, m.AccountID, m.ContactID, m.Direction, m.WAMessageID, m.MsgType, m.Body,
		m.TemplateName, m.Category, m.Status, m.Error, m.Billable, m.CostMicros)
	return err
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
	var out []Message
	err := r.db.SelectContext(ctx, &out, `
		SELECT * FROM whatsapp_messages WHERE contact_id = $1
		ORDER BY created_at ASC LIMIT $2
	`, contactID, limit)
	return out, err
}

// ListThreads mengembalikan ringkasan percakapan per kontak untuk 1 akun.
func (r *Repository) ListThreads(ctx context.Context, accountID uuid.UUID, limit int) ([]Thread, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT c.id, c.account_id, c.wa_phone, c.profile_name, c.last_inbound_at,
		       c.created_at, c.updated_at,
		       COALESCE(lm.body, '') AS last_message,
		       COALESCE(lm.direction, '') AS last_direction,
		       lm.created_at AS last_at
		FROM whatsapp_contacts c
		LEFT JOIN LATERAL (
			SELECT body, direction, created_at FROM whatsapp_messages m
			WHERE m.contact_id = c.id ORDER BY m.created_at DESC LIMIT 1
		) lm ON true
		WHERE c.account_id = $1
		ORDER BY COALESCE(lm.created_at, c.updated_at) DESC
		LIMIT $2
	`, accountID, limit)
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
			&t.Contact.ProfileName, &t.Contact.LastInboundAt,
			&t.Contact.CreatedAt, &t.Contact.UpdatedAt,
			&t.LastMessage, &t.LastDirection, &lastAt,
		); err != nil {
			return nil, err
		}
		if lastAt.Valid {
			t.LastAt = &lastAt.Time
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
