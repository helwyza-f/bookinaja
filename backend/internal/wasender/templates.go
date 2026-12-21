package wasender

// Template WABA tenant: satu template umum + satu per jenis pesan, supaya
// jadwal/nominal/tautan tampil per baris. Status persetujuan Meta disimpan di
// memori dan disegarkan worker; tidak perlu tenant membuka halaman.

import (
	"context"
	"fmt"
	"log"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/helwiza/backend/internal/platform/whatsapp"
)

const (
	TemplateName = "bookinaja_info_booking"
	templateLang = "id"
	templateBody = "Halo, ada info terbaru untuk booking kamu di {{1}}:\n\n{{2}}\n\nSimpan nomor ini untuk menerima info booking berikutnya."

	approved = "APPROVED"
	pending  = "PENDING"
)

// Contoh data untuk peninjau Meta & pratinjau di dashboard.
const (
	exCust, exRef, exUnit = "Budi", "a1b2c3d4", "Unit 1"
	exWindow              = "20 Jan 2027, 14:00 WIB - 16:00 WIB"
	exStart               = "20 Jan 2027, 14:00 WIB"
	exLink                = "https://bookinaja.com/user/verify?code=contoh"
)

type templateDef struct {
	name, label, when, body string
	sample                  func(tenant, slug string) wamsg.Message
}

// Urutan {{n}} harus sama dengan wamsg.Message.Params (dijaga test).
var templateDefs = []templateDef{
	{wamsg.TplBookingCreated, "Konfirmasi booking", "Saat booking baru dibuat",
		"Booking berhasil di {{1}}\n\nHalo {{2}}, booking kamu sudah tercatat.\n\nRef: {{3}}\nJadwal: {{4}}\nTotal: {{5}}\nDP: {{6}}\nSisa bayar: {{7}}\n\n{{8}}\n\nBuka e-tiket dan kontrol sesi di sini:\n{{9}}\n\nSimpan nomor ini untuk info booking berikutnya.",
		func(_, _ string) wamsg.Message {
			return wamsg.BookingCreated(exCust, exRef, exWindow, wamsg.Payment{GrandTotal: 100000, Deposit: 50000}, exLink)
		}},
	{wamsg.TplPaymentReceived, "Pembayaran diterima", "Saat DP atau pelunasan diterima",
		"Pembayaran diterima di {{1}}\n\nHalo {{2}}, {{3}}\n\nRef: {{4}}\nUnit: {{5}}\nTotal: {{6}}\nSudah bayar: {{7}}\nSisa bayar: {{8}}\n\nBuka detail booking:\n{{9}}\n\nSimpan nomor ini untuk info booking berikutnya.",
		func(_, _ string) wamsg.Message {
			return wamsg.PaymentReceived(exCust, wamsg.PaymentNote("deposit"), exRef, exUnit, wamsg.Payment{GrandTotal: 100000, Deposit: 50000, Paid: 50000}, exLink)
		}},
	{wamsg.TplSessionReminder, "Pengingat sesi", "20 menit dan 5 menit sebelum sesi mulai",
		"Pengingat booking di {{1}}\n\nHalo {{2}}, sesi kamu mulai {{3}} menit lagi.\n\nUnit: {{4}}\nMulai: {{5}}\n\nBuka detail booking:\n{{6}}\n\nSampai jumpa di lokasi.",
		func(t, _ string) wamsg.Message {
			return wamsg.SessionReminder(exCust, t, exUnit, 20, exStart, exLink)
		}},
	{wamsg.TplSessionStarted, "Sesi dimulai", "Saat sesi diaktifkan",
		"Sesi dimulai di {{1}}\n\nHalo {{2}}, sesi booking kamu sudah aktif.\n\nUnit: {{3}}\nJadwal: {{4}}\n\nKontrol sesi, pesan menu, dan perpanjang waktu di sini:\n{{5}}\n\nSimpan nomor ini untuk info booking berikutnya.",
		func(t, slug string) wamsg.Message {
			return wamsg.SessionStarted(exCust, t, slug, exUnit, exWindow, exLink)
		}},
}

func payloadFor(name, body string, sample []string) map[string]any {
	return map[string]any{
		"name": name, "language": templateLang, "category": "UTILITY",
		"components": []map[string]any{{
			"type": "BODY", "text": body,
			"example": map[string]any{"body_text": [][]string{sample}},
		}},
	}
}

func templatePayload() map[string]any {
	return payloadFor(TemplateName, templateBody, []string{
		"Whitebox Studio",
		"Booking STUDIO 1 pada 09 Nov 2026 08:00 WIB sudah dikonfirmasi. Detail booking: https://bookinaja.com/user/verify?code=abc123",
	})
}

func (d templateDef) payload() map[string]any {
	return payloadFor(d.name, d.body, templateParams("Whitebox Studio", d.sample("Whitebox Studio", "whitebox")))
}

