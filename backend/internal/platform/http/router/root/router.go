package root

import (
	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
)

func Register(r *gin.RouterGroup, cfg routecfg.Config) {
	if cfg.AccountHandler != nil {
		r.POST("/auth/signup", cfg.AccountHandler.Signup)
		r.POST("/auth/login", cfg.AccountHandler.Login)
		r.POST("/auth/link", cfg.AccountHandler.RedeemLoginLink)
		r.POST("/auth/google", cfg.AccountHandler.GoogleAuth)
		r.POST("/auth/apple", cfg.AccountHandler.AppleAuth)
		r.POST("/auth/email/verify/request", cfg.AccountHandler.RequestEmailVerification)
		r.POST("/auth/email/verify", cfg.AccountHandler.VerifyEmail)
		// Reset password akun (owner & staff) - berbasis accounts, via email link.
		r.POST("/auth/password/reset/request", cfg.AccountHandler.RequestPasswordReset)
		r.POST("/auth/password/reset/verify", cfg.AccountHandler.VerifyPasswordReset)
	}
	r.POST("/register", cfg.TenantHandler.Register)
	r.POST("/register/google/identity", cfg.TenantHandler.GoogleIdentity)
	r.POST("/login", cfg.TenantHandler.Login)
	r.POST("/login/google", cfg.TenantHandler.LoginGoogle)
	r.POST("/demo-login", cfg.TenantHandler.DemoLogin)
	r.POST("/admin/password/reset/request", cfg.TenantHandler.RequestOwnerPasswordReset)
	r.POST("/admin/password/reset/verify", cfg.TenantHandler.VerifyOwnerPasswordReset)
	r.POST("/admin/email/verify", cfg.TenantHandler.VerifyOwnerEmail)

	// Refresh token (account staff & customer) - publik: kredensialnya adalah
	// refresh_token di body, bukan bearer (yang mungkin sudah kedaluwarsa).
	if cfg.RefreshHandler != nil {
		r.POST("/auth/refresh", cfg.RefreshHandler.Refresh)
		r.POST("/auth/logout", cfg.RefreshHandler.Logout)
	}
}
