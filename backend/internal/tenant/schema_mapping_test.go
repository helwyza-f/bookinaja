package tenant

import (
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// TestTenantStructMapsEveryColumn menjaga invarian penting: GetByID memakai
// `SELECT * FROM tenants` dengan sqlx mode aman (tanpa .Unsafe()), sehingga
// SETIAP kolom tabel `tenants` WAJIB punya field tujuan di struct Tenant.
// Kalau ada kolom yang tak dipetakan, seluruh scan gagal ("missing destination
// name ...") dan /admin/profile balas 404 untuk tenant yang belum ter-cache -
// mis. saat onboarding workspace baru. (Regresi ini pernah terjadi karena
// migrasi 000076 menambah kolom cash_drawer_* tanpa memetakannya ke struct.)
//
// Test ini murni statis (tanpa DB): membaca file migrasi untuk mengumpulkan
// kolom `tenants`, lalu membandingkannya dengan `db:` tag struct via refleksi.
func TestTenantStructMapsEveryColumn(t *testing.T) {
	migDir := findMigrationsDir(t)

	cols := collectTenantColumnsFromMigrations(t, migDir)
	if len(cols) == 0 {
		t.Fatalf("tidak menemukan kolom tenants di %s - cek path/parsing migrasi", migDir)
	}

	mapped := structDBTags(reflect.TypeOf(Tenant{}))

	var missing []string
	for col := range cols {
		if !mapped[col] {
			missing = append(missing, col)
		}
	}
	sort.Strings(missing)

	if len(missing) > 0 {
		t.Fatalf(
			"kolom tabel `tenants` berikut tak dipetakan di struct Tenant → `SELECT *` di GetByID akan gagal scan:\n  %s\n"+
				"Tambahkan field dengan `db:\"<kolom>\"` di internal/tenant/model.go.",
			strings.Join(missing, "\n  "),
		)
	}
}

// findMigrationsDir naik dari direktori paket sampai menemukan folder migrations.
func findMigrationsDir(t *testing.T) string {
	t.Helper()
	// internal/tenant → ../../migrations
	candidates := []string{
		filepath.Join("..", "..", "migrations"),
		filepath.Join("..", "..", "..", "migrations"),
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && st.IsDir() {
			return c
		}
	}
	t.Fatalf("folder migrations tidak ditemukan (dicoba: %v)", candidates)
	return ""
}

// structDBTags mengumpulkan semua nilai `db:` tag (kecuali "-") dari struct.
func structDBTags(rt reflect.Type) map[string]bool {
	out := map[string]bool{}
	for i := 0; i < rt.NumField(); i++ {
		tag := rt.Field(i).Tag.Get("db")
		if tag == "" || tag == "-" {
			continue
		}
		// buang opsi seperti `,omitempty` bila ada
		name := strings.TrimSpace(strings.Split(tag, ",")[0])
		if name != "" {
			out[name] = true
		}
	}
	return out
}

var (
	reCreateTenants = regexp.MustCompile(`(?is)CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?tenants\s*\((.*?)\);`)
	reAlterTenants  = regexp.MustCompile(`(?is)ALTER\s+TABLE\s+(?:ONLY\s+)?tenants\b(.*?);`)
	reAddColumn     = regexp.MustCompile(`(?is)ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?`)
	reDropColumn    = regexp.MustCompile(`(?is)DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?`)
	// baris di dalam CREATE TABLE yang BUKAN definisi kolom.
	reNonColumnLine = regexp.MustCompile(`(?i)^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK|EXCLUDE|LIKE)\b`)
	reIdent         = regexp.MustCompile(`^"?([a-z_][a-z0-9_]*)"?`)
)

// collectTenantColumnsFromMigrations memindai *.up.sql dan mengembalikan set
// nama kolom tabel `tenants` (memperhitungkan DROP COLUMN).
func collectTenantColumnsFromMigrations(t *testing.T, dir string) map[string]bool {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("baca folder migrasi: %v", err)
	}

	// Urutkan agar CREATE lalu ALTER/DROP diproses sesuai urutan versi.
	var files []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".up.sql") {
			files = append(files, e.Name())
		}
	}
	sort.Strings(files)

	cols := map[string]bool{}
	for _, name := range files {
		raw, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatalf("baca %s: %v", name, err)
		}
		sql := string(raw)

		// CREATE TABLE tenants ( ... )
		for _, m := range reCreateTenants.FindAllStringSubmatch(sql, -1) {
			for _, line := range strings.Split(m[1], "\n") {
				line = strings.TrimSpace(stripSQLComment(line))
				line = strings.TrimSuffix(strings.TrimSpace(line), ",")
				if line == "" || reNonColumnLine.MatchString(line) {
					continue
				}
				if id := reIdent.FindStringSubmatch(line); id != nil {
					cols[strings.ToLower(id[1])] = true
				}
			}
		}

		// ALTER TABLE tenants ... (bisa banyak ADD/DROP COLUMN per statement)
		for _, m := range reAlterTenants.FindAllStringSubmatch(sql, -1) {
			body := m[1]
			for _, a := range reAddColumn.FindAllStringSubmatch(body, -1) {
				cols[strings.ToLower(a[1])] = true
			}
			for _, d := range reDropColumn.FindAllStringSubmatch(body, -1) {
				delete(cols, strings.ToLower(d[1]))
			}
		}
	}
	return cols
}

// stripSQLComment membuang komentar `-- ...` di akhir baris.
func stripSQLComment(line string) string {
	if i := strings.Index(line, "--"); i >= 0 {
		return line[:i]
	}
	return line
}
