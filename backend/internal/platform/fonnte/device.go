package fonnte

import (
	"strings"
)

// TenantPreSend: jalur kirim milik tenant (WhatsApp Business resmi / WABA,
// lihat package wasender). true = sudah terkirim dari nomor tenant; false →
// kirim dari nomor platform seperti biasa.
var TenantPreSend func(tenantID, target, message string) bool

// SendForTenant: notifikasi pelanggan milik tenant — dari nomor WABA tenant
// bila tersambung, selain itu (atau bila gagal) dari nomor platform.
func SendForTenant(tenantID, target, message string) (bool, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID != "" && TenantPreSend != nil && TenantPreSend(tenantID, target, message) {
		return true, nil
	}
	return SendMessage(target, message)
}

// TenantAutoMuted: true bila tenant mematikan notifikasi WA otomatis ke
// pelanggan (dipasang dari package wasender).
var TenantAutoMuted func(tenantID string) bool

// SendAutoForTenant: notifikasi OTOMATIS ke pelanggan (konfirmasi, pengingat,
// sesi dimulai, pembayaran). Dilewati — dianggap terkirim agar tak di-retry —
// bila tenant mematikannya. Aksi manual (kirim nota, broadcast) pakai
// SendForTenant.
func SendAutoForTenant(tenantID, target, message string) (bool, error) {
	if TenantAutoMuted != nil && TenantAutoMuted(strings.TrimSpace(tenantID)) {
		return true, nil
	}
	return SendForTenant(tenantID, target, message)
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
