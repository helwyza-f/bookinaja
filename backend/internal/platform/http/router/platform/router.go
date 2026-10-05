package router

import (
	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
)

func RegisterPlatformRoutes(r *gin.Engine, cfg routecfg.Config) {
	platform := r.Group("/api/v1/platform")
	{
		platform.POST("/login", cfg.PlatformHandler.Login)
		// Login anggota PIC CRM (akun non-owner, akses modul CRM saja).
		if cfg.LeadsHandler != nil {
			platform.POST("/crm/login", cfg.LeadsHandler.Login)
		}
	}
}
