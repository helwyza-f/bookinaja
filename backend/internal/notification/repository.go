package notification

import (
	"context"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

func (r *Repository) Insert(ctx context.Context, n Notification) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.db.QueryRowxContext(ctx, `
		INSERT INTO notifications (recipient_type, recipient_id, tenant_id, type, title, body, data)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id
	`, n.RecipientType, n.RecipientID, n.TenantID, n.Type, n.Title, n.Body, n.Data).Scan(&id)
	return id, err
}

func (r *Repository) List(ctx context.Context, recipientType string, recipientID uuid.UUID, limit int) ([]Notification, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var out []Notification
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, recipient_type, recipient_id, tenant_id, type, title, body, data, read_at, created_at
		FROM notifications
		WHERE recipient_type = $1 AND recipient_id = $2
		ORDER BY created_at DESC
		LIMIT $3
	`, recipientType, recipientID, limit)
	return out, err
}

func (r *Repository) CountUnread(ctx context.Context, recipientType string, recipientID uuid.UUID) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `
		SELECT COUNT(*) FROM notifications
		WHERE recipient_type = $1 AND recipient_id = $2 AND read_at IS NULL
	`, recipientType, recipientID)
	return n, err
}

func (r *Repository) MarkRead(ctx context.Context, recipientType string, recipientID, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE notifications SET read_at = NOW()
		WHERE id = $1 AND recipient_type = $2 AND recipient_id = $3 AND read_at IS NULL
	`, id, recipientType, recipientID)
	return err
}

func (r *Repository) MarkAllRead(ctx context.Context, recipientType string, recipientID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE notifications SET read_at = NOW()
		WHERE recipient_type = $1 AND recipient_id = $2 AND read_at IS NULL
	`, recipientType, recipientID)
	return err
}

// ActorEmail mengembalikan email pelaku dari accountID ATAU userID (account &
// user staff tersambung lewat email, bukan FK) - sama dengan resolusi exclude
// push di TokensForTenant, supaya toast web mengecualikan orang yang sama.
func (r *Repository) ActorEmail(ctx context.Context, id string) string {
	var email string
	_ = r.db.GetContext(ctx, &email, `
		SELECT LOWER(email) FROM accounts WHERE id::text = $1
		UNION ALL
		SELECT LOWER(email) FROM users WHERE id::text = $1
		LIMIT 1`, id)
	return email
}
