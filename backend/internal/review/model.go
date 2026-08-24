package review

import (
	"time"

	"github.com/google/uuid"
)

type Review struct {
	ID           uuid.UUID `db:"id" json:"id"`
	TenantID     uuid.UUID `db:"tenant_id" json:"tenant_id"`
	CustomerID   uuid.UUID `db:"customer_id" json:"customer_id"`
	BookingID    uuid.UUID `db:"booking_id" json:"booking_id"`
	Rating       int       `db:"rating" json:"rating"`
	Comment      string    `db:"comment" json:"comment"`
	CreatedAt    time.Time `db:"created_at" json:"created_at"`
	UpdatedAt    time.Time `db:"updated_at" json:"updated_at"`
	CustomerName string    `db:"customer_name" json:"customer_name"`
}

// Aggregate = ringkasan rating tenant (rata-rata & jumlah).
type Aggregate struct {
	Average float64 `db:"average" json:"average"`
	Count   int     `db:"count" json:"count"`
}

// PendingReview = booking selesai milik customer yang belum diberi ulasan.
type PendingReview struct {
	BookingID    uuid.UUID `db:"booking_id" json:"booking_id"`
	TenantID     uuid.UUID `db:"tenant_id" json:"tenant_id"`
	TenantName   string    `db:"tenant_name" json:"tenant_name"`
	ResourceName string    `db:"resource_name" json:"resource_name"`
	StartTime    time.Time `db:"start_time" json:"start_time"`
}

type CreateReq struct {
	BookingID string `json:"booking_id" binding:"required"`
	Rating    int    `json:"rating" binding:"required"`
	Comment   string `json:"comment"`
}
