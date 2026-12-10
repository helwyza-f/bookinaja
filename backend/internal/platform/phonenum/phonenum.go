// Package phonenum - satu format nomor HP customer: digit saja, awalan lokal "0"
// (62xxx / +62xxx / 8xxx → 0xxx). Wajib sama dengan fungsi SQL
// canonical_customer_phone (migrasi 000197) yang dipasang sebagai trigger di
// tabel customers. Pengiriman WA tetap mengubah ke 62 di lapisan pengirim.
package phonenum

import "strings"

// Canonical menormalkan nomor customer. Nilai berisi huruf (mis. placeholder
// akun terhapus "del-…") dikembalikan apa adanya.
func Canonical(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
			return s
		}
	}
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	d := b.String()
	switch {
	case strings.HasPrefix(d, "62") && len(d) > 9:
		d = "0" + d[2:]
	case strings.HasPrefix(d, "8"):
		d = "0" + d
	}
	return d
}
