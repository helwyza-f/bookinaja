package account

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/auth"
	"github.com/helwiza/backend/internal/platform/http/upload"
)

type Handler struct {
	service *Service
	refresh *auth.RefreshService
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// SetRefreshIssuer menyematkan penerbit refresh token. Opsional - bila nil,
// login tetap jalan tanpa refresh_token (klien lama tak terpengaruh).
func (h *Handler) SetRefreshIssuer(r *auth.RefreshService) { h.refresh = r }

// issueRefresh menerbitkan refresh token account; gagal diabaikan (login utama
// tak boleh batal hanya karena refresh gagal). Mengembalikan "" bila nonaktif.
func (h *Handler) issueRefresh(c *gin.Context, accountID uuid.UUID) string {
	if h.refresh == nil {
		return ""
	}
	tok, err := h.refresh.Issue(c.Request.Context(), auth.RefreshSubject{
		Type: auth.SubjectAccount, SubjectID: accountID, Role: "account",
	}, c.Request.UserAgent(), c.ClientIP())
	if err != nil {
		return ""
	}
	return tok
}

func (h *Handler) Signup(c *gin.Context) {
	var req SignupReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email dan password wajib diisi"})
		return
	}

	res, err := h.service.Signup(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	// Daftar = langsung masuk: sertakan refresh token seperti login/Google.
	if res.Token != "" {
		res.RefreshToken = h.issueRefresh(c, res.Account.ID)
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) Login(c *gin.Context) {
	var req LoginReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email dan password wajib diisi"})
		return
	}

	res, err := h.service.Login(c.Request.Context(), req)
	if err != nil {
		if errors.Is(err, errAccountEmailNotVerified) {
			c.JSON(http.StatusForbidden, gin.H{
				"error": err.Error(),
				"code":  "email_not_verified",
			})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	res.RefreshToken = h.issueRefresh(c, res.Account.ID)
	c.JSON(http.StatusOK, res)
}

func (h *Handler) GoogleAuth(c *gin.Context) {
	var req GoogleAuthReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token Google wajib diisi"})
		return
	}

	res, err := h.service.GoogleAuth(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	res.RefreshToken = h.issueRefresh(c, res.Account.ID)
	c.JSON(http.StatusOK, res)
}

func (h *Handler) AppleAuth(c *gin.Context) {
	var req AppleAuthReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token Apple wajib diisi"})
		return
	}
	res, err := h.service.AppleAuth(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	res.RefreshToken = h.issueRefresh(c, res.Account.ID)
	c.JSON(http.StatusOK, res)
}

func (h *Handler) RequestEmailVerification(c *gin.Context) {
	var req EmailVerificationRequestReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email wajib diisi"})
		return
	}

	res, err := h.service.RequestEmailVerification(c.Request.Context(), req.Email)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) VerifyEmail(c *gin.Context) {
	var req EmailVerificationVerifyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token verifikasi wajib diisi"})
		return
	}

	res, err := h.service.VerifyEmail(c.Request.Context(), req.Token)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) RequestPasswordReset(c *gin.Context) {
	var req PasswordResetRequestReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email wajib diisi"})
		return
	}
	if err := h.service.RequestPasswordReset(c.Request.Context(), req.Email); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Jika email terdaftar, link reset password sudah dikirim"})
}

func (h *Handler) VerifyPasswordReset(c *gin.Context) {
	var req PasswordResetVerifyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token & password baru wajib diisi (min 6 karakter)"})
		return
	}
	if err := h.service.VerifyPasswordReset(c.Request.Context(), req.Token, req.NewPassword); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Password berhasil diperbarui"})
}

