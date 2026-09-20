package inventory

import (
	"fmt"
	"strings"
)

// Konversi satuan sederhana per-keluarga (baked-in, bukan per tenant).
// Stok bahan disimpan dalam satuan DASAR keluarga: berat=g, volume=ml, hitung=pcs.
// Konversi lintas-keluarga ditolak. Satuan tak dikenal diperlakukan sebagai
// keluarga tunggal atas dirinya sendiri (faktor 1) — aman, tak memblokir data lama.

type unitDef struct {
	base   string
	factor float64 // 1 unit = factor * base
}

var unitTable = map[string]unitDef{
	// berat (base gram)
	"g":    {"g", 1},
	"gr":   {"g", 1},
	"gram": {"g", 1},
	"kg":   {"g", 1000},
	// volume (base ml)
	"ml":    {"ml", 1},
	"l":     {"ml", 1000},
	"liter": {"ml", 1000},
	// hitung (base pcs)
	"pcs":   {"pcs", 1},
	"porsi": {"pcs", 1},
	"buah":  {"pcs", 1},
}

// normUnit menormalkan penulisan satuan (lower + trim).
func normUnit(u string) string { return strings.ToLower(strings.TrimSpace(u)) }

// unitInfo mengembalikan definisi satuan; untuk satuan tak dikenal, keluarga =
// satuan itu sendiri dengan faktor 1.
func unitInfo(u string) unitDef {
	n := normUnit(u)
	if d, ok := unitTable[n]; ok {
		return d
	}
	return unitDef{base: n, factor: 1}
}

// baseUnitOf mengembalikan satuan dasar dari keluarga satuan tsb.
func baseUnitOf(u string) string { return unitInfo(u).base }

// ConvertToBase (ekspor) — dipakai modul lain (mis. fnb catalog overlay).
func ConvertToBase(qty float64, fromUnit string) float64 { return convertToBase(qty, fromUnit) }

// sameFamily = benar bila kedua satuan berada di keluarga yang sama.
func sameFamily(a, b string) bool { return unitInfo(a).base == unitInfo(b).base }

// convertToBase mengubah (qty, fromUnit) ke satuan dasar keluarganya.
func convertToBase(qty float64, fromUnit string) float64 {
	return qty * unitInfo(fromUnit).factor
}

// convert mengubah qty dari fromUnit ke toUnit bila se-keluarga; error bila beda
// keluarga (mis. gram ke ml).
func convert(qty float64, fromUnit, toUnit string) (float64, error) {
	from := unitInfo(fromUnit)
	to := unitInfo(toUnit)
	if from.base != to.base {
		return 0, fmt.Errorf("satuan %q tidak sekeluarga dengan %q", fromUnit, toUnit)
	}
	// qty*fromFactor = base; base/toFactor = qty target.
	return qty * from.factor / to.factor, nil
}
