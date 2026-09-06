package auth

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

// RefreshHandler mengekspos /auth/refresh & /auth/logout. Keduanya publik: yang
// menjadi kredensial adalah refresh token di body, bukan bearer access token
// (yang mungkin sudah kedaluwarsa — justru itu alasan klien memanggil refresh).
type RefreshHandler struct {
	svc *RefreshService
}

func NewRefreshHandler(svc *RefreshService) *RefreshHandler {
	return &RefreshHandler{svc: svc}
}

type refreshReq struct {
	RefreshToken string `json:"refresh_token"`
}

// Refresh menukar refresh token dengan access token baru + refresh token baru
// (rotasi). Semua kegagalan → 401 dengan code stabil supaya klien tahu harus
// membersihkan sesi dan mengarahkan ke login.
func (h *RefreshHandler) Refresh(c *gin.Context) {
	var req refreshReq
	if err := c.ShouldBindJSON(&req); err != nil || req.RefreshToken == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "refresh_token wajib diisi", "code": "refresh_missing"})
		return
	}

	access, newRefresh, _, err := h.svc.Rotate(c.Request.Context(), req.RefreshToken, c.Request.UserAgent(), c.ClientIP())
	if err != nil {
		code := "refresh_invalid"
		switch {
		case errors.Is(err, ErrRefreshReused):
			code = "refresh_reused"
		case errors.Is(err, ErrRefreshExpired):
			code = "refresh_expired"
		case errors.Is(err, ErrRefreshInvalid), errors.Is(err, ErrSubjectUnsupported):
			code = "refresh_invalid"
		default:
			// Kegagalan tak terduga (DB/minter) → 500, klien boleh coba lagi.
			c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memperbarui sesi", "code": "refresh_error"})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi berakhir, silakan masuk lagi", "code": code})
		return
	}

	c.JSON(http.StatusOK, gin.H{"token": access, "refresh_token": newRefresh})
}

// Logout mencabut refresh token perangkat ini. Selalu 200 (idempoten) agar klien
// bisa membersihkan sesi tanpa bergantung pada hasil server.
func (h *RefreshHandler) Logout(c *gin.Context) {
	var req refreshReq
	_ = c.ShouldBindJSON(&req)
	_ = h.svc.Revoke(c.Request.Context(), req.RefreshToken, "logout")
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}
