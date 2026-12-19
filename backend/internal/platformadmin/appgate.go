package platformadmin

import (
	"context"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
)

// Penanda "wajib update" yang dititipkan di balasan request aplikasi mobile.
//
// Aplikasi mengirim X-App-Version ("android/1.1.1+67") di setiap request. Bila
// versinya di bawah minimum, balasan diberi X-App-Update: required. Request TETAP
// diproses - menolaknya bisa menggagalkan pembayaran yang sedang berjalan.
const (
	appVersionHeader = "X-App-Version"
	appUpdateHeader  = "X-App-Update"
	appGateTTL       = time.Minute
)

type appGate struct {
	load       func(context.Context) (*AppVersionConfig, error)
	cfg        atomic.Pointer[AppVersionConfig]
	checkedAt  atomic.Int64 // unix nano percobaan muat terakhir
	refreshing atomic.Bool
}

// current mengembalikan config dari memori dan menyegarkannya di latar bila basi:
// request tak pernah menunggu database. nil sampai muatan pertama selesai.
func (g *appGate) current() *AppVersionConfig {
	if time.Since(time.Unix(0, g.checkedAt.Load())) >= appGateTTL && g.refreshing.CompareAndSwap(false, true) {
		go g.refresh()
	}
	return g.cfg.Load()
}

func (g *appGate) refresh() {
	defer g.refreshing.Store(false)
	// Gagal pun menunggu TTL berikutnya: jangan membanjiri DB yang bermasalah.
	defer g.checkedAt.Store(time.Now().UnixNano())
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if cfg, err := g.load(ctx); err == nil && cfg != nil {
		g.cfg.Store(cfg)
	}
}

// AppUpdateSignal memasang penanda update di balasan. Tanpa header versi (web,
// aplikasi lama) langsung dilewati.
func (h *Handler) AppUpdateSignal() gin.HandlerFunc {
	return func(c *gin.Context) {
		if raw := c.GetHeader(appVersionHeader); raw != "" {
			if cfg := h.appGate.current(); cfg != nil && appUpdateRequired(raw, cfg) {
				c.Header(appUpdateHeader, "required")
			}
		}
		c.Next()
	}
}

// appUpdateRequired selaras AppUpdateService di mobile: versi dibandingkan dulu,
// build jadi penentu bila versi sama. Header rusak = tidak ditandai.
func appUpdateRequired(raw string, cfg *AppVersionConfig) bool {
	platform, rest, ok := strings.Cut(strings.TrimSpace(raw), "/")
	if !ok {
		return false
	}
	var min AppPlatformVersion
	switch platform {
	case "android":
		min = cfg.Android
	case "ios":
		min = cfg.IOS
	default:
		return false
	}
	version, buildStr, _ := strings.Cut(rest, "+")
	minVersion := strings.TrimSpace(min.MinVersion)
	if minVersion != "" && version != "" {
		if d := compareAppVersion(version, minVersion); d != 0 {
			return d < 0
		}
	}
	build, err := strconv.Atoi(buildStr)
	return err == nil && build > 0 && min.MinBuild > 0 && build < min.MinBuild
}

func compareAppVersion(a, b string) int {
	pa, pb := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(pa) || i < len(pb); i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(strings.TrimSpace(pa[i]))
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(strings.TrimSpace(pb[i]))
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}
