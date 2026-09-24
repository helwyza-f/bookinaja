package whatsapp

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func newTestRouter(h *Handler) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/wh", h.Verify)
	r.POST("/wh", h.Receive)
	return r
}

func TestVerify_ChallengeOnTokenMatch(t *testing.T) {
	h := &Handler{verifyToken: "secret-123"}
	r := newTestRouter(h)
	req := httptest.NewRequest(http.MethodGet,
		"/wh?hub.mode=subscribe&hub.verify_token=secret-123&hub.challenge=echo-me", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200", w.Code)
	}
	if w.Body.String() != "echo-me" {
		t.Fatalf("body = %q, mau challenge mentah 'echo-me'", w.Body.String())
	}
}

func TestVerify_RejectWrongToken(t *testing.T) {
	h := &Handler{verifyToken: "secret-123"}
	r := newTestRouter(h)
	req := httptest.NewRequest(http.MethodGet,
		"/wh?hub.mode=subscribe&hub.verify_token=WRONG&hub.challenge=x", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403 untuk token salah", w.Code)
	}
}

func TestVerify_RejectWhenTokenUnset(t *testing.T) {
	h := &Handler{verifyToken: ""}
	r := newTestRouter(h)
	req := httptest.NewRequest(http.MethodGet,
		"/wh?hub.mode=subscribe&hub.verify_token=&hub.challenge=x", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403 saat verify token tak diset", w.Code)
	}
}

func TestReceive_AckWithoutAppSecret(t *testing.T) {
	h := &Handler{} // appSecret kosong → validasi signature dilewati
	r := newTestRouter(h)
	body := `{"entry":[{"changes":[{"value":{"messages":[{"from":"628","type":"text"}]}}]}]}`
	req := httptest.NewRequest(http.MethodPost, "/wh", strings.NewReader(body))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 ack", w.Code)
	}
}

func TestReceive_SignatureEnforced(t *testing.T) {
	secret := "app-secret"
	h := &Handler{appSecret: secret}
	r := newTestRouter(h)
	body := `{"entry":[]}`

	// Tanpa signature valid → 401.
	req := httptest.NewRequest(http.MethodPost, "/wh", strings.NewReader(body))
	req.Header.Set("X-Hub-Signature-256", "sha256=deadbeef")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, mau 401 untuk signature salah", w.Code)
	}

	// Dengan signature benar → 200.
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	req2 := httptest.NewRequest(http.MethodPost, "/wh", strings.NewReader(body))
	req2.Header.Set("X-Hub-Signature-256", sig)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 untuk signature benar", w2.Code)
	}
}
