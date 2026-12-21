package fonnte

import (
	"strings"

	"github.com/helwiza/backend/internal/platform/wamsg"
)

// TenantPreSend: jalur kirim milik tenant (WhatsApp Business resmi / WABA,
// lihat package wasender). true = sudah terkirim dari nomor tenant; false →
// kirim dari nomor platform seperti biasa.
var TenantPreSend func(tenantID, target string, msg wamsg.Message) bool

// SendForTenant: notifikasi pelanggan milik tenant - dari nomor WABA tenant
// bila tersambung, selain itu (atau bila gagal) dari nomor platform.
func SendForTenant(tenantID, target, message string) (bool, error) {
	return sendForTenant(tenantID, target, wamsg.Message{Text: message})
}

func sendForTenant(tenantID, target string, msg wamsg.Message) (bool, error) {
	tenantID = strings.TrimSpace(tenantID)
	// Tenant demo (/demos): jangan kirim WA sungguhan ke nomor pengunjung.
	if tenantID != "" && TenantIsDemo != nil && TenantIsDemo(tenantID) {
		return true, nil
	}
	if tenantID != "" && TenantPreSend != nil && TenantPreSend(tenantID, target, msg) {
		return true, nil
	}
	return sendMessage(target, msg.Text)
}

// SendPromoForTenant: blast/promosi ke pelanggan tenant. Selalu dari nomor
// platform, TIDAK PERNAH lewat WABA tenant: template di sana berkategori UTILITY
// (info booking) dan Meta melarang isi promosi memakainya.
func SendPromoForTenant(tenantID, target, message string) (bool, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID != "" && TenantIsDemo != nil && TenantIsDemo(tenantID) {
		return true, nil
	}
	return sendMessage(target, message)
}

// sendMessage: bisa diganti di test.
var sendMessage = SendMessage

// TenantIsDemo: true bila tenant adalah tenant demo (dipasang dari wasender).
var TenantIsDemo func(tenantID string) bool

// TenantAutoMuted: true bila tenant mematikan notifikasi WA otomatis ke
// pelanggan (dipasang dari package wasender).
var TenantAutoMuted func(tenantID string) bool

// SendAutoForTenant: notifikasi OTOMATIS ke pelanggan (konfirmasi, pengingat,
// sesi dimulai, pembayaran). Dilewati - dianggap terkirim agar tak di-retry -
// bila tenant mematikannya. Aksi manual (kirim nota) pakai
// SendForTenant; blast pakai SendPromoForTenant.
func SendAutoForTenant(tenantID, target string, msg wamsg.Message) (bool, error) {
	if TenantAutoMuted != nil && TenantAutoMuted(strings.TrimSpace(tenantID)) {
		return true, nil
	}
	return sendForTenant(tenantID, target, msg)
}

// TenantHasOwnSender: true bila tenant punya pengirim WABA sendiri yang aktif
// (dipasang dari package wasender).
var TenantHasOwnSender func(tenantID string) bool

// ServerReceiptAllowed: boleh kirim nota lewat SERVER? Ya bila keluar dari
// nomor tenant sendiri (WABA aktif), atau tenant tak mematikan WA otomatis
// (rela pakai nomor Bookinaja). Selain itu nota dikirim dari WA tenant sendiri
// (share di perangkat).
func ServerReceiptAllowed(tenantID string) bool {
	tenantID = strings.TrimSpace(tenantID)
	if TenantHasOwnSender != nil && TenantHasOwnSender(tenantID) {
		return true
	}
	return TenantAutoMuted == nil || !TenantAutoMuted(tenantID)
}

// NormalizeNumber: hanya digit, awalan 0/8 → 62.
func NormalizeNumber(n string) string {
	var b strings.Builder
	for _, r := range n {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if strings.HasPrefix(s, "0") {
		s = "62" + s[1:]
	} else if strings.HasPrefix(s, "8") {
		s = "62" + s
	}
	return s
}
