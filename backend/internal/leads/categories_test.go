package leads

import "testing"

func TestCanonCategory(t *testing.T) {
	cases := map[string]string{
		"padel":                    "Padel",
		" Cafe /  Coffee Shop ":    "Cafe / Coffee Shop",
		"Kedai Kopi":               "Cafe / Coffee Shop",
		"Restoran Padang":          "Restaurant",
		"Lapangan Bulu Tangkis":    "Badminton",
		"Studio Foto":              "Photo Studio",
		"Salon Kecantikan":         "Beauty / Salon",
		"Tukang cukur":             "Barbershop",
		"Day Spa":                  "Spa / Massage",
		"Coworking Space":          "Coworking / Rental Space",
		"Toko Sparepart":           "Toko Sparepart",
		"Workspace":                "Workspace",
		"Persewaan Mobil":          "Persewaan Mobil",
		"":                         "",
		"Coworking / Rental Space": "Coworking / Rental Space",
	}
	for in, want := range cases {
		if got := canonCategory(in); got != want {
			t.Errorf("%q: dapat %q, mau %q", in, got, want)
		}
	}
	// Jenis baku tidak boleh berubah saat dinormalkan ulang.
	for _, g := range categoryGroups {
		for _, typ := range g.Types {
			if canonCategory(typ) != typ {
				t.Errorf("%q berubah", typ)
			}
		}
	}
}

func TestCanonCity(t *testing.T) {
	cases := map[string]string{
		"batam": "Batam", "Kota Batam": "Batam", " BATAM ": "Batam",
		"Tanjung Pinang": "Tanjungpinang", "tanjungpinang": "Tanjungpinang",
		"jakarta selatan": "Jakarta Selatan", "Kabupaten Bandung": "Kab. Bandung", "Kab. Bandung": "Kab. Bandung",
		"Kota Baru": "Kota Baru", "": "",
	}
	for in, want := range cases {
		if got := canonCity(in); got != want {
			t.Errorf("%q: dapat %q, mau %q", in, got, want)
		}
	}
}