// templateParams: {{1}} = nama tenant, sisanya dari pesan. Meta menolak
// parameter kosong / berbaris baru.
func templateParams(tenant string, msg wamsg.Message) []string {
	out := append([]string{tenant}, msg.Params...)
	for i, p := range out {
		if p = flatten(p); p == "" {
			p = "-"
		}
		out[i] = p
	}
	return out
}

var placeholderRe = regexp.MustCompile(`\{\{(\d+)\}\}`)

func renderTemplate(body string, params []string) string {
	return placeholderRe.ReplaceAllStringFunc(body, func(m string) string {
		n := 0
		_, _ = fmt.Sscanf(m, "{{%d}}", &n)
		if n < 1 || n > len(params) {
			return m
		}
		return params[n-1]
	})
}

// pickTemplate memilih template yang sudah disetujui: khusus dulu, lalu umum.
func pickTemplate(st map[string]string, tenant string, msg wamsg.Message) (name string, params []string, ok bool) {
	if msg.Template != "" && st[msg.Template] == approved {
		return msg.Template, templateParams(tenant, msg), true
	}
	if st[TemplateName] == approved {
		return TemplateName, []string{tenant, flatten(msg.Text)}, true
	}
	return "", nil, false
}

type tplState struct {
	status map[string]string
	at     time.Time
}

var (
	tplMu    sync.Mutex
	tplCache = map[uuid.UUID]tplState{}
)

func tplGet(tid uuid.UUID) (tplState, bool) {
	tplMu.Lock()
	defer tplMu.Unlock()
	st, ok := tplCache[tid]
	return st, ok
}

func tplDrop(tid uuid.UUID) {
	tplMu.Lock()
	delete(tplCache, tid)
	tplMu.Unlock()
}

// statuses: status terakhir; sebelum worker jalan (baru restart) pakai DB.
func statuses(x *Sender) map[string]string {
	if st, ok := tplGet(x.TenantID); ok {
		return st.status
	}
	return map[string]string{TemplateName: x.TemplateStat}
}

func allApproved(st map[string]string) bool {
	if st[TemplateName] != approved {
		return false
	}
	for _, d := range templateDefs {
		if st[d.name] != approved {
			return false
		}
	}
	return true
}

var (
	fetchTemplates = whatsapp.TemplateStatuses
	createTemplate = whatsapp.CreateTemplateRaw
)

// syncTemplates membaca status dari Meta dan membuat template yang belum ada.
func (s *Service) syncTemplates(ctx context.Context, x *Sender) error {
	wabaID, _, tok, err := s.accountToken(ctx, x)
	if err != nil {
		return err
	}
	st, err := fetchTemplates(ctx, wabaID, tok)
	if err != nil {
		return err
	}
	ensure := func(name string, payload map[string]any) {
		if st[name] != "" {
			return
		}
		got, cerr := createTemplate(ctx, wabaID, tok, payload)
		if cerr != nil {
			log.Printf("[wasender] buat template %s tenant=%s gagal: %v", name, x.TenantID, cerr)
			return
		}
		if got == "" { // sudah ada, belum terbaca di daftar
			got = pending
		}
		st[name] = strings.ToUpper(got)
	}
	ensure(TemplateName, templatePayload())
	for _, d := range templateDefs {
		ensure(d.name, d.payload())
	}
	tplMu.Lock()
	tplCache[x.TenantID] = tplState{status: st, at: time.Now()}
	tplMu.Unlock()
	_, err = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET template_status=$2, last_checked_at=NOW(), updated_at=NOW() WHERE tenant_id=$1 AND provider='waba'`, x.TenantID, st[TemplateName])
	s.invalidateWABA(x.TenantID)
	return err
}

// StartTemplateWorker menyegarkan status template semua tenant tersambung:
// tiap interval bila masih ada yang ditinjau, tiap 6 jam bila sudah disetujui
// (Meta bisa menjeda template yang sudah aktif).
func (s *Service) StartTemplateWorker(interval time.Duration) {
	go func() {
		for {
			s.syncAll()
			time.Sleep(interval)
		}
	}()
}

func (s *Service) syncAll() {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[wasender] sync template panic: %v", r)
		}
	}()
	var ids []uuid.UUID
	if err := s.db.Select(&ids, `SELECT tenant_id FROM tenant_wa_sender WHERE provider='waba' AND status='connected' AND waba_account_id IS NOT NULL`); err != nil {
		log.Printf("[wasender] daftar tenant: %v", err)
		return
	}
	for _, id := range ids {
		if st, ok := tplGet(id); ok && allApproved(st.status) && time.Since(st.at) < 6*time.Hour {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		x, err := s.Get(ctx, id)
		if err == nil {
			err = s.syncTemplates(ctx, x)
		}
		cancel()
		if err != nil {
			log.Printf("[wasender] sync template tenant=%s: %v", id, err)
		}
	}
}
