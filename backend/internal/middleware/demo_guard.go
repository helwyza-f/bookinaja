package middleware

import (
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
)

// demoWritable: awalan path yg boleh diubah di tenant demo — hanya alur
// transaksi (booking, kasir, kas). Data ini dibersihkan reset harian.
var demoWritable = []string{
	"/api/v1/bookings",
	"/api/v1/sales-orders",
	"/api/v1/pos",
	"/api/v1/admin/cash",
	"/api/v1/admin/manager-pin",
	"/api/v1/notifications",
	"/api/v1/admin/tenant/onboarding",
	"/api/v1/pricing-preview",
}

var (
	demoMu    sync.Mutex
	demoCache = map[string]struct {
		demo bool
		at   time.Time
	}{}
)

func tenantIsDemo(db *sqlx.DB, c *gin.Context, tenantID string) bool {
	demoMu.Lock()
	if e, ok := demoCache[tenantID]; ok && time.Since(e.at) < 5*time.Minute {
		demoMu.Unlock()
		return e.demo
	}
	demoMu.Unlock()
	demo := false
	_ = db.GetContext(c.Request.Context(), &demo, `SELECT COALESCE((SELECT is_demo FROM tenants WHERE id::text = $1), false)`, tenantID)
	demoMu.Lock()
	demoCache[tenantID] = struct {
		demo bool
		at   time.Time
	}{demo, time.Now()}
	demoMu.Unlock()
	return demo
}

// DemoGuard menolak perubahan pengaturan/data master di tenant demo (/demos):
// pengunjung boleh mencoba booking & kasir, tapi tak bisa mengubah nama, foto,
// unit, harga, staf, dsb. GET selalu lolos.
func DemoGuard(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}
		tenantID := c.GetString("tenantID")
		if tenantID == "" || !tenantIsDemo(db, c, tenantID) {
			c.Next()
			return
		}
		path := c.Request.URL.Path
		for _, p := range demoWritable {
			if strings.HasPrefix(path, p) {
				if strings.Contains(path, "/upload") || strings.HasSuffix(path, "/receipt/send") {
					break
				}
				c.Next()
				return
			}
		}
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
			"error": "Mode demo: pengaturan tidak bisa diubah. Coba buat booking atau transaksi kasir — semuanya direset tiap malam.",
		})
	}
}
