package leads

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/security"
	"github.com/lib/pq"
	"golang.org/x/crypto/bcrypt"
)

var errInvalidPICLogin = errors.New("email atau password salah")

// hashPICPassword mengembalikan bcrypt hash untuk password non-kosong; string
// kosong dilewatkan apa adanya (berarti PIC tanpa akses login). Minimal 8 karakter.
func hashPICPassword(password string) (string, error) {
	if strings.TrimSpace(password) == "" {
		return "", nil
	}
	if len([]rune(password)) < 8 {
		return "", errors.New("password minimal 8 karakter")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hash), nil
}

type picAuthRow struct {
	ID             uuid.UUID      `db:"id"`
	Name           string         `db:"name"`
	Email          string         `db:"email"`
	Role           string         `db:"role"`
	Status         string         `db:"status"`
	PermissionKeys pq.StringArray `db:"permission_keys"`
	PasswordHash   string         `db:"password_hash"`
}

// AuthenticatePIC memverifikasi kredensial anggota PIC aktif. Mengembalikan data
// anggota (tanpa hash) bila cocok, lalu mencatat last_login_at.
func (r *Repository) AuthenticatePIC(ctx context.Context, email, password string) (*picAuthRow, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || strings.TrimSpace(password) == "" {
		return nil, errInvalidPICLogin
	}
	var row picAuthRow
	err := r.db.GetContext(ctx, &row, `
		SELECT id, name, email, role, status, permission_keys, password_hash
		FROM crm_pic_members WHERE lower(email)=lower($1)`, email)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errInvalidPICLogin
	}
	if err != nil {
		return nil, err
	}
	if row.PasswordHash == "" {
		return nil, errors.New("akun ini belum diberi akses login. Hubungi admin.")
	}
	if row.Status != "active" {
		return nil, errors.New("akun PIC tidak aktif")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(row.PasswordHash), []byte(password)); err != nil {
		return nil, errInvalidPICLogin
	}
	_, _ = r.db.ExecContext(ctx, `UPDATE crm_pic_members SET last_login_at=now() WHERE id=$1`, row.ID)
	return &row, nil
}

// GetPICByID mengambil identitas anggota PIC (tanpa hash) untuk validasi sesi.
func (r *Repository) GetPICByID(ctx context.Context, id string) (*picAuthRow, error) {
	uid, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return nil, errInvalidPICLogin
	}
	var row picAuthRow
	err = r.db.GetContext(ctx, &row, `
		SELECT id, name, email, role, status, permission_keys, password_hash
		FROM crm_pic_members WHERE id=$1`, uid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errInvalidPICLogin
	}
	return &row, err
}

// MeCRM memvalidasi sesi PIC dan mengembalikan identitas + permission terkini.
func (h *Handler) MeCRM(c *gin.Context) {
	picID := c.GetString("picID")
	member, err := h.repo.GetPICByID(c.Request.Context(), picID)
	if err != nil || member.Status != "active" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"role":            "crm_pic",
		"pic_id":          member.ID.String(),
		"email":           member.Email,
		"name":            member.Name,
		"pic_role":        member.Role,
		"permission_keys": []string(member.PermissionKeys),
	})
}

// Login mengautentikasi anggota PIC dan menerbitkan JWT ber-role crm_pic yang
// hanya membuka modul CRM (lihat middleware.CRMAccess). Permission dibawa di klaim.
func (h *Handler) Login(c *gin.Context) {
	var req struct {
		Email    string `json:"email" binding:"required,email"`
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email dan password wajib diisi"})
		return
	}
	member, err := h.repo.AuthenticatePIC(c.Request.Context(), req.Email, req.Password)
	if err != nil {
		if errors.Is(err, errInvalidPICLogin) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": errInvalidPICLogin.Error()})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	perms := []string(member.PermissionKeys)
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"pic_id":          member.ID.String(),
		"role":            "crm_pic",
		"pic_permissions": perms,
		"exp":             time.Now().Add(time.Hour * 168).Unix(),
	})
	tokenString, err := token.SignedString([]byte(security.JWTSecret()))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal membuat token"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"token": tokenString,
		"user": gin.H{
			"pic_id":          member.ID.String(),
			"email":           member.Email,
			"name":            member.Name,
			"role":            "crm_pic",
			"pic_role":        member.Role,
			"permission_keys": perms,
		},
	})
}
