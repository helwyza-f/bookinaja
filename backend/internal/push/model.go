package push

import "time"

// DeviceToken = satu token FCM per perangkat.
type DeviceToken struct {
	ID         string    `db:"id" json:"id"`
	OwnerType  string    `db:"owner_type" json:"owner_type"` // account | user | customer
	OwnerID    string    `db:"owner_id" json:"owner_id"`
	TenantID   *string   `db:"tenant_id" json:"tenant_id,omitempty"`
	FCMToken   string    `db:"fcm_token" json:"fcm_token"`
	Platform   string    `db:"platform" json:"platform"` // ios | android
	AppVersion string    `db:"app_version" json:"app_version"`
	LastSeenAt time.Time `db:"last_seen_at" json:"last_seen_at"`
	CreatedAt  time.Time `db:"created_at" json:"created_at"`
	UpdatedAt  time.Time `db:"updated_at" json:"updated_at"`
}

// RegisterReq = payload daftar/update token dari klien.
type RegisterReq struct {
	Token      string `json:"token" binding:"required"`
	Platform   string `json:"platform"`
	AppVersion string `json:"app_version"`
}
