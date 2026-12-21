package wasender

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"math/big"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/helwiza/backend/internal/platform/whatsapp"
)

// Template notifikasi generik yg dibuat di WABA tiap tenant. Pesan wamsg
// (multi-baris) dipadatkan jadi satu parameter - Meta melarang baris baru di
// parameter.
const (
	TemplateName = "bookinaja_info_booking"
	templateLang = "id"
)

func templatePayload() map[string]any {
	return map[string]any{
		"name":     TemplateName,
		"language": templateLang,
		"category": "UTILITY",
		"components": []map[string]any{{
			"type": "BODY",
			"text": "Halo, ada info terbaru untuk booking kamu di {{1}}:\n\n{{2}}\n\nSimpan nomor ini untuk menerima info booking berikutnya.",
			"example": map[string]any{"body_text": [][]string{{
				"Whitebox Studio",
				"Booking STUDIO 1 pada 09 Nov 2026 08:00 WIB sudah dikonfirmasi. Detail booking: https://bookinaja.com/user/verify?code=abc123",
			}}},
		}},
	}
}

type wabaCreds struct {
	pnid, token, tenantName string
	ok                      bool
	at                      time.Time
}

var (
	wabaMu    sync.Mutex
	wabaCache = map[string]wabaCreds{}
	spaceRe   = regexp.MustCompile(`[ \t]{2,}`)
)

func (s *Service) invalidateWABA(tid uuid.UUID) {
	wabaMu.Lock()
	delete(wabaCache, tid.String())
	wabaMu.Unlock()
}

func (s *Service) wabaFor(ctx context.Context, tenantID string) wabaCreds {
	wabaMu.Lock()
	if c, ok := wabaCache[tenantID]; ok && time.Since(c.at) < time.Minute {
		wabaMu.Unlock()
		return c
	}
	wabaMu.Unlock()
	c := wabaCreds{at: time.Now()}
	if tid, err := uuid.Parse(tenantID); err == nil {
		if x, err := s.Get(ctx, tid); err == nil && x.Provider == "waba" && x.Enabled && x.Status == "connected" &&
			x.TemplateStat == "APPROVED" && x.WABAAccountID != nil {
			var row struct {
				PNID string `db:"phone_number_id"`
				Tok  []byte `db:"access_token_enc"`
			}
			if s.db.GetContext(ctx, &row, `SELECT phone_number_id, access_token_enc FROM whatsapp_accounts WHERE id=$1`, *x.WABAAccountID) == nil {
				if tok, err := whatsapp.DecryptToken(row.Tok); err == nil {
					c.pnid, c.token, c.ok = row.PNID, tok, true
					_ = s.db.GetContext(ctx, &c.tenantName, `SELECT name FROM tenants WHERE id=$1`, tid)
				}
			}
		}
	}
	wabaMu.Lock()
	wabaCache[tenantID] = c
	wabaMu.Unlock()
	return c
}

// flatten: pesan multi-baris → satu baris aman utk parameter template.
func flatten(msg string) string {
	lines := []string{}
	for _, l := range strings.Split(msg, "\n") {
		l = strings.TrimSpace(spaceRe.ReplaceAllString(l, " "))
		if l != "" {
			lines = append(lines, l)
		}
	}
	out := strings.Join(lines, " · ")
	if r := []rune(out); len(r) > 900 {
		out = string(r[:900]) + "…"
	}
	return out
}

