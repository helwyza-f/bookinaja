package servermon

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
)

type Handler struct{ store *Store }

func NewHandler(db *sqlx.DB) *Handler { return &Handler{store: NewStore(db)} }

// rangeStep memetakan ?range= ke rentang & langkah agregasi grafik.
func rangeStep(r string) (time.Duration, time.Duration) {
	switch r {
	case "7d":
		return 7 * 24 * time.Hour, time.Hour
	case "30d":
		return 30 * 24 * time.Hour, 4 * time.Hour
	default: // 24h
		return 24 * time.Hour, 15 * time.Minute
	}
}

// Overview GET /platform/server-monitor?range=24h|7d|30d
func (h *Handler) Overview(c *gin.Context) {
	ctx := c.Request.Context()
	since, step := rangeStep(c.Query("range"))
	settings, err := h.store.LoadSettings(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat setelan"})
		return
	}
	latest, err := h.store.Latest(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat metrik"})
		return
	}
	series, err := h.store.Series(ctx, since, step)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat riwayat"})
		return
	}
	alerts, err := h.store.Alerts(ctx, 50)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat peringatan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"settings":         settings,
		"latest":           latest,
		"series":           series,
		"alerts":           alerts,
		"interval_minutes": int(interval.Minutes()),
	})
}

// UpdateSettings PUT /platform/server-monitor/settings
func (h *Handler) UpdateSettings(c *gin.Context) {
	var in Settings
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "data tidak valid"})
		return
	}
	saved, err := h.store.SaveSettings(c.Request.Context(), in)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan setelan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Setelan pemantauan disimpan", "settings": saved})
}
