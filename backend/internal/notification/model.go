package notification

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
)

// JSONB kolom data notifikasi (mis. {"booking_id": "..."}).
type JSONB map[string]any

func (j JSONB) Value() (driver.Value, error) {
	if len(j) == 0 {
		return []byte("{}"), nil
	}
	return json.Marshal(map[string]any(j))
}

func (j *JSONB) Scan(src any) error {
	if src == nil {
		*j = JSONB{}
		return nil
	}
	switch v := src.(type) {
	case []byte:
		if len(v) == 0 {
			*j = JSONB{}
			return nil
		}
		return json.Unmarshal(v, j)
	case string:
		if v == "" {
			*j = JSONB{}
			return nil
		}
		return json.Unmarshal([]byte(v), j)
	default:
		return errors.New("unsupported JSONB source")
	}
}

type Notification struct {
	ID            uuid.UUID  `db:"id" json:"id"`
	RecipientType string     `db:"recipient_type" json:"recipient_type"`
	RecipientID   uuid.UUID  `db:"recipient_id" json:"recipient_id"`
	TenantID      *uuid.UUID `db:"tenant_id" json:"tenant_id,omitempty"`
	Type          string     `db:"type" json:"type"`
	Title         string     `db:"title" json:"title"`
	Body          string     `db:"body" json:"body"`
	Data          JSONB      `db:"data" json:"data"`
	ReadAt        *time.Time `db:"read_at" json:"read_at,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
}
