package leads

import (
	"context"
	"strings"

	"github.com/google/uuid"
)

// AppendGreetingAnswer menyimpan jawaban lead atas pertanyaan sapaan bot ke
// catatan lead (jenis bisnis, cabang, kebutuhan) supaya terbaca di Leads.
func (r *Repository) AppendGreetingAnswer(ctx context.Context, contactID uuid.UUID, text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if rs := []rune(text); len(rs) > 1000 {
		text = string(rs[:1000])
	}
	_, err := r.db.ExecContext(ctx, `
		UPDATE leads SET
			note = CASE WHEN note='' THEN $2 ELSE note || E'\n\n' || $2 END,
			last_activity_at = now(), updated_at = now()
		WHERE contact_id=$1`, contactID, "Jawaban awal (WA): "+text)
	return err
}
