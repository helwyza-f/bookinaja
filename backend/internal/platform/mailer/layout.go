package mailer

import (
	"html"
	"strings"
)

// Layout = satu desain untuk semua email otomatis. Semua isian adalah teks biasa
// dan di-escape di sini; versi HTML dan teks berasal dari isi yang sama.
type Layout struct {
	Title      string
	Name       string // sapaan; kosong → "Kak"
	Paragraphs []string
	Highlight  string // kotak info, mis. tanggal berakhir
	Button     string
	URL        string
	ShowURL    bool   // tampilkan alamat link untuk disalin bila tombol gagal
	Note       string // catatan kecil (masa berlaku, keamanan)
	HelpURL    string // chat WhatsApp tim Bookinaja
	StopURL    string // berhenti berlangganan (hanya email pengingat)
}

// Logo diambil dari domain produksi: klien email tak bisa membuka aset staging.
const (
	layoutLogoURL = "https://bookinaja.com/branding/logo_b.png"
	layoutFont    = `font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;`
)

func (l Layout) greeting() string {
	if n := strings.TrimSpace(l.Name); n != "" {
		return "Halo " + n + ","
	}
	return "Halo Kak,"
}

// Render menghasilkan HTML (tabel + gaya inline agar aman di Gmail/Outlook) dan teks.
func (l Layout) Render() (htmlBody, text string) {
	return l.html(), l.text()
}

func (l Layout) html() string {
	e := html.EscapeString
	preheader := ""
	if len(l.Paragraphs) > 0 {
		preheader = l.Paragraphs[0]
	}
	var b strings.Builder
	w := func(parts ...string) {
		for _, p := range parts {
			b.WriteString(p)
		}
	}
	w(`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>`, e(l.Title), `</title></head>
<body style="margin:0;padding:0;background:#f1f5fb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">`, e(preheader), `</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5fb"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:0 6px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td><img src="`, layoutLogoURL, `" width="25" height="32" alt="" style="display:block;border:0;"></td>
<td style="padding-left:10px;`, layoutFont, `font-size:19px;font-weight:700;color:#0d1526;">Bookinaja</td>
</tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e2e8f3;border-radius:16px;padding:30px 26px;`, layoutFont, `font-size:16px;line-height:1.6;color:#475069;">
<h1 style="margin:0 0 18px;font-size:23px;line-height:1.3;font-weight:700;color:#0d1526;">`, e(l.Title), `</h1>
<p style="margin:0 0 14px;color:#0d1526;">`, e(l.greeting()), `</p>
`)
	for _, p := range l.Paragraphs {
		w(`<p style="margin:0 0 14px;">`, e(p), "</p>\n")
	}
	if l.Highlight != "" {
		w(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#e7efff" style="background:#e7efff;border-radius:10px;padding:13px 16px;`,
			layoutFont, `font-size:15px;font-weight:600;color:#1c47c9;">`, e(l.Highlight), "</td></tr></table>\n")
	}
	if l.Button != "" && l.URL != "" {
		w(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 8px;"><tr><td bgcolor="#2f6bff" style="background:#2f6bff;border-radius:12px;"><a href="`, e(l.URL),
			`" style="display:inline-block;padding:14px 26px;`, layoutFont, `font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;">`, e(l.Button), "</a></td></tr></table>\n")
	}
	if l.Note != "" {
		w(`<p style="margin:18px 0 0;font-size:13px;line-height:1.55;color:#64708a;">`, e(l.Note), "</p>\n")
	}
	if l.ShowURL && l.URL != "" {
		w(`<p style="margin:12px 0 0;font-size:13px;line-height:1.55;color:#64708a;">Tombol tidak bisa dibuka? Salin alamat ini ke browser:<br><a href="`, e(l.URL),
			`" style="color:#2f6bff;word-break:break-all;">`, e(l.URL), "</a></p>\n")
	}
	w(`</td></tr>
<tr><td align="center" style="padding:20px 10px 0;`, layoutFont, `font-size:13px;line-height:1.7;color:#64708a;">`)
	if l.HelpURL != "" {
		w(`Butuh bantuan? <a href="`, e(l.HelpURL), `" style="color:#2f6bff;font-weight:600;">Chat kami di WhatsApp</a><br>`)
	}
	w(`Email otomatis dari <a href="https://bookinaja.com" style="color:#64708a;">Bookinaja</a>`)
	if l.StopURL != "" {
		w(`<br><a href="`, e(l.StopURL), `" style="color:#64708a;">Berhenti menerima pengingat ini</a>`)
	}
	w("</td></tr>\n</table></td></tr></table></body></html>")
	return b.String()
}

func (l Layout) text() string {
	parts := append([]string{l.greeting()}, l.Paragraphs...)
	if l.Highlight != "" {
		parts = append(parts, l.Highlight)
	}
	if l.Button != "" && l.URL != "" {
		parts = append(parts, l.Button+": "+l.URL)
	}
	if l.Note != "" {
		parts = append(parts, l.Note)
	}
	if l.HelpURL != "" {
		parts = append(parts, "Butuh bantuan? Chat kami di WhatsApp: "+l.HelpURL)
	}
	if l.StopURL != "" {
		parts = append(parts, "Berhenti menerima pengingat ini: "+l.StopURL)
	}
	return strings.Join(parts, "\n\n") + "\n"
}
