package leads

// Jenis usaha & kota yang seragam. Jenis asli ("Padel") tetap disimpan karena
// dipakai di pesan perkenalan; kelompok ("Lapangan Olahraga") hanya untuk filter.

import (
	"strings"
	"unicode"
)

type CategoryGroup struct {
	Name  string   `json:"name"`
	Types []string `json:"types"`
}

const (
	groupOther = "Lainnya"
	groupEmpty = "Belum diisi"
)

var categoryGroups = []CategoryGroup{
	{"Kafe & Resto", []string{"Cafe / Coffee Shop", "Cafe / Restaurant", "Restaurant", "Bakery / Dessert"}},
	{"Lapangan Olahraga", []string{"Padel", "Badminton", "Futsal / Mini Soccer", "Basketball", "Tennis", "Pickleball", "Golf", "Activity Venue"}},
	{"Spa & Pijat", []string{"Spa / Massage"}},
	{"Gym & Kelas", []string{"Gym / Fitness", "Yoga / Pilates", "Dance Studio", "Swim School"}},
	{"Salon & Barbershop", []string{"Beauty / Salon", "Barbershop"}},
	{"Rental PS & Gaming", []string{"Rental PS / Gaming"}},
	{"Studio Foto & Musik", []string{"Photo Studio", "Recording Studio"}},
	{"Billiard", []string{"Billiard"}},
	{"Karaoke", []string{"Karaoke"}},
	{"Coworking & Sewa Ruang", []string{"Coworking / Rental Space"}},
}

// Kata kunci dari file impor / kategori Google Maps → jenis baku. Urutan
// penting: yang spesifik dulu ("barbershop" sebelum "shop", "resto" + "cafe").
var categoryKeywords = []struct {
	Type string
	Keys []string
}{
	{"Padel", []string{"padel"}},
	{"Pickleball", []string{"pickleball"}},
	{"Badminton", []string{"badminton", "bulu tangkis", "bulutangkis"}},
	{"Futsal / Mini Soccer", []string{"futsal", "mini soccer", "minisoccer", "sepak bola", "soccer"}},
	{"Basketball", []string{"basket"}},
	{"Golf", []string{"golf", "driving range"}},
	{"Recording Studio", []string{"recording", "rekaman", "studio musik", "music studio"}},
	{"Photo Studio", []string{"photo", "foto", "fotografi"}},
	{"Dance Studio", []string{"dance", "tari"}},
	{"Yoga / Pilates", []string{"yoga", "pilates"}},
	{"Swim School", []string{"swim", "renang"}},
	{"Gym / Fitness", []string{"gym", "fitness", "kebugaran"}},
	{"Barbershop", []string{"barber", "pangkas", "cukur"}},
	{"Spa / Massage", []string{"massage", "pijat", "refleksi", "reflexology", "spa"}},
	{"Beauty / Salon", []string{"salon", "beauty", "kecantikan", "nail", "eyelash", "lash"}},
	{"Rental PS / Gaming", []string{"playstation", "rental ps", "gaming", "warnet", "esport", "game center"}},
	{"Billiard", []string{"billiard", "biliar", "bilyar", "pool hall"}},
	{"Karaoke", []string{"karaoke"}},
	{"Coworking / Rental Space", []string{"coworking", "co-working", "virtual office", "ruang kerja", "sewa ruang", "rental space"}},
	{"Bakery / Dessert", []string{"bakery", "roti", "dessert", "kue"}},
	{"Cafe / Coffee Shop", []string{"cafe", "kafe", "coffee", "kopi"}},
	{"Restaurant", []string{"restaurant", "restoran", "rumah makan", "resto"}},
	{"Tennis", []string{"tennis court", "lapangan tenis", "lapangan tennis"}},
}

// canonCategory menyeragamkan jenis usaha. Yang tidak dikenali disimpan apa
// adanya (rapi spasinya) dan masuk kelompok "Lainnya".
func canonCategory(v string) string {
	v = strings.Join(strings.Fields(v), " ")
	low := strings.ToLower(v)
	if low == "" {
		return ""
	}
	for _, g := range categoryGroups {
		for _, t := range g.Types {
			if strings.ToLower(t) == low {
				return t
			}
		}
	}
	for _, k := range categoryKeywords {
		for _, key := range k.Keys {
			if matchWord(low, key) {
				return k.Type
			}
		}
	}
	return v
}

// matchWord: kunci harus berada di awal kata, supaya "spa" tidak cocok dengan
// "workspace"; kunci pendek (≤4 huruf) harus satu kata utuh ("spa" ≠ "sparepart").
func matchWord(s, key string) bool {
	for from := 0; ; {
		i := strings.Index(s[from:], key)
		if i < 0 {
			return false
		}
		i += from
		end := i + len(key)
		startOK := i == 0 || !unicode.IsLetter(rune(s[i-1]))
		endOK := len(key) > 4 || end == len(s) || !unicode.IsLetter(rune(s[end]))
		if startOK && endOK {
			return true
		}
		from = i + 1
	}
}

// categoryGroupSQL = ekspresi kelompok untuk kolom business_category.
var categoryGroupSQL = func() string {
	var b strings.Builder
	b.WriteString("CASE WHEN l.business_category = '' THEN '" + groupEmpty + "'")
	for _, g := range categoryGroups {
		b.WriteString(" WHEN l.business_category IN ('" + strings.Join(g.Types, "','") + "') THEN '" + g.Name + "'")
	}
	b.WriteString(" ELSE '" + groupOther + "' END")
	return b.String()
}()

var cityAlias = map[string]string{
	"tanjung pinang": "Tanjungpinang",
	"batam city":     "Batam",
}

// canonCity: "kota batam", "BATAM", "Batam " → "Batam". Kabupaten dibedakan dari
// kota ("Kab. Bandung").
func canonCity(v string) string {
	low := strings.ToLower(strings.Join(strings.Fields(v), " "))
	if low == "" {
		return ""
	}
	prefix := ""
	for _, p := range []string{"kabupaten ", "kab. ", "kab "} {
		if rest, ok := strings.CutPrefix(low, p); ok {
			prefix, low = "Kab. ", rest
			break
		}
	}
	// "Kota Baru" / "Kota Agung" memang nama daerah.
	if rest, ok := strings.CutPrefix(low, "kota "); ok && prefix == "" && rest != "baru" && rest != "agung" {
		low = rest
	}
	if a, ok := cityAlias[low]; ok {
		return prefix + a
	}
	words := strings.Split(low, " ")
	for i, w := range words {
		if w == "dki" || w == "di" {
			words[i] = strings.ToUpper(w)
			continue
		}
		r := []rune(w)
		r[0] = unicode.ToUpper(r[0])
		words[i] = string(r)
	}
	return prefix + strings.Join(words, " ")
}
