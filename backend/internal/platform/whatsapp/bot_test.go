package whatsapp

import "testing"

func TestDetectSource(t *testing.T) {
	cases := []struct {
		ref         *referral
		body        string
		src, detail string
	}{
		{&referral{SourceID: "123", SourceType: "ad", Headline: "Promo Kasir"}, "halo", "ads", "Promo Kasir"},
		{&referral{SourceURL: "https://fb.com/p/1", SourceType: "post"}, "", "post", "https://fb.com/p/1"},
		{nil, "Halo Bookinaja, saya tertarik. [ref:pricing]", "website", "pricing"},
		{nil, "Halo Bookinaja, saya mau tanya soal produk.", "website", "footer"},
		{nil, "Halo Bookinaja, saya sudah lihat daftar harga dan mau tanya soal aplikasi booking & kasir untuk bisnis saya.", "website", "pricing"},
		{nil, "Halo Bookinaja, saya mau tanya soal aplikasi booking & kasir untuk bisnis saya.", "website", "tombol-wa"},
		{nil, "Halo Bookinaja, saya tertarik paket Lifetime Deal untuk bisnis saya.", "website", "dashboard-billing"},
		{nil, "Halo Bookinaja, saya baru hitung HPP \"Kopi\":", "website", "kalkulator-hpp"},
		{nil, "Halo Bookinaja, ada promo?", "website", ""},
		{nil, "ini brapa ya sis ?", "direct", ""},
		{&referral{}, "ini brapa", "direct", ""},
	}
	for _, c := range cases {
		s, d := detectSource(c.ref, c.body)
		if s != c.src || d != c.detail {
			t.Errorf("detectSource(%v,%q) = %q,%q; want %q,%q", c.ref, c.body, s, d, c.src, c.detail)
		}
	}
}

func TestGreetingFor(t *testing.T) {
	b := BotSettings{
		GreetingDefault: "def",
		GreetingBySource: []BotRule{
			{Key: "website", Text: "web"},
			{Key: "website:pricing", Text: "harga"},
			{Key: "ads", Text: "iklan"},
		},
	}
	if g := b.greetingFor("website", "pricing"); g != "harga" {
		t.Fatal(g)
	}
	if g := b.greetingFor("website", "blog"); g != "web" {
		t.Fatal(g)
	}
	if g := b.greetingFor("direct", ""); g != "def" {
		t.Fatal(g)
	}
}

func TestRenderBotText(t *testing.T) {
	if r := renderBotText("Halo kak {nama}!", "Bae"); r != "Halo kak Bae!" {
		t.Fatal(r)
	}
	if r := renderBotText("Halo kak {nama}!", ""); r != "Halo kak!" {
		t.Fatal(r)
	}
}
