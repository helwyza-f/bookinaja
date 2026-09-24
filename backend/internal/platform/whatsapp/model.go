package whatsapp

import (
	"time"

	"github.com/google/uuid"
)

// Account = satu WABA (WhatsApp Business Account). OwnerType 'platform' (Bookinaja
// sendiri, Fase 1) atau 'tenant' (Model B). Kredensial terenkripsi tak pernah
// diserialisasi ke JSON — hanya flag *Set yang bocor ke klien.
type Account struct {
	ID             uuid.UUID  `db:"id" json:"id"`
	OwnerType      string     `db:"owner_type" json:"owner_type"`
	OwnerID        *uuid.UUID `db:"owner_id" json:"owner_id,omitempty"`
	WABAID         string     `db:"waba_id" json:"waba_id"`
	PhoneNumberID  string     `db:"phone_number_id" json:"phone_number_id"`
	DisplayPhone   string     `db:"display_phone" json:"display_phone"`
	DisplayName    string     `db:"display_name" json:"display_name"`
	AccessTokenEnc []byte     `db:"access_token_enc" json:"-"`
	AppSecretEnc   []byte     `db:"app_secret_enc" json:"-"`
	VerifyToken    string     `db:"verify_token" json:"-"`
	Status         string     `db:"status" json:"status"`
	QualityRating  string     `db:"quality_rating" json:"quality_rating"`
	BillingMode    string     `db:"billing_mode" json:"billing_mode"`
	MarkupBps      int        `db:"markup_bps" json:"markup_bps"`
	CreatedAt      time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt      time.Time  `db:"updated_at" json:"updated_at"`

	// Turunan untuk klien (tidak di DB).
	HasAccessToken bool `db:"-" json:"has_access_token"`
}

// Contact = nomor WA yang pernah berinteraksi dengan sebuah Account.
type Contact struct {
	ID            uuid.UUID  `db:"id" json:"id"`
	AccountID     uuid.UUID  `db:"account_id" json:"account_id"`
	WAPhone       string     `db:"wa_phone" json:"wa_phone"`
	ProfileName   string     `db:"profile_name" json:"profile_name"`
	LastInboundAt *time.Time `db:"last_inbound_at" json:"last_inbound_at,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt     time.Time  `db:"updated_at" json:"updated_at"`
}

// Message = satu pesan masuk/keluar.
type Message struct {
	ID           uuid.UUID `db:"id" json:"id"`
	AccountID    uuid.UUID `db:"account_id" json:"account_id"`
	ContactID    uuid.UUID `db:"contact_id" json:"contact_id"`
	Direction    string    `db:"direction" json:"direction"`
	WAMessageID  string    `db:"wa_message_id" json:"wa_message_id"`
	MsgType      string    `db:"msg_type" json:"msg_type"`
	Body         string    `db:"body" json:"body"`
	TemplateName string    `db:"template_name" json:"template_name"`
	Category     string    `db:"category" json:"category"`
	Status       string    `db:"status" json:"status"`
	Error        string    `db:"error" json:"error"`
	Billable     bool      `db:"billable" json:"billable"`
	CostMicros   int64     `db:"cost_micros" json:"cost_micros"`
	CreatedAt    time.Time `db:"created_at" json:"created_at"`
}

// Thread = ringkasan percakapan untuk daftar inbox (kontak + pesan terakhir).
type Thread struct {
	Contact       Contact    `json:"contact"`
	LastMessage   string     `json:"last_message"`
	LastDirection string     `json:"last_direction"`
	LastAt        *time.Time `json:"last_at,omitempty"`
	UnreadIn      int        `json:"unread_in"`
}

// WindowOpen melaporkan apakah kontak masih dalam 24 jam customer service window
// (boleh kirim pesan bebas; di luar itu wajib template).
func (c Contact) WindowOpen(now time.Time) bool {
	if c.LastInboundAt == nil {
		return false
	}
	return now.Sub(*c.LastInboundAt) < 24*time.Hour
}