// sendViaWABA: hook fonnte.TenantPreSend.
func (s *Service) sendViaWABA(tenantID, target, message string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c := s.wabaFor(ctx, tenantID)
	if !c.ok {
		return false
	}
	name := c.tenantName
	if name == "" {
		name = "kami"
	}
	err := whatsapp.SendTemplateParams(ctx, c.pnid, c.token, fonnte.NormalizeNumber(target), TemplateName, templateLang, []string{name, flatten(message)})
	if err != nil {
		log.Printf("[wasender] waba send tenant=%s gagal: %v", tenantID, err)
		if tid, perr := uuid.Parse(tenantID); perr == nil {
			_, _ = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET last_error=$2, updated_at=NOW() WHERE tenant_id=$1`, tid, truncate(err.Error(), 300))
		}
		return false
	}
	return true
}

func randomPin() string {
	n, _ := rand.Int(rand.Reader, big.NewInt(900000))
	return fmt.Sprintf("%06d", n.Int64()+100000)
}

// ConnectWABA: selesaikan Embedded Signup.
func (s *Service) ConnectWABA(ctx context.Context, tid uuid.UUID, code, wabaID, pnid string, coexist bool) error {
	if !whatsapp.ESReady() {
		return errors.New("WhatsApp Business belum dikonfigurasi di server")
	}
	code, wabaID, pnid = strings.TrimSpace(code), strings.TrimSpace(wabaID), strings.TrimSpace(pnid)
	// Coexistence: Meta tidak mengirim phone_number_id, dicari setelah dapat token.
	if code == "" || wabaID == "" || (pnid == "" && !coexist) {
		return errors.New("data dari Meta tidak lengkap, ulangi proses hubungkan")
	}
	tok, err := whatsapp.ExchangeCode(ctx, code)
	if err != nil {
		return fmt.Errorf("tukar kode Meta gagal: %w", err)
	}
	if pnid == "" {
		if pnid, err = whatsapp.FindBizAppPhone(ctx, wabaID, tok); err != nil {
			return fmt.Errorf("gagal membaca nomor: %w", err)
		}
	}
	if err := whatsapp.SubscribeApp(ctx, wabaID, tok); err != nil {
		return fmt.Errorf("gagal menautkan WABA: %w", err)
	}
	if coexist {
		// Nomor sudah terdaftar di WhatsApp Business app: JANGAN register.
		// Sinkron kontak lalu riwayat chat (sekali, batas 24 jam). Gagal tidak
		// membatalkan koneksi - pesan baru tetap mengalir lewat webhook.
		for _, st := range []string{"smb_app_state_sync", "history"} {
			if err := whatsapp.SyncSMBApp(ctx, pnid, tok, st); err != nil {
				log.Printf("[wasender] sync %s tenant=%s gagal: %v", st, tid, err)
			}
		}
	} else {
		if err := whatsapp.RegisterPhone(ctx, pnid, tok, randomPin()); err != nil && !strings.Contains(strings.ToLower(err.Error()), "already") {
			return fmt.Errorf("gagal mendaftarkan nomor: %w", err)
		}
	}
	display, vname, _ := whatsapp.PhoneInfo(ctx, pnid, tok)
	enc, err := whatsapp.EncryptToken(tok)
	if err != nil {
		return err
	}
	owner := tid
	accID, err := whatsapp.NewRepository(s.db).UpsertAccount(ctx, &whatsapp.Account{
		OwnerType: "tenant", OwnerID: &owner, WABAID: wabaID, PhoneNumberID: pnid,
		DisplayPhone: display, DisplayName: vname, AccessTokenEnc: enc, Status: "active", BillingMode: "self",
	})
	if err != nil {
		return err
	}
	tstatus, terr := whatsapp.CreateTemplateRaw(ctx, wabaID, tok, templatePayload())
	if terr != nil {
		log.Printf("[wasender] buat template tenant=%s gagal: %v", tid, terr)
	}
	if tstatus == "" {
		tstatus, _ = whatsapp.TemplateStatus(ctx, wabaID, tok, TemplateName)
	}
	lastErr := ""
	if terr != nil {
		lastErr = truncate("template: "+terr.Error(), 300)
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO tenant_wa_sender (tenant_id, provider, device_number, token_enc, status, enabled, last_error, connected_at, waba_account_id, template_status, coexist)
		VALUES ($1,'waba',$2,NULL,'connected',true,$3,NOW(),$4,$5,$6)
		ON CONFLICT (tenant_id) DO UPDATE SET provider='waba', device_number=$2, token_enc=NULL, status='connected', enabled=true,
		  last_error=$3, connected_at=NOW(), waba_account_id=$4, template_status=$5, coexist=$6, updated_at=NOW()`,
		tid, fonnte.NormalizeNumber(display), lastErr, accID, strings.ToUpper(tstatus), coexist)
	s.invalidateWABA(tid)
	return err
}

func (s *Service) accountToken(ctx context.Context, x *Sender) (wabaID, pnid, tok string, err error) {
	if x.WABAAccountID == nil {
		return "", "", "", errors.New("akun WABA tidak ditemukan")
	}
	var row struct {
		WABA string `db:"waba_id"`
		PNID string `db:"phone_number_id"`
		Tok  []byte `db:"access_token_enc"`
	}
	if err := s.db.GetContext(ctx, &row, `SELECT waba_id, phone_number_id, access_token_enc FROM whatsapp_accounts WHERE id=$1`, *x.WABAAccountID); err != nil {
		return "", "", "", err
	}
	tok, err = whatsapp.DecryptToken(row.Tok)
	return row.WABA, row.PNID, tok, err
}

// refreshWABA: perbarui status template (PENDING → APPROVED/REJECTED).
func (s *Service) refreshWABA(ctx context.Context, x *Sender) error {
	if x.Status != "connected" || x.TemplateStat == "APPROVED" {
		return nil
	}
	wabaID, _, tok, err := s.accountToken(ctx, x)
	if err != nil {
		return err
	}
	st, err := whatsapp.TemplateStatus(ctx, wabaID, tok, TemplateName)
	if err != nil {
		return err
	}
	if st == "" { // belum ada → coba buat lagi
		st, _ = whatsapp.CreateTemplateRaw(ctx, wabaID, tok, templatePayload())
	}
	_, err = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET template_status=$2, last_checked_at=NOW(), updated_at=NOW() WHERE tenant_id=$1`, x.TenantID, strings.ToUpper(st))
	s.invalidateWABA(x.TenantID)
	return err
}

func (s *Service) testWABA(ctx context.Context, x *Sender, target, msg string) error {
	_, pnid, tok, err := s.accountToken(ctx, x)
	if err != nil {
		return err
	}
	to := fonnte.NormalizeNumber(target)
	if x.TemplateStat == "APPROVED" {
		var name string
		_ = s.db.GetContext(ctx, &name, `SELECT name FROM tenants WHERE id=$1`, x.TenantID)
		return whatsapp.SendTemplateParams(ctx, pnid, tok, to, TemplateName, templateLang, []string{name, flatten(msg)})
	}
	return errors.New("template pesan masih ditinjau Meta (biasanya beberapa menit sampai 24 jam). Coba lagi nanti")
}

// hasOwnSender: tenant punya WABA aktif → kirim dari nomor tenant sendiri.
func (s *Service) hasOwnSender(tenantID string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return s.wabaFor(ctx, tenantID).ok
}
