// Konversi satuan stok (mirror backend internal/inventory/units.go).
// Stok bahan disimpan dalam satuan DASAR keluarga: berat=g, volume=ml, hitung=pcs.

const _unitFactor = <String, double>{
  'g': 1, 'gr': 1, 'gram': 1, 'kg': 1000,
  'ml': 1, 'l': 1000, 'liter': 1000,
  'pcs': 1, 'porsi': 1, 'buah': 1,
};

const _unitFamilies = <String, List<String>>{
  'g': ['g', 'kg'],
  'ml': ['ml', 'l'],
  'pcs': ['pcs', 'porsi', 'buah'],
};

double unitFactor(String unit) => _unitFactor[unit.trim().toLowerCase()] ?? 1;

/// Satuan dasar dari keluarga satuan (mis. 'kg' → 'g'). Satuan tak dikenal
/// mengembalikan dirinya sendiri (mirror backend baseUnitOf).
String baseUnitOf(String unit) {
  final u = unit.trim().toLowerCase();
  for (final e in _unitFamilies.entries) {
    if (e.value.contains(u)) return e.key;
  }
  return u;
}

/// Konversi qty ke satuan dasar keluarganya (mis. 1 kg → 1000 g).
double toBaseUnit(double qty, String unit) => qty * unitFactor(unit);

/// Daftar satuan se-keluarga untuk dropdown (mis. 'g' → ['g','kg']).
List<String> unitsInFamily(String baseUnit) {
  final u = baseUnit.trim().toLowerCase();
  for (final fam in _unitFamilies.values) {
    if (fam.contains(u)) return fam;
  }
  return [u];
}
