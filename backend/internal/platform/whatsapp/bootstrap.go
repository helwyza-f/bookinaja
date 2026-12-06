package whatsapp

import (
	"context"
	"log"
	"os"
	"strings"
)

// SeedFromEnv membuat/menyegarkan akun WABA milik platform dari environment bila
// WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID tersedia. Idempoten (upsert by
// phone_number_id). Memudahkan Fase 1: kredensial cukup ditaruh di env, tak wajib
// lewat UI admin. Aman dipanggil tiap boot.
func (s *Service) SeedFromEnv(ctx context.Context) {
	token := strings.TrimSpace(os.Getenv("WHATSAPP_ACCESS_TOKEN"))
	pnid := strings.TrimSpace(os.Getenv("WHATSAPP_PHONE_NUMBER_ID"))
	if token == "" || pnid == "" {
		return // tak dikonfigurasi lewat env - biarkan lewat UI admin.
	}
	if !MasterKeyReady() {
		log.Printf("[whatsapp] seed env dilewati: master key (PAYMENT_SECRET_KEY/WHATSAPP_SECRET_KEY) belum siap")
		return
	}

	tokenEnc, err := encrypt(token)
	if err != nil {
		log.Printf("[whatsapp] seed env gagal enkripsi token: %v", err)
		return
	}
	var secretEnc []byte
	if sec := strings.TrimSpace(os.Getenv("WHATSAPP_APP_SECRET")); sec != "" {
		if secretEnc, err = encrypt(sec); err != nil {
			log.Printf("[whatsapp] seed env gagal enkripsi app secret: %v", err)
			return
		}
	}

	acc := &Account{
		OwnerType:      "platform",
		WABAID:         strings.TrimSpace(os.Getenv("WHATSAPP_WABA_ID")),
		PhoneNumberID:  pnid,
		DisplayPhone:   strings.TrimSpace(os.Getenv("WHATSAPP_DISPLAY_PHONE")),
		DisplayName:    strings.TrimSpace(os.Getenv("WHATSAPP_DISPLAY_NAME")),
		AccessTokenEnc: tokenEnc,
		AppSecretEnc:   secretEnc,
		VerifyToken:    strings.TrimSpace(os.Getenv("WHATSAPP_VERIFY_TOKEN")),
		Status:         "active",
		BillingMode:    "self",
	}
	if _, err := s.repo.UpsertAccount(ctx, acc); err != nil {
		log.Printf("[whatsapp] seed env gagal simpan akun: %v", err)
		return
	}
	log.Printf("[whatsapp] akun platform ter-seed dari env (phone_number_id=%s)", pnid)
}
