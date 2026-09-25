package whatsapp

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

// defaultOTPDailyCap = batas OTP WABA per hari (kalau env tak diset). Menahan biaya
// kategori authentication yang selalu berbayar; di atas cap → fallback Fonnte.
const defaultOTPDailyCap = 25

// OTPDailyCap membaca cap harian dari env WHATSAPP_OTP_DAILY_CAP (fallback default).
// 0 = matikan cap (WABA tanpa batas). Negatif dianggap default.
func OTPDailyCap() int {
	if v := strings.TrimSpace(os.Getenv("WHATSAPP_OTP_DAILY_CAP")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			return n
		}
	}
	return defaultOTPDailyCap
}

func otpTemplateName() string {
	return orDefault(strings.TrimSpace(os.Getenv("WHATSAPP_OTP_TEMPLATE")), "otp_login")
}

func otpTemplateLang() string {
	return orDefault(strings.TrimSpace(os.Getenv("WHATSAPP_OTP_LANG")), "id")
}

// withOTPButton menentukan apakah template auth memakai tombol copy-code (default ya).
// Template kategori AUTHENTICATION yang dibuat lewat UI Meta biasanya menyertakan
// tombol copy-code sehingga parameter tombol wajib dikirim. Set WHATSAPP_OTP_BUTTON=false
// bila template OTP-mu dibuat tanpa tombol.
func withOTPButton() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("WHATSAPP_OTP_BUTTON")))
	return v != "false" && v != "0" && v != "no"
}

// normalizeMSISDN → format 62xxxx tanpa "+", spasi, atau strip.
func normalizeMSISDN(phone string) string {
	p := strings.ReplaceAll(phone, " ", "")
	p = strings.ReplaceAll(p, "-", "")
	p = strings.TrimPrefix(p, "+")
	if strings.HasPrefix(p, "0") {
		p = "62" + p[1:]
	}
	return p
}

// SendOTP mengirim OTP lewat template authentication WABA (akun platform) dan mencatat
// pengirimannya ke whatsapp_otp_log (untuk cap harian). Mengembalikan wa_message_id.
// Ini jalur utama OTP; pemanggil (customer) menyediakan fallback Fonnte bila error.
func (s *Service) SendOTP(ctx context.Context, phone, code string) (string, error) {
	acc, err := s.platformAccount(ctx)
	if err != nil {
		return "", err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return "", errors.New("whatsapp: akun belum punya access token")
	}
	to := normalizeMSISDN(phone)

	// Template AUTHENTICATION: body param = kode; tombol copy-code (index 0) juga
	// menerima kode sebagai parameter.
	comps := []TemplateComponent{
		{"type": "body", "parameters": []map[string]any{{"type": "text", "text": code}}},
	}
	if withOTPButton() {
		comps = append(comps, TemplateComponent{
			"type":       "button",
			"sub_type":   "url",
			"index":      "0",
			"parameters": []map[string]any{{"type": "text", "text": code}},
		})
	}

	res, sendErr := sendTemplate(ctx, acc.PhoneNumberID, token, to, otpTemplateName(), otpTemplateLang(), comps)

	waID := ""
	status := "sent"
	if sendErr != nil {
		status = "failed"
	} else if res != nil {
		waID = res.WAMessageID
	}
	// Best-effort: kegagalan log tidak menggagalkan pengiriman.
	_ = s.repo.LogOTP(ctx, acc.ID, to, waID, status)
	return waID, sendErr
}

// OTPSentTodayCount mengembalikan jumlah OTP WABA yang sukses terkirim hari ini
// (zona Asia/Jakarta) untuk pengecekan cap.
func (s *Service) OTPSentTodayCount(ctx context.Context) (int, error) {
	return s.repo.CountOTPToday(ctx)
}

// platformAccount mengambil akun WABA milik platform (Fase 1: akun pertama).
func (s *Service) platformAccount(ctx context.Context) (*Account, error) {
	accs, err := s.repo.ListAccounts(ctx)
	if err != nil {
		return nil, err
	}
	for i := range accs {
		if accs[i].OwnerType == "platform" {
			return &accs[i], nil
		}
	}
	if len(accs) > 0 {
		return &accs[0], nil
	}
	return nil, ErrNotFound
}

// LogOTP mencatat satu pengiriman OTP WABA (untuk cap harian & audit).
func (r *Repository) LogOTP(ctx context.Context, accountID uuid.UUID, phone, waMsgID, status string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO whatsapp_otp_log (account_id, phone, wa_message_id, status)
		VALUES ($1,$2,$3,$4)`, accountID, phone, waMsgID, status)
	return err
}

// CountOTPToday menghitung OTP WABA sukses hari ini (Asia/Jakarta).
func (r *Repository) CountOTPToday(ctx context.Context) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `
		SELECT count(*) FROM whatsapp_otp_log
		WHERE status = 'sent'
		  AND (created_at AT TIME ZONE 'Asia/Jakarta')::date
		    = (now() AT TIME ZONE 'Asia/Jakarta')::date`)
	return n, err
}
