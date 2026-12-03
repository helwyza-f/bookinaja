import '../utils/fnb_category.dart';
import 'menu_option.dart';

/// Item menu F&B milik tenant. Cermin tabel `fnb_items` di backend.
/// Endpoint: /admin/fnb (GET/POST/PUT/DELETE).
class FnbItem {
  final String id;
  final String name;
  final String description;
  final int price; // rupiah bulat
  final String category;
  final String? imageUrl;
  final bool isAvailable; // Ready / Habis

  // Inventory (stok). stockQty read-only (dikelola ledger); sisanya konfigurasi.
  final String kind; // food|drink|retail|service|other
  final String? sku;
  final String unit; // pcs|porsi|botol|...
  final bool trackStock;
  final double stockQty;
  final double? lowStockThreshold;
  final int costPrice;
  // Resep/BOM (Fase 2). hasRecipe=true → menu olahan; stok dihitung dari bahan
  // baku (recipePortions = "cukup N porsi"), item tak melacak stok sendiri.
  final bool hasRecipe;
  final double recipePortions;
  // Nama grup opsi yg berlaku (overlay server) — ringkasan di daftar menu.
  final List<String> optionGroupNames;
  // Grup opsi lengkap (utk pemilih di pesan-di-meja pelanggan).
  final List<MenuOptionGroup> optionGroups;
  // Varian (Fase 3) + parentId bila item ini baris varian di keranjang.
  final List<MenuVariant> variants;
  final String? parentId;

  const FnbItem({
    required this.id,
    this.name = '',
    this.description = '',
    this.price = 0,
    this.category = '',
    this.imageUrl,
    this.isAvailable = true,
    this.kind = 'other',
    this.sku,
    this.unit = 'pcs',
    this.trackStock = false,
    this.stockQty = 0,
    this.lowStockThreshold,
    this.costPrice = 0,
    this.hasRecipe = false,
    this.recipePortions = -1,
    this.optionGroupNames = const [],
    this.optionGroups = const [],
    this.variants = const [],
    this.parentId,
  });

  bool get hasVariants => sellableVariants(variants).isNotEmpty;

  /// Item tiruan utk varian terpilih (pesan di meja).
  FnbItem asVariant(String variantId) {
    if (variantId == id) return this;
    final v = variants.where((x) => x.id == variantId).firstOrNull;
    if (v == null || v.id == id) return this;
    return FnbItem(
      id: v.id,
      name: v.itemName,
      price: v.price,
      category: category,
      imageUrl: imageUrl,
      isAvailable: v.isAvailable,
      optionGroups: optionGroups,
      parentId: id,
    );
  }

  /// Kategori tampilan ternormalisasi (Bahasa Indonesia, Title Case).
  String get categoryLabel => normalizeFnbCategory(category);

  factory FnbItem.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    double numv(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    final img = j['image_url'];
    final imgStr = img == null ? null : '$img';
    final skuRaw = j['sku'] == null ? null : '${j['sku']}'.trim();
    return FnbItem(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? ''}',
      description: '${j['description'] ?? ''}',
      price: money(j['price']),
      category: '${j['category'] ?? ''}',
      imageUrl: (imgStr == null || imgStr.isEmpty) ? null : imgStr,
      isAvailable: j['is_available'] == null ? true : j['is_available'] == true,
      kind: '${j['kind'] ?? 'other'}'.isEmpty ? 'other' : '${j['kind'] ?? 'other'}',
      sku: (skuRaw == null || skuRaw.isEmpty) ? null : skuRaw,
      unit: '${j['unit'] ?? 'pcs'}'.isEmpty ? 'pcs' : '${j['unit'] ?? 'pcs'}',
      trackStock: j['track_stock'] == true,
      stockQty: numv(j['stock_qty']),
      lowStockThreshold: j['low_stock_threshold'] == null ? null : numv(j['low_stock_threshold']),
      costPrice: money(j['cost_price']),
      hasRecipe: j['has_recipe'] == true,
      recipePortions: j['recipe_portions'] == null ? -1 : numv(j['recipe_portions']),
      optionGroupNames: (j['option_groups'] is List ? j['option_groups'] as List : const [])
          .whereType<Map>()
          .map((g) => '${g['name'] ?? ''}')
          .where((n) => n.isNotEmpty)
          .toList(),
      optionGroups: MenuOptionGroup.listFrom(j['option_groups']),
      variants: MenuVariant.listFrom(j['variants']),
    );
  }

  /// Payload untuk Create/Update (UpsertItemReq di backend).
  Map<String, dynamic> toInput() => {
        'name': name,
        'description': description,
        'price': price,
        'category': category,
        'image_url': imageUrl,
        'is_available': isAvailable,
        'kind': kind,
        'sku': sku,
        'unit': unit,
        'track_stock': trackStock,
        'low_stock_threshold': lowStockThreshold,
        'cost_price': costPrice,
      };

  FnbItem copyWith({
    String? id,
    String? name,
    String? description,
    int? price,
    String? category,
    String? imageUrl,
    bool? isAvailable,
    String? kind,
    String? sku,
    String? unit,
    bool? trackStock,
    double? stockQty,
    double? lowStockThreshold,
    int? costPrice,
    bool clearThreshold = false,
  }) {
    return FnbItem(
      id: id ?? this.id,
      name: name ?? this.name,
      description: description ?? this.description,
      price: price ?? this.price,
      category: category ?? this.category,
      imageUrl: imageUrl ?? this.imageUrl,
      isAvailable: isAvailable ?? this.isAvailable,
      kind: kind ?? this.kind,
      sku: sku ?? this.sku,
      unit: unit ?? this.unit,
      trackStock: trackStock ?? this.trackStock,
      stockQty: stockQty ?? this.stockQty,
      lowStockThreshold: clearThreshold ? null : (lowStockThreshold ?? this.lowStockThreshold),
      costPrice: costPrice ?? this.costPrice,
      hasRecipe: hasRecipe,
      recipePortions: recipePortions,
      optionGroupNames: optionGroupNames,
      optionGroups: optionGroups,
      variants: variants,
      parentId: parentId,
    );
  }
}
