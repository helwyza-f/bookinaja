package activation

import (
	"fmt"
	"html"
	"strings"
)

// Langkah owner yang belum selesai (tempat ia macet).
const (
	StageSetup   = "setup"    // belum ada unit/layanan/menu
	StagePublish = "publish"  // sudah ada isi, halaman belum terbit
	StageFirstTx = "first_tx" // siap dipakai, belum ada transaksi
)

// Langkah rangkaian pesan.
const (
	StepD1  = "d1"
	StepD4  = "d4"
	StepD10 = "d10"
)

type message struct {
	Subject, Intro, Body, Button, Path string
	PushTitle, PushBody                string
}

// compose menyusun isi pesan sesuai langkah yang macet.
func compose(step, stage, biz string, posOnly bool) message {
	var m message
	switch {
	case stage == StageSetup && posOnly:
		m.Body = "Langkah berikutnya: masukkan menu atau produk pertama beserta harganya. Cukup satu dulu supaya kasirnya bisa dicoba."
		m.Button, m.Path = "Tambah menu pertama", "/admin/fnb"
	case stage == StageSetup:
		m.Body = "Langkah berikutnya: tambahkan unit atau layanan pertama beserta harganya. Cukup satu dulu supaya jadwalnya bisa dicoba."
		m.Button, m.Path = "Tambah unit pertama", "/admin/resources"
	case stage == StagePublish:
		m.Body = "Unit dan harganya sudah ada. Tinggal terbitkan halamanmu supaya pelanggan bisa melihat dan booking sendiri."
		m.Button, m.Path = "Terbitkan halaman", "/admin/onboarding"
	case posOnly:
		m.Body = "Menunya sudah siap. Coba catat satu penjualan di kasir untuk melihat alurnya sampai nota."
		m.Button, m.Path = "Coba kasir", "/admin/kasir"
	default:
		m.Body = "Semuanya sudah siap. Coba buat satu booking sendiri untuk melihat alurnya, dari jadwal sampai pembayaran."
		m.Button, m.Path = "Buat booking pertama", "/admin/bookings"
	}
	switch step {
	case StepD4:
		m.Subject = "Mau kami bantu siapkan " + biz + "?"
		m.Intro = "Kami lihat " + biz + " belum mulai dipakai. Kalau belum sempat, kirim saja daftar layanan dan harganya lewat WhatsApp, nanti tim kami bantu siapkan."
	case StepD10:
		m.Subject = "Masih mau mencoba Bookinaja untuk " + biz + "?"
		m.Intro = "Ini pengingat terakhir dari kami. Kalau ada yang membuat bingung atau belum cocok, balas lewat WhatsApp. Masukanmu membantu kami, dan masa coba gratismu masih berjalan."
	default:
		m.Subject = biz + " tinggal sedikit lagi siap dipakai"
		m.Intro = "Terima kasih sudah mendaftarkan " + biz + " di Bookinaja."
		m.PushTitle = biz + " tinggal sedikit lagi siap"
		m.PushBody = m.Body
	}
	return m
}

// render menghasilkan HTML & teks email. Semua data pengguna di-escape.
func (m message) render(name, ctaURL, waURL, stopURL string) (htmlBody, text string) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "Kak"
	}
	e := html.EscapeString
	htmlBody = fmt.Sprintf(`<p>Halo %s,</p>
<p>%s</p>
<p>%s</p>
<p><a href="%s" style="display:inline-block;background:#174ea6;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">%s</a></p>
<p>Butuh bantuan? <a href="%s">Chat tim Bookinaja di WhatsApp</a>, gratis.</p>
<p style="color:#64748b;font-size:13px">Tombol di atas langsung masuk ke akunmu, berlaku 3 hari dan sekali pakai. Jangan teruskan email ini ke orang lain.<br>Tidak ingin menerima pengingat ini? <a href="%s">Berhenti berlangganan</a>.</p>`,
		e(name), e(m.Intro), e(m.Body), e(ctaURL), e(m.Button), e(waURL), e(stopURL))
	text = fmt.Sprintf("Halo %s,\n\n%s\n\n%s\n\n%s: %s\n\nButuh bantuan? Chat tim Bookinaja di WhatsApp: %s\n\nLink langsung masuk, berlaku 3 hari dan sekali pakai. Jangan teruskan email ini.\nBerhenti menerima pengingat: %s\n",
		name, m.Intro, m.Body, m.Button, ctaURL, waURL, stopURL)
	return
}
