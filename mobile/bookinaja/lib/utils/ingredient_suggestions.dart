/// Saran bahan baku per kategori usaha untuk wizard setup stok — PARITAS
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
