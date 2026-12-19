package mailer

import (
	"strings"
	"testing"
)

func TestLayoutRender(t *testing.T) {
	h, text := Layout{
		Title: "Judul", Name: "<b>Budi", Paragraphs: []string{`Toko <script>x</script> & "Kopi"`},
		Highlight: "Berakhir besok", Button: "Buka", URL: "https://a/?x=1&y=2", ShowURL: true,
		Note: "Berlaku 30 menit.", HelpURL: "https://wa.me/1", StopURL: "https://s/stop",
	}.Render()
	for _, bad := range []string{"<b>Budi", "<script>"} {
		if strings.Contains(h, bad) {
			t.Errorf("tidak di-escape: %s", bad)
		}
	}
	for _, want := range []string{"Halo &lt;b&gt;Budi,", `href="https://a/?x=1&amp;y=2"`, "Berakhir besok", "https://wa.me/1", "https://s/stop", layoutLogoURL} {
		if !strings.Contains(h, want) {
			t.Errorf("html tanpa %q", want)
		}
	}
	for _, want := range []string{"Halo <b>Budi,", "Buka: https://a/?x=1&y=2", "Berlaku 30 menit.", "https://s/stop"} {
		if !strings.Contains(text, want) {
			t.Errorf("teks tanpa %q", want)
		}
	}

	h, text = Layout{Title: "Judul", Paragraphs: []string{"Isi"}}.Render()
	if !strings.Contains(h, "Halo Kak,") {
		t.Error("nama kosong harus disapa Kak")
	}
	if strings.Contains(h+text, "Berhenti menerima") || strings.Contains(h, "Salin alamat") {
		t.Error("bagian kosong tidak boleh tampil")
	}
}
