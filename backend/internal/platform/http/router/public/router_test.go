package public

import (
	"net/http"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
)

// Detail booking memuat nomor pelanggan & kode akses (bisa ditukar jadi sesi
// login). Di rute publik, :id booking hanya boleh berupa kode akses (GET) atau
// aksi pembayaran - tak boleh ada rute yang membalas detail dari ID booking.
func TestPublicBookingRoutesDoNotExposeDetailByID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	Register(r.Group("/"), routecfg.Config{})

	allowed := map[string]bool{
		http.MethodGet + " /public/bookings/:id":                 true, // :id = kode akses
		http.MethodPost + " /public/bookings/:id/checkout":       true,
		http.MethodPost + " /public/bookings/:id/manual-payment": true,
	}
	seen := 0
	for _, rt := range r.Routes() {
		if !strings.HasPrefix(rt.Path, "/public/bookings/:id") {
			continue
		}
		seen++
		if !allowed[rt.Method+" "+rt.Path] {
			t.Errorf("rute booking publik baru %s %s: pastikan tak membocorkan detail lewat ID", rt.Method, rt.Path)
		}
	}
	if seen != len(allowed) {
		t.Fatalf("rute booking publik = %d, mau %d", seen, len(allowed))
	}
}
