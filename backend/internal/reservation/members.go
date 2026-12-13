package reservation

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// MemberView - satu anggota (member) tenant + info customer untuk ditampilkan di
// daftar. Member bersifat per-tenant & penandaan manual oleh admin (Fase 1).
type MemberView struct {
	CustomerID uuid.UUID `db:"customer_id" json:"customer_id"`
	Name       string    `db:"name" json:"name"`
	Phone      string    `db:"phone" json:"phone"`
	Note       string    `db:"note" json:"note"`
	CreatedAt  time.Time `db:"created_at" json:"created_at"`
}

type SetMemberReq struct {
	CustomerID string `json:"customer_id" binding:"required"`
	Note       string `json:"note"`
}

var ErrMemberCustomerNotFound = errors.New("customer tidak ditemukan pada tenant ini")

// ErrCustomerNameRequired: nomor belum punya nama tersimpan dan form tidak
// mengirim nama. Dipetakan ke 400 oleh handler.
var ErrCustomerNameRequired = errors.New("Isi nama untuk membuat akun dengan nomor ini")

// ── Repository ──────────────────────────────────────────────────────────────

// ListMembers - anggota aktif tenant, terbaru dulu, dengan nama & nomor HP.
func (r *Repository) ListMembers(ctx context.Context, tenantID uuid.UUID) ([]MemberView, error) {
	out := make([]MemberView, 0, 32)
	err := r.db.SelectContext(ctx, &out, `
		SELECT m.customer_id, c.name, c.phone, m.note, m.created_at
		FROM tenant_members m
		JOIN customers c ON c.id = m.customer_id
		WHERE m.tenant_id = $1 AND m.is_active = TRUE
		ORDER BY m.created_at DESC`, tenantID)
	return out, err
}

// customerInTenant - pastikan customer memang terkait tenant ini.
// Customer bersifat GLOBAL (customers.tenant_id sering NULL), jadi keterkaitan
// ditentukan lewat transaksi (booking/sales_order) di tenant - sama seperti
// daftar pelanggan tenant (internal/customer). Cek customers.tenant_id tetap
// dipertahankan untuk data lama yg sudah ter-set.
func (r *Repository) customerInTenant(ctx context.Context, tenantID, customerID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		SELECT
			EXISTS(SELECT 1 FROM customers WHERE id = $1 AND tenant_id = $2)
			OR EXISTS(SELECT 1 FROM bookings WHERE customer_id = $1 AND tenant_id = $2)
			OR EXISTS(SELECT 1 FROM sales_orders WHERE customer_id = $1 AND tenant_id = $2)`,
		customerID, tenantID)
	return ok, err
}

// UpsertMember - tandai customer sebagai member (atau aktifkan kembali).
func (r *Repository) UpsertMember(ctx context.Context, tenantID, customerID uuid.UUID, note string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_members (tenant_id, customer_id, is_active, note)
		VALUES ($1, $2, TRUE, $3)
		ON CONFLICT (tenant_id, customer_id)
		DO UPDATE SET is_active = TRUE, note = EXCLUDED.note, updated_at = now()`,
		tenantID, customerID, note)
	return err
}

// DeactivateMember - lepas status member (soft: is_active=false, catatan tetap).
func (r *Repository) DeactivateMember(ctx context.Context, tenantID, customerID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE tenant_members SET is_active = FALSE, updated_at = now()
		 WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	return err
}

// ── Service ─────────────────────────────────────────────────────────────────

func (s *Service) ListMembers(ctx context.Context, tenantID string) ([]MemberView, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListMembers(ctx, tID)
}

func (s *Service) SetMember(ctx context.Context, tenantID string, req SetMemberReq) error {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	cID, err := uuid.Parse(strings.TrimSpace(req.CustomerID))
	if err != nil {
		return fmt.Errorf("%w: customer_id tidak valid", ErrMemberCustomerNotFound)
	}
	ok, err := s.repo.customerInTenant(ctx, tID, cID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrMemberCustomerNotFound
	}
	return s.repo.UpsertMember(ctx, tID, cID, strings.TrimSpace(req.Note))
}

func (s *Service) UnsetMember(ctx context.Context, tenantID, customerID string) error {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	cID, err := uuid.Parse(strings.TrimSpace(customerID))
	if err != nil {
		return fmt.Errorf("%w: customer_id tidak valid", ErrMemberCustomerNotFound)
	}
	return s.repo.DeactivateMember(ctx, tID, cID)
}

// MemberStatus - true bila customer anggota aktif tenant.
func (s *Service) MemberStatus(ctx context.Context, tenantID, customerID string) (bool, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return false, err
	}
	cID, err := uuid.Parse(strings.TrimSpace(customerID))
	if err != nil {
		return false, nil
	}
	return s.repo.IsMember(ctx, tID, cID), nil
}

// ── Handler ─────────────────────────────────────────────────────────────────

func (h *Handler) ListMembers(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	members, err := h.service.ListMembers(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMUAT DAFTAR MEMBER"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": members})
}

func (h *Handler) SetMember(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	var req SetMemberReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAYLOAD MEMBER TIDAK VALID"})
		return
	}
	if err := h.service.SetMember(c.Request.Context(), tenantID, req); err != nil {
		if errors.Is(err, ErrMemberCustomerNotFound) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENANDAI MEMBER"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "is_member": true})
}

func (h *Handler) UnsetMember(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	customerID := c.Param("customerId")
	if err := h.service.UnsetMember(c.Request.Context(), tenantID, customerID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MELEPAS MEMBER"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "is_member": false})
}

func (h *Handler) GetMemberStatus(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	customerID := c.Param("customerId")
	tID, err1 := uuid.Parse(tenantID)
	cID, err2 := uuid.Parse(strings.TrimSpace(customerID))
	if err1 != nil || err2 != nil {
		c.JSON(http.StatusOK, gin.H{"is_member": false})
		return
	}
	info, err := h.service.repo.MemberInfo(c.Request.Context(), tID, cID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMUAT STATUS MEMBER"})
		return
	}
	c.JSON(http.StatusOK, info)
}
