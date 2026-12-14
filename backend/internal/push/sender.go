package push

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

const fcmScope = "https://www.googleapis.com/auth/firebase.messaging"

// Sender mengirim pesan via FCM HTTP v1 memakai service account. Dibuat dari
// env (FCM_SERVICE_ACCOUNT_JSON = isi JSON, atau FCM_SERVICE_ACCOUNT_FILE =
// path). Bila tak dikonfigurasi, NewSenderFromEnv mengembalikan nil → push
// jadi no-op (best-effort, tak mengganggu alur utama).
type Sender struct {
	projectID string
	ts        oauth2.TokenSource
	http      *http.Client
}

func NewSenderFromEnv() *Sender {
	raw := strings.TrimSpace(os.Getenv("FCM_SERVICE_ACCOUNT_JSON"))
	// Base64 dari JSON - paling praktis untuk secret satu-baris (Docker/.env).
	if raw == "" {
		if b64 := strings.TrimSpace(os.Getenv("FCM_SERVICE_ACCOUNT_B64")); b64 != "" {
			if dec, err := base64.StdEncoding.DecodeString(b64); err == nil {
				raw = string(dec)
			} else {
				log.Printf("fcm: FCM_SERVICE_ACCOUNT_B64 gagal di-decode: %v", err)
			}
		}
	}
	if raw == "" {
		if p := strings.TrimSpace(os.Getenv("FCM_SERVICE_ACCOUNT_FILE")); p != "" {
			if b, err := os.ReadFile(p); err == nil {
				raw = string(b)
			}
		}
	}
	if raw == "" {
		return nil
	}
	creds, err := google.CredentialsFromJSON(context.Background(), []byte(raw), fcmScope)
	if err != nil {
		log.Printf("fcm: service account tidak valid: %v", err)
		return nil
	}
	pid := creds.ProjectID
	if pid == "" {
		var m struct {
			ProjectID string `json:"project_id"`
		}
		_ = json.Unmarshal([]byte(raw), &m)
		pid = m.ProjectID
	}
	if pid == "" {
		log.Printf("fcm: project_id tidak ditemukan di service account")
		return nil
	}
	log.Printf("fcm: sender aktif (project=%s)", pid)
	return &Sender{projectID: pid, ts: creds.TokenSource, http: &http.Client{Timeout: 10 * time.Second}}
}

// Send mengirim notifikasi ke sekumpulan token. Mengembalikan token yang
// ditolak permanen (UNREGISTERED/invalid) untuk dibersihkan pemanggil.
func (s *Sender) Send(ctx context.Context, tokens []string, title, body string, data map[string]string) []string {
	if s == nil || len(tokens) == 0 {
		return nil
	}
	tok, err := s.ts.Token()
	if err != nil {
		log.Printf("fcm: gagal ambil access token: %v", err)
		return nil
	}
	url := fmt.Sprintf("https://fcm.googleapis.com/v1/projects/%s/messages:send", s.projectID)
	alert := alertSoundFor(data["type"])
	var invalid []string
	for _, t := range tokens {
		payload := map[string]any{
			"message": map[string]any{
				"token":        t,
				"notification": map[string]any{"title": title, "body": body},
				"data":         data,
				"android":      androidConfig(alert),
				"apns":         apnsConfig(alert),
				// Token web (dashboard browser): ikon + urgensi tinggi. Klik
				// ditangani service worker frontend dari field data.
				"webpush": map[string]any{
					"headers":      map[string]any{"Urgency": "high"},
					"notification": map[string]any{"icon": "/android-chrome-192x192.png", "badge": "/favicon-32x32.png"},
				},
			},
		}
		b, _ := json.Marshal(payload)
		req, _ := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(b))
		req.Header.Set("Authorization", "Bearer "+tok.AccessToken)
		req.Header.Set("Content-Type", "application/json")
		resp, err := s.http.Do(req)
		if err != nil {
			log.Printf("fcm: kirim gagal: %v", err)
			continue
		}
		if resp.StatusCode == http.StatusOK {
			resp.Body.Close()
			continue
		}
		rb, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		low := strings.ToLower(string(rb))
		if resp.StatusCode == http.StatusNotFound ||
			strings.Contains(low, "unregistered") ||
			strings.Contains(low, "registration-token-not-registered") ||
			strings.Contains(low, "invalid-registration-token") {
			invalid = append(invalid, t)
		} else {
			log.Printf("fcm: status=%d body=%.200s", resp.StatusCode, string(rb))
		}
	}
	return invalid
}

// alertSound = suara khas notifikasi staf (file ada di app mobile:
// android res/raw/<name>, iOS Library/Sounds/<name>.caf). Kosong = bawaan HP.
type alertSound struct {
	name      string // nama file tanpa ekstensi
	channelID string // channel Android (suara channel tetap sejak dibuat)
}

var (
	soundOrderIncoming = alertSound{"order_incoming", "bk_alert_order_v1"}
	soundPaymentIn     = alertSound{"payment_received", "bk_alert_payment_v1"}
	soundPaymentReview = alertSound{"payment_review", "bk_alert_review_v1"}
)

// alertSoundFor memetakan tipe event push → suara. Pesanan/booking baru paling
// keras; pembayaran masuk & bukti transfer punya suara sendiri.
func alertSoundFor(typ string) *alertSound {
	t := strings.ToLower(strings.TrimSpace(typ))
	switch {
	case t == "":
		return nil
	case t == "order.created" || t == "booking.created":
		return &soundOrderIncoming
	case strings.Contains(t, "awaiting_verification"):
		return &soundPaymentReview
	case strings.Contains(t, ".paid") || strings.Contains(t, "settlement") ||
		strings.HasSuffix(t, ".received") || strings.HasSuffix(t, ".succeeded"):
		return &soundPaymentIn
	}
	return nil
}

func androidConfig(a *alertSound) map[string]any {
	n := map[string]any{"sound": "default"}
	if a != nil {
		n = map[string]any{"sound": a.name, "channel_id": a.channelID, "notification_priority": "PRIORITY_MAX"}
	}
	return map[string]any{"priority": "high", "notification": n}
}

func apnsConfig(a *alertSound) map[string]any {
	aps := map[string]any{"sound": "default"}
	if a != nil {
		aps = map[string]any{"sound": a.name + ".caf"}
	}
	return map[string]any{
		"headers": map[string]any{"apns-priority": "10"},
		"payload": map[string]any{"aps": aps},
	}
}
