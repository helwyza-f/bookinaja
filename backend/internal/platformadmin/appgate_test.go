package platformadmin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAppUpdateRequired(t *testing.T) {
	cfg := &AppVersionConfig{Android: AppPlatformVersion{MinVersion: "1.1.1", MinBuild: 67}}
	cases := map[string]bool{
		"android/1.1.1+66":  true,
		"android/1.1.1+67":  false,
		"android/1.1.0+90":  true,
		"android/1.0.10+90": true,
		"android/1.1.10+1":  false,
		"android/1.2.0+1":   false,
		"ios/1.0.0+1":       false, // minimum iOS belum diisi
		"android/1.1.1":     false,
		"android/1.1.1+x":   false,
		"rusak":             false,
		"":                  false,
	}
	for raw, want := range cases {
		if got := appUpdateRequired(raw, cfg); got != want {
			t.Errorf("%q: got %v want %v", raw, got, want)
		}
	}
	buildOnly := &AppVersionConfig{Android: AppPlatformVersion{MinBuild: 67}}
	if !appUpdateRequired("android/1.1.1+66", buildOnly) {
		t.Error("build saja harus cukup")
	}
}

func TestAppUpdateSignal(t *testing.T) {
	gin.SetMode(gin.TestMode)
	var loads atomic.Int32
	fail := atomic.Bool{}
	h := &Handler{}
	h.appGate.load = func(context.Context) (*AppVersionConfig, error) {
		loads.Add(1)
		if fail.Load() {
			return nil, errors.New("db mati")
		}
		return &AppVersionConfig{Android: AppPlatformVersion{MinBuild: 67}}, nil
	}
	r := gin.New()
	r.Use(h.AppUpdateSignal())
	r.POST("/bayar", func(c *gin.Context) { c.Status(http.StatusCreated) })
	do := func(version string) (int, string) {
		req := httptest.NewRequest(http.MethodPost, "/bayar", nil)
		if version != "" {
			req.Header.Set(appVersionHeader, version)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w.Code, w.Header().Get(appUpdateHeader)
	}

	if _, sig := do(""); sig != "" || loads.Load() != 0 {
		t.Fatal("tanpa header versi tak boleh menyentuh config")
	}
	h.appGate.refresh()
	// Versi lama ditandai, tapi transaksinya tetap diproses.
	if code, sig := do("android/1.1.1+66"); code != http.StatusCreated || sig != "required" {
		t.Fatalf("code=%d sig=%q", code, sig)
	}
	for i := 0; i < 100; i++ {
		if _, sig := do("android/1.1.1+67"); sig != "" {
			t.Fatal("versi terbaru tak boleh ditandai")
		}
	}
	if n := loads.Load(); n != 1 {
		t.Fatalf("config dimuat %d kali, harusnya dari memori", n)
	}
	// Basi + DB mati: nilai lama tetap dipakai.
	fail.Store(true)
	h.appGate.checkedAt.Store(time.Now().Add(-2 * appGateTTL).UnixNano())
	if _, sig := do("android/1.1.1+66"); sig != "required" {
		t.Fatal("nilai lama harus tetap berlaku")
	}
}
