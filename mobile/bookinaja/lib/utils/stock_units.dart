// Konversi satuan stok (mirror backend internal/inventory/units.go).
// Stok bahan disimpan dalam satuan DASAR keluarga: berat=g, volume=ml, hitung=pcs.

const _unitFactor = <String, double>{
  // Berat (dasar: gram). 'ons' = 100 g (konvensi Indonesia).
  'mg': 0.001,
  'g': 1, 'gr': 1, 'gram': 1,
  'ons': 100,
  'kg': 1000,
  // Volume (dasar: ml). sdt = sendok teh (5 ml), sdm = sendok makan (15 ml).
  'ml': 1,
  'sdt': 5,
  'sdm': 15,
  'cup': 240,
  'l': 1000, 'liter': 1000,
  // Hitungan (dasar: pcs). lusin = 12.
  'pcs': 1, 'porsi': 1, 'buah': 1, 'butir': 1, 'biji': 1,
  'lusin': 12,
  // Kemasan tanpa konversi tetap ke pcs → keluarga sendiri (faktor 1).
  'lembar': 1, 'sachet': 1, 'pack': 1, 'renceng': 1,
};

// Daftar satuan per keluarga untuk dropdown (urut kecil → besar). Satuan
// kemasan (lembar/sachet/pack/renceng) berdiri sebagai keluarga tunggal.
const _unitFamilies = <String, List<String>>{
  'g': ['mg', 'g', 'ons', 'kg'],
  'ml': ['ml', 'sdt', 'sdm', 'cup', 'l'],
  'pcs': ['pcs', 'buah', 'butir', 'biji', 'porsi', 'lusin'],
  'lembar': ['lembar'],
  'sachet': ['sachet'],
  'pack': ['pack'],
  'renceng': ['renceng'],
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

String _fmtConv(double n) {
  final r = (n * 100).roundToDouble() / 100;
  final s = r == r.roundToDouble() ? r.toStringAsFixed(0) : r.toString();
  return s.replaceAll('.', ',');
}

/// Label opsi satuan + nilainya dlm satuan bahan, mis. "sdm (15 ml)".
/// Paritas web `unitOptionLabel`.
String unitOptionLabel(String u, String ingredientUnit) {
  if (u == ingredientUnit.trim().toLowerCase()) return u;
  return '$u (${_fmtConv(unitFactor(u) / unitFactor(ingredientUnit))} $ingredientUnit)';
}

/// "= 30 ml" — takaran dikonversi ke satuan bahan; null bila sama/kosong.
String? conversionHint(double qty, String u, String ingredientUnit) {
  if (qty <= 0 || u == ingredientUnit.trim().toLowerCase()) return null;
  return '= ${_fmtConv(qty * unitFactor(u) / unitFactor(ingredientUnit))} $ingredientUnit';
}
