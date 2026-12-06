import '../utils/fnb_category.dart';
import 'menu_option.dart';

class MenuItem {
  final String id;
  final String name;
  final String category;
  final int price;
  final bool available;
  final String imageUrl;
  // Inventory (opsional; dari /fnb). trackStock=false → item tak dilacak.
  final bool trackStock;
  final double stockQty;
  final String unit;
  final double? lowStockThreshold;
  // Resep/BOM (Fase 2). hasRecipe=true → stok item diabaikan; ketersediaan dari
  // bahan baku (recipePortions = "cukup untuk N porsi", -1 = n/a).
  final bool hasRecipe;
  final double recipePortions;
  // Grup opsi yg berlaku (Wadah: Gelas/Cup …) - paritas CatalogItem.optionGroups web.
  final List<MenuOptionGroup> optionGroups;
  // Varian (Fase 3): ≥2 termasuk menu ini. parentId = induk bila item ini varian.
  final List<MenuVariant> variants;
  final String? parentId;

  const MenuItem({
    required this.id,
    required this.name,
    required this.category,
    required this.price,
    this.available = true,
    this.imageUrl = '',
    this.trackStock = false,
    this.stockQty = 0,
    this.unit = 'pcs',
    this.lowStockThreshold,
    this.hasRecipe = false,
    this.recipePortions = -1,
    this.optionGroups = const [],
    this.variants = const [],
    this.parentId,
  });

  bool get hasOptions => optionGroups.isNotEmpty;
  bool get hasVariants => sellableVariants(variants).isNotEmpty;

  /// Item tiruan utk varian terpilih (harga & stok varian, opsi ikut induk).
  MenuItem asVariant(String variantId) {
    if (variantId == id) return this;
    final v = variants.firstWhere((x) => x.id == variantId, orElse: () => variants.first);
    if (v.id == id) return this;
    return MenuItem(
      id: v.id,
      name: v.itemName,
      category: category,
      price: v.price,
      available: v.isAvailable,
      imageUrl: imageUrl,
      trackStock: v.trackStock,
      stockQty: v.stockQty,
      unit: v.unit,
      lowStockThreshold: v.lowStockThreshold,
      hasRecipe: v.hasRecipe,
      recipePortions: v.recipePortions,
      optionGroups: v.optionOverrides.isEmpty ? optionGroups : _withOverrides(optionGroups, v.optionOverrides),
      parentId: id,
    );
  }

  /// Grup opsi dgn harga khusus varian (choice_id → delta) diterapkan.
  static List<MenuOptionGroup> _withOverrides(List<MenuOptionGroup> gs, Map<String, int> ov) => [
        for (final g in gs)
          MenuOptionGroup(
            id: g.id,
            name: g.name,
            required: g.required,
            maxSelect: g.maxSelect,
            isActive: g.isActive,
            choices: [
              for (final c in g.choices)
                MenuOptionChoice(
                  id: c.id,
                  name: c.name,
                  priceDelta: ov[c.id] ?? c.priceDelta,
                  isDefault: c.isDefault,
                  isActive: c.isActive,
                  stock: c.stock,
                  soldOut: c.soldOut,
                ),
            ],
          ),
      ];

  bool get hasImage => imageUrl.trim().isNotEmpty;

  /// Kategori ternormalisasi (Bahasa Indonesia, Title Case) untuk tampilan.
  String get categoryLabel => normalizeFnbCategory(category);

  /// Status stok turunan: untracked | ok | low | out.
  /// Item ber-resep → status dihitung dari porsi bahan (recipePortions).
  String get stockStatus {
    if (hasRecipe) {
      if (recipePortions < 0) return 'untracked';
      if (recipePortions <= 0) return 'out';
      if (lowStockThreshold != null && recipePortions <= lowStockThreshold!) return 'low';
      return 'ok';
    }
    if (!trackStock) return 'untracked';
    if (stockQty <= 0) return 'out';
    if (lowStockThreshold != null && stockQty <= lowStockThreshold!) return 'low';
    return 'ok';
  }

  /// Label qty ringkas (buang desimal bila bulat). Item ber-resep → "N porsi".
  String get qtyLabel {
    if (hasRecipe) {
      final p = recipePortions < 0 ? 0 : recipePortions;
      return '${p.toStringAsFixed(0)} porsi';
    }
    final q = stockQty;
    final s = q == q.roundToDouble() ? q.toStringAsFixed(0) : q.toStringAsFixed(2);
    return '$s $unit';
  }

  factory MenuItem.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    double numv(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    return MenuItem(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? j['title'] ?? '-'}',
      category: '${j['category'] ?? j['category_name'] ?? 'Lainnya'}',
      price: money(j['price'] ?? j['unit_price']),
      available: j['available'] ?? j['is_available'] ?? true,
      imageUrl: '${j['image_url'] ?? j['image'] ?? ''}'.trim() == 'null' ? '' : '${j['image_url'] ?? j['image'] ?? ''}'.trim(),
      trackStock: j['track_stock'] == true,
      stockQty: numv(j['stock_qty']),
      unit: '${j['unit'] ?? 'pcs'}'.isEmpty ? 'pcs' : '${j['unit'] ?? 'pcs'}',
      lowStockThreshold: j['low_stock_threshold'] == null ? null : numv(j['low_stock_threshold']),
      hasRecipe: j['has_recipe'] == true,
      recipePortions: j['recipe_portions'] == null ? -1 : numv(j['recipe_portions']),
      optionGroups: MenuOptionGroup.listFrom(j['option_groups']),
      variants: MenuVariant.listFrom(j['variants']),
    );
  }
}

/// Baris keranjang kasir.
class CartLine {
  final MenuItem item;
  int qty;
  // Pilihan opsi (id) & labelnya; unitPrice = harga menu + tambahan opsi.
  final List<String> choiceIds;
  final List<String> options;
  final int unitPrice;
  CartLine(this.item, [this.qty = 1, this.choiceIds = const [], this.options = const [], int? unitPrice])
      : unitPrice = unitPrice ?? item.price;

  /// Baris dgn pilihan opsi tertentu.
  factory CartLine.withOptions(MenuItem item, List<String> choiceIds, [int qty = 1]) {
    final d = describeChoices(item.optionGroups, choiceIds);
    return CartLine(item, qty, List.unmodifiable(choiceIds), d.labels, item.price + d.delta);
  }

  String get key => cartKey(item.id, choiceIds);
  int get subtotal => unitPrice * qty;
}