func (h *Handler) Me(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}

	res, err := h.service.Me(c.Request.Context(), accountID)
	if err != nil {
		// Token sah tapi akunnya sudah tak ada (mis. dihapus) = sesi tak valid →
		// 401 supaya klien membersihkan sesi (404 bikin /app ↔ /login loop).
		if errors.Is(err, sql.ErrNoRows) || err.Error() == "akun tidak ditemukan" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak ditemukan, silakan login ulang"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat akun"})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ChangePassword(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	var req struct {
		OldPassword string `json:"old_password"`
		NewPassword string `json:"new_password"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data password tidak lengkap"})
		return
	}
	if err := h.service.ChangePassword(c.Request.Context(), accountID, req.OldPassword, req.NewPassword); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Password diperbarui"})
}

// SetupPassword - buat password pertama kali (tanpa password lama). Untuk akun
// yang login via Google & belum pernah menyetel password sendiri.
func (h *Handler) SetupPassword(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	var req PasswordSetupReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "password baru wajib diisi (min 6 karakter)"})
		return
	}
	if err := h.service.SetupPassword(c.Request.Context(), accountID, req.NewPassword); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Password berhasil dibuat. Kini kamu bisa login pakai email & password."})
}

func (h *Handler) ListWorkspaces(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}

	res, err := h.service.Me(c.Request.Context(), accountID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": res.Workspaces})
}

// CheckSlug - GET /app/workspaces/slug-check?slug=... → validasi format &
// ketersediaan alamat (untuk pratinjau live saat membuat workspace).
func (h *Handler) CheckSlug(c *gin.Context) {
	res, err := h.service.CheckSlug(c.Request.Context(), c.Query("slug"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memeriksa alamat"})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) CreateWorkspace(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}

	var req CreateWorkspaceReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nama workspace wajib diisi"})
		return
	}

	res, err := h.service.CreateWorkspace(c.Request.Context(), accountID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) GetOnboarding(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	workspaceID, ok := workspaceIDFromParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "workspace tidak valid"})
		return
	}

	res, err := h.service.GetOnboarding(c.Request.Context(), accountID, workspaceID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "onboarding workspace tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) UpdateOnboardingStep(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	workspaceID, ok := workspaceIDFromParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "workspace tidak valid"})
		return
	}

	var req OnboardingStepUpdateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload onboarding tidak valid"})
		return
	}

	res, err := h.service.UpdateOnboardingStep(c.Request.Context(), accountID, workspaceID, c.Param("step"), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) UploadWorkspaceAsset(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	workspaceID, ok := workspaceIDFromParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "workspace tidak valid"})
		return
	}

	tenantID, err := h.service.GetWorkspaceTenantIDForUpload(c.Request.Context(), accountID, workspaceID)
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "workspace tidak bisa diakses"})
		return
	}

	c.Set("tenantID", tenantID.String())
	upload.HandleSingleUpload(c, "tenants/onboarding")
}

func accountIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw := strings.TrimSpace(c.GetString("accountID"))
	if raw == "" {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, false
	}
	return id, true
}

func workspaceIDFromParam(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(strings.TrimSpace(c.Param("workspaceId")))
	if err != nil || id == uuid.Nil {
		return uuid.Nil, false
	}
	return id, true
}

// POST /app/workspaces/:workspaceId/archive - body {"confirm_name": "..."}.
// Owner mengarsipkan workspace; hilang dari picker, halaman publik offline,
// data tetap tersimpan (dipulihkan dari admin platform).
func (h *Handler) ArchiveWorkspace(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	workspaceID, ok := workspaceIDFromParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "workspace tidak valid"})
		return
	}
	var req struct {
		ConfirmName string `json:"confirm_name"`
	}
	_ = c.ShouldBindJSON(&req)
	err := h.service.ArchiveWorkspace(c.Request.Context(), accountID, workspaceID, req.ConfirmName)
	switch {
	case err == nil:
		c.JSON(http.StatusOK, gin.H{"message": "workspace diarsipkan"})
	case errors.Is(err, ErrArchiveNotOwner):
		c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
	case errors.Is(err, ErrArchivePaid):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
	case errors.Is(err, ErrArchiveName):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	}
}

// UpdatePhone - POST /app/account/phone {phone}.
func (h *Handler) UpdatePhone(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	var req struct {
		Phone string `json:"phone"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nomor WhatsApp wajib diisi"})
		return
	}
	if err := h.service.UpdatePhone(c.Request.Context(), accountID, req.Phone); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Nomor WhatsApp disimpan"})
}

// DeleteAccount - DELETE /app/account body {"confirm":"<email>"}. Untuk akun
// tanpa bisnis (mis. login Google di app tanpa pernah membuat bisnis); akun
// pemilik bisnis memakai DELETE /admin/account.
func (h *Handler) DeleteAccount(c *gin.Context) {
	accountID, ok := accountIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "akun tidak valid"})
		return
	}
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Confirm) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ketik email akunmu untuk konfirmasi"})
		return
	}
	if err := h.service.repo.DeleteAccountWithoutWorkspace(c.Request.Context(), accountID, req.Confirm); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, ErrAccountOwnsWorkspace) {
			status = http.StatusConflict
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Akun dihapus"})
}

// RedeemLoginLink - POST /auth/link {"token"}: tukar link sekali pakai dari
// email pengingat langganan dengan sesi akun.
func (h *Handler) RedeemLoginLink(c *gin.Context) {
	var req struct {
		Token string `json:"token"`
	}
	_ = c.ShouldBindJSON(&req)
	res, err := h.service.RedeemLoginLink(c.Request.Context(), req.Token)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	res.RefreshToken = h.issueRefresh(c, res.Account.ID)
	c.JSON(http.StatusOK, res)
}
