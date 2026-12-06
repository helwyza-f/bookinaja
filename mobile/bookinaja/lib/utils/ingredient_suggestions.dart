/// Saran bahan baku per kategori usaha untuk wizard setup stok - PARITAS
/// `ingredientSuggestions` di web (frontend/src/lib/inventory.ts).
typedef IngredientSuggestion = ({String name, String unit});

const _cafe = <IngredientSuggestion>[
  (name: 'Biji kopi', unit: 'g'),
  (name: 'Susu fresh', unit: 'ml'),
  (name: 'Gula aren', unit: 'ml'),
  (name: 'Sirup vanilla', unit: 'ml'),
  (name: 'Bubuk coklat', unit: 'g'),
  (name: 'Bubuk matcha', unit: 'g'),
  (name: 'Bubuk taro', unit: 'g'),
  (name: 'Krimer', unit: 'g'),
  (name: 'Es batu', unit: 'g'),
  (name: 'Cup', unit: 'pcs'),
  (name: 'Tutup cup', unit: 'pcs'),
  (name: 'Sedotan', unit: 'pcs'),
  (name: 'Botol 1L', unit: 'pcs'),
];

const _resto = <IngredientSuggestion>[
  (name: 'Beras', unit: 'g'),
  (name: 'Minyak goreng', unit: 'ml'),
  (name: 'Telur', unit: 'pcs'),
  (name: 'Ayam', unit: 'g'),
  (name: 'Bawang merah', unit: 'g'),
  (name: 'Bawang putih', unit: 'g'),
  (name: 'Cabai', unit: 'g'),
  (name: 'Gula pasir', unit: 'g'),
  (name: 'Garam', unit: 'g'),
  (name: 'Kentang beku', unit: 'g'),
  (name: 'Saus sambal', unit: 'ml'),
  (name: 'Box makanan', unit: 'pcs'),
];

const _generic = <IngredientSuggestion>[
  (name: 'Gula pasir', unit: 'g'),
  (name: 'Susu', unit: 'ml'),
  (name: 'Minyak goreng', unit: 'ml'),
  (name: 'Telur', unit: 'pcs'),
  (name: 'Cup', unit: 'pcs'),
  (name: 'Kemasan', unit: 'pcs'),
];

List<IngredientSuggestion> ingredientSuggestions(String category) {
  final c = category.toLowerCase();
  if (RegExp(r'(cafe|coffee|kopi|kafe|bar|tea|teh|boba|minuman)').hasMatch(c)) return _cafe;
  if (RegExp(r'(resto|restaurant|warung|makan|food|kuliner|bakery|catering)').hasMatch(c)) return _resto;
  return _generic;
}

// Kata di nama menu → kata kunci bahan yg biasanya dipakai. Dipakai wizard
// langkah 2 utk menaruh menu yang cocok dgn bahan tersimpan di atas.
const _menuHints = <String, List<String>>{
  'kopi': ['kopi', 'coffee', 'espresso', 'americano', 'latte', 'cappuccino', 'mocha', 'macchiato', 'flat white', 'long black', 'affogato'],
  'susu': ['latte', 'susu', 'milk', 'cappuccino', 'flat white', 'mocha', 'macchiato', 'matcha', 'taro', 'coklat', 'chocolate'],
  'gula aren': ['aren', 'palm', 'kopi susu'],
  'vanilla': ['vanilla', 'vanila'],
  'coklat': ['coklat', 'cokelat', 'chocolate', 'choco', 'mocha'],
  'matcha': ['matcha', 'green tea'],
  'taro': ['taro'],
  'krimer': ['krimer', 'creamer'],
  'teh': ['tea', 'teh', 'peach', 'lychee', 'lemon tea'],
  'beras': ['nasi', 'rice'],
  'ayam': ['ayam', 'chicken'],
  'telur': ['telur', 'egg'],
  'kentang': ['kentang', 'fries', 'potato'],
};

/// Nama bahan (dari [ingredients]) yg kemungkinan dipakai menu [menuName].
List<String> matchedIngredients(String menuName, List<String> ingredients) {
  final m = menuName.toLowerCase();
  final out = <String>[];
  for (final ing in ingredients) {
    final i = ing.toLowerCase();
    var hit = false;
    for (final e in _menuHints.entries) {
      if (i.contains(e.key) && e.value.any(m.contains)) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      hit = i.split(RegExp(r'\s+')).where((w) => w.length >= 4).any(m.contains);
    }
    if (hit) out.add(ing);
  }
  return out;
}

// ---- Saran takaran per porsi (perkiraan umum) - paritas web `suggestedDose`.
final _doseHints = <(RegExp, Map<String, double>)>[
  (RegExp(r'kopi|espresso|coffee', caseSensitive: false), {'g': 18}),
  (RegExp(r'susu|milk', caseSensitive: false), {'ml': 150}),
  (RegExp(r'krimer|creamer', caseSensitive: false), {'g': 15}),
  (RegExp(r'gula aren|palm', caseSensitive: false), {'ml': 20, 'g': 20}),
  (RegExp(r'sirup|syrup', caseSensitive: false), {'ml': 15}),
  (RegExp(r'matcha|taro|coklat|cokelat|chocolate|bubuk', caseSensitive: false), {'g': 25}),
  (RegExp(r'es batu|ice', caseSensitive: false), {'g': 150}),
  (RegExp(r'gula', caseSensitive: false), {'g': 10, 'ml': 10}),
  (RegExp(r'teh|tea', caseSensitive: false), {'g': 5}),
  (RegExp(r'beras|nasi', caseSensitive: false), {'g': 100}),
  (RegExp(r'minyak', caseSensitive: false), {'ml': 15}),
  (RegExp(r'telur|egg|cup|gelas|tutup|sedotan|box|kemasan|paper bag', caseSensitive: false), {'pcs': 1}),
];

double? suggestedDose(String name, String unit) {
  for (final (re, by) in _doseHints) {
    if (re.hasMatch(name) && by[unit] != null) return by[unit];
  }
  return null;
}

/// Bahan kemasan (cup, sedotan, box…) - sering lupa dimasukkan ke resep.
final packagingRe = RegExp(r'\b(cup|gelas|tutup|sedotan|straw|box|kemasan|paper bag|kantong|plastik|lid)\b',
    caseSensitive: false);
