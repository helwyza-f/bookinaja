package tenant

import (
	"os"
	"regexp"
	"testing"

	"github.com/jmoiron/sqlx"
)

// Regresi: query Update memakai named param sqlx - titik dua di komentar SQL
// ("kosong: klien") dibaca sbg param kosong → SEMUA simpan profil 500.
func TestUpdateQueryNamedParamsBind(t *testing.T) {
	src, err := os.ReadFile("repository.go")
	if err != nil {
		t.Fatal(err)
	}
	s := string(src)
	loc := regexp.MustCompile(`func \(r \*Repository\) Update\(ctx`).FindStringIndex(s)
	if loc == nil {
		t.Fatal("Repository.Update tidak ditemukan")
	}
	m := regexp.MustCompile("(?s)query := `(.*?)`").FindStringSubmatch(s[loc[0]:])
	if m == nil {
		t.Fatal("query Update tidak ditemukan")
	}
	if _, _, err := sqlx.Named(m[1], Tenant{}); err != nil {
		msg := err.Error()
		if len(msg) > 120 {
			msg = msg[:120]
		}
		t.Fatalf("named param Update tak cocok dgn struct Tenant: %s", msg)
	}
}

// Regresi: klien yang tidak mengirim socials membuat kolom terisi objek kosong,
// lalu tab Kontak & sosial crash. Update tidak boleh menulis socials mentah.
func TestUpdateQueryKeepsSocialsArray(t *testing.T) {
	src, err := os.ReadFile("repository.go")
	if err != nil {
		t.Fatal(err)
	}
	if regexp.MustCompile(`socials\s*=\s*:socials`).Match(src) {
		t.Fatal("socials ditulis mentah, pakai CASE jsonb_typeof agar tetap array")
	}
}
