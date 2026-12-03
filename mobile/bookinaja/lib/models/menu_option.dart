// Opsi bersama menu (varian hibrida Fase 1) — PARITAS frontend/src/lib/menu-options.ts.
// Grup opsi (mis. Wadah: Gelas +0 / Cup +2.750) berlaku per menu; harga final
// dihitung server, di app hanya utk tampilan keranjang.
import 'dart:convert';

class MenuOptionChoice {
  final String id;
  final String name;
  final int priceDelta;
  final bool isDefault;
  final bool isActive;
  // Efek stok (katalog admin): bahan dipotong per porsi bila dipilih.
  final List<ChoiceStock> stock;
  // Bahan pilihan ini habis (server) → tampil "Habis", tak bisa dipilih.
  final bool soldOut;

  const MenuOptionChoice({
    required this.id,
    required this.name,
    this.priceDelta = 0,
    this.isDefault = false,
    this.isActive = true,
    this.stock = const [],
    this.soldOut = false,
  });

  factory MenuOptionChoice.fromJson(Map<String, dynamic> j) => MenuOptionChoice(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        priceDelta: j['price_delta'] is num ? (j['price_delta'] as num).round() : int.tryParse('${j['price_delta']}') ?? 0,
        isDefault: j['is_default'] == true,
        isActive: j['is_active'] != false,
        soldOut: j['sold_out'] == true,
        stock: (j['stock'] is List ? j['stock'] as List : const [])
            .whereType<Map>()
            .map((e) => ChoiceStock.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
      );
}

/// Bahan yg dipotong per porsi pilihan (mis. Cup → 1 pcs cup 14oz).
class ChoiceStock {
  final String ingredientId;
  final String ingredientName;
  final double qty;
  final String unit;
  const ChoiceStock({required this.ingredientId, this.ingredientName = '', this.qty = 0, this.unit = ''});

  factory ChoiceStock.fromJson(Map<String, dynamic> j) => ChoiceStock(
        ingredientId: '${j['ingredient_id'] ?? ''}',
        ingredientName: '${j['ingredient_name'] ?? ''}',
        qty: j['qty'] is num ? (j['qty'] as num).toDouble() : double.tryParse('${j['qty']}') ?? 0,
        unit: '${j['unit'] ?? ''}',
      );
}

class MenuOptionGroup {
  final String id;
  final String name;
  final bool required;
  final int maxSelect; // 0 = tanpa batas
  final bool isActive;
  final List<MenuOptionChoice> choices;

  const MenuOptionGroup({
    required this.id,
    required this.name,
    this.required = false,
    this.maxSelect = 1,
    this.isActive = true,
    this.choices = const [],
  });

  bool get single => maxSelect == 1;

  factory MenuOptionGroup.fromJson(Map<String, dynamic> j) => MenuOptionGroup(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        required: j['required'] == true,
        maxSelect: j['max_select'] is num ? (j['max_select'] as num).toInt() : 1,
        isActive: j['is_active'] != false,
        choices: (j['choices'] is List ? j['choices'] as List : const [])
            .whereType<Map>()
            .map((e) => MenuOptionChoice.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
      );

  static List<MenuOptionGroup> listFrom(dynamic raw) => (raw is List ? raw : const [])
      .whereType<Map>()
      .map((e) => MenuOptionGroup.fromJson(Map<String, dynamic>.from(e)))
      .where((g) => g.id.isNotEmpty && g.choices.isNotEmpty)
      .toList();
}

/// Tautan grup ke menu / kategori (katalog admin).
class MenuOptionLink {
  final String groupId;
  final String? fnbItemId;
  final String? category;
  final bool exclude;
  const MenuOptionLink({required this.groupId, this.fnbItemId, this.category, this.exclude = false});

  factory MenuOptionLink.fromJson(Map<String, dynamic> j) {
    String? s(dynamic v) => v == null || '$v'.trim().isEmpty ? null : '$v';
    return MenuOptionLink(
      groupId: '${j['group_id'] ?? ''}',
      fnbItemId: s(j['fnb_item_id']),
      category: s(j['category']),
      exclude: j['exclude'] == true,
    );
  }
}

/// Katalog admin (GET /fnb/option-groups): semua grup + tautan.
class MenuOptionCatalog {
  final List<MenuOptionGroup> groups;
  final List<MenuOptionLink> links;
  const MenuOptionCatalog({this.groups = const [], this.links = const []});

  factory MenuOptionCatalog.fromJson(Map<String, dynamic> j) => MenuOptionCatalog(
        groups: (j['groups'] is List ? j['groups'] as List : const [])
            .whereType<Map>()
            .map((e) => MenuOptionGroup.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
        links: (j['links'] is List ? j['links'] as List : const [])
            .whereType<Map>()
            .map((e) => MenuOptionLink.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
      );

  /// Grup yg berlaku utk menu (sama dgn fnboption.applicable server).
  List<String> groupIdsForItem(String? itemId, String category) {
    String n(String? s) => (s ?? '').trim().toLowerCase();
    final out = <String>[];
    for (final g in groups) {
      final ls = links.where((l) => l.groupId == g.id);
      final direct = itemId != null && ls.any((l) => l.fnbItemId == itemId && !l.exclude);
      final excluded = itemId != null && ls.any((l) => l.fnbItemId == itemId && l.exclude);
      final byCat = ls.any((l) => l.category != null && n(l.category) == n(category));
      if (direct || (byCat && !excluded)) out.add(g.id);
    }
    return out;
  }
}

/// Pilihan awal: default di grup wajib (sama dgn fallback server).
List<String> defaultChoiceIds(List<MenuOptionGroup> groups) {
  final out = <String>[];
  for (final g in groups) {
    if (!g.required) continue;
    final defs = g.choices.where((c) => c.isDefault && !c.soldOut).map((c) => c.id).toList();
    out.addAll(g.single ? defs.take(1) : defs);
  }
  return out;
}

/// Validasi sisi klien (server memvalidasi ulang). null = valid.
String? validateChoices(List<MenuOptionGroup> groups, List<String> ids) {
  for (final g in groups) {
    final n = g.choices.where((c) => ids.contains(c.id)).length;
    if (g.required && n == 0) return 'Pilih ${g.name} dulu';
    if (g.maxSelect > 0 && n > g.maxSelect) return '${g.name} maksimal ${g.maxSelect} pilihan';
  }
  return null;
}

/// Label pilihan + total tambahan harga, urut sesuai grup.
({List<String> labels, int delta}) describeChoices(List<MenuOptionGroup> groups, List<String> ids) {
  final labels = <String>[];
  var delta = 0;
  for (final g in groups) {
    for (final c in g.choices) {
      if (!ids.contains(c.id)) continue;
      labels.add(c.name);
      delta += c.priceDelta;
    }
  }
  return (labels: labels, delta: delta);
}

/// Kunci keranjang: menu + kombinasi pilihan → baris terpisah per kombinasi.
String cartKey(String itemId, [List<String> choiceIds = const []]) {
  if (choiceIds.isEmpty) return itemId;
  final sorted = [...choiceIds]..sort();
  return '$itemId|${sorted.join(',')}';
}

/// Kebalikan [cartKey].
({String id, List<String> choiceIds}) parseCartKey(String key) {
  final i = key.indexOf('|');
  if (i < 0) return (id: key, choiceIds: const <String>[]);
  return (id: key.substring(0, i), choiceIds: key.substring(i + 1).split(',').where((s) => s.isNotEmpty).toList());
}

/// Opsi tersimpan di metadata baris order → id pilihan (utk ubah baris).
List<String> choiceIdsFromMetadata(dynamic metadata) {
  var m = metadata;
  if (m is String) {
    try {
      m = jsonDecode(m);
    } catch (_) {
      return const [];
    }
  }
  final opts = m is Map ? m['options'] : null;
  if (opts is! List) return const [];
  return opts.whereType<Map>().map((o) => '${o['choice_id'] ?? ''}').where((s) => s.isNotEmpty).toList();
}

/// Opsi tersimpan di metadata baris order → label ("Cup").
List<String> optionLabelsFromMetadata(dynamic metadata) {
  var m = metadata;
  if (m is String) {
    try {
      m = jsonDecode(m);
    } catch (_) {
      return const [];
    }
  }
  final opts = m is Map ? m['options'] : null;
  if (opts is! List) return const [];
  return opts
      .whereType<Map>()
      .map((o) {
        final name = '${o['choice'] ?? ''}';
        final d = o['price_delta'];
        final delta = d is num ? d.round() : (num.tryParse('$d') ?? 0).round();
        return name.isEmpty ? '' : choiceLabel(name, delta);
      })
      .where((s) => s.isNotEmpty)
      .toList();
}

/// Label pilihan berharga utk nota: "Cup (+2.750)"; gratis → nama saja.
String choiceLabel(String name, int delta) {
  if (delta <= 0) return name;
  final s = delta.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.');
  return '$name (+$s)';
}

/// Pecah label opsi ([choiceLabel]: "Cup (+2.750)") → pilihan gratis &
/// berbayar. Dipakai keranjang & nota supaya tambahan harga tampil terpisah.
({List<String> free, List<({String name, int delta})> paid}) splitOptionLabels(List<String> labels) {
  final free = <String>[];
  final paid = <({String name, int delta})>[];
  final re = RegExp(r'^(.*) \(\+([\d.]+)\)$');
  for (final l in labels) {
    final m = re.firstMatch(l);
    final d = m == null ? 0 : int.tryParse(m.group(2)!.replaceAll('.', '')) ?? 0;
    if (m != null && d > 0) {
      paid.add((name: m.group(1)!, delta: d));
    } else {
      free.add(l);
    }
  }
  return (free: free, paid: paid);
}

/// Baris nota utk satu item ber-opsi (lebar monospace):
///   Black peach 250ml
///     1 x Rp32.000          Rp32.000
///     + Whipped Cream        Rp5.000
///     Panas, Gelas
/// Tanpa opsi berbayar → format lama (nama + total, "q x harga" bila q>1).
List<String> receiptItemRows({
  required String name,
  required int qty,
  required int subtotal,
  required List<String> options,
  required int width,
  required String Function(String label, int value) row,
  required String Function(String v, int max) clip,
}) {
  final q = qty <= 0 ? 1 : qty;
  final sp = splitOptionLabels(options);
  final freeLine = sp.free.isEmpty ? null : clip('  ${sp.free.join(', ')}', width);
  final unit = (subtotal / q).round();
  if (sp.paid.isEmpty) {
    return [
      row(clip(name, width - 12), subtotal),
      ?freeLine,
      if (q > 1) '  $q x Rp${_thousands(unit)}',
    ];
  }
  final extra = sp.paid.fold<int>(0, (a, p) => a + p.delta);
  final base = unit - extra;
  return [
    clip(name, width),
    row('  $q x Rp${_thousands(base)}', base * q),
    for (final p in sp.paid) row(clip('  + ${p.name}', width - 12), p.delta * q),
    ?freeLine,
  ];
}

String _thousands(int v) =>
    v.toString().replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]}.');

String formatDelta(int v) {
  if (v <= 0) return '';
  final s = v.toString().replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]}.');
  return '+Rp$s';
}

/// Varian per menu (Fase 3) — paritas MenuVariant web. Varian = item sendiri
/// (harga/stok/resep sendiri); menu induk = varian default.
class MenuVariant {
  final String id;
  final String name; // label, mis. "1L"
  final String itemName; // nama baris, mis. "BW CLASSIC 1L"
  final int price;
  final bool isAvailable;
  final bool isDefault;
  final bool trackStock;
  final double stockQty;
  final double? lowStockThreshold;
  final String unit;
  final bool hasRecipe;
  final double recipePortions;
  /// Harga khusus opsi khusus varian ini (choice_id → delta).
  final Map<String, int> optionOverrides;

  const MenuVariant({
    required this.id,
    required this.name,
    required this.itemName,
    required this.price,
    this.isAvailable = true,
    this.isDefault = false,
    this.trackStock = false,
    this.stockQty = 0,
    this.lowStockThreshold,
    this.unit = 'pcs',
    this.hasRecipe = false,
    this.recipePortions = -1,
    this.optionOverrides = const {},
  });

  factory MenuVariant.fromJson(Map<String, dynamic> j) {
    double d(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    return MenuVariant(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? ''}',
      itemName: '${j['item_name'] ?? j['name'] ?? ''}',
      price: d(j['price']).round(),
      isAvailable: j['is_available'] != false,
      isDefault: j['is_default'] == true,
      trackStock: j['track_stock'] == true,
      stockQty: d(j['stock_qty']),
      lowStockThreshold: j['low_stock_threshold'] == null ? null : d(j['low_stock_threshold']),
      unit: '${j['unit'] ?? 'pcs'}'.isEmpty ? 'pcs' : '${j['unit'] ?? 'pcs'}',
      hasRecipe: j['has_recipe'] == true,
      recipePortions: j['recipe_portions'] == null ? -1 : d(j['recipe_portions']),
      optionOverrides: j['option_overrides'] is Map
          ? {for (final e in (j['option_overrides'] as Map).entries) '${e.key}': d(e.value).round()}
          : const {},
    );
  }

  static List<MenuVariant> listFrom(dynamic raw) => (raw is List ? raw : const [])
      .whereType<Map>()
      .map((e) => MenuVariant.fromJson(Map<String, dynamic>.from(e)))
      .where((v) => v.id.isNotEmpty)
      .toList();
}

/// Varian yg bisa dipilih (tersedia); kosong = menu tanpa varian.
/// Varian sedang tak bisa dijual (nonaktif / stok atau bahan resep habis).
bool variantSoldOut(MenuVariant v) =>
    !v.isAvailable || (v.trackStock && !v.hasRecipe && v.stockQty <= 0) || (v.hasRecipe && v.recipePortions == 0);

List<MenuVariant> sellableVariants(List<MenuVariant> vs) =>
    vs.length >= 2 ? vs.where((v) => v.isAvailable).toList() : const [];

/// "Rp20.000" / "Rp20.000–125.000" utk kartu menu ber-varian.
String priceRangeLabel(int base, List<MenuVariant> vs, String Function(int) fmt) {
  final list = sellableVariants(vs);
  if (list.length < 2) return 'Rp${fmt(base)}';
  final prices = list.map((v) => v.price).toList()..sort();
  return prices.first == prices.last ? 'Rp${fmt(prices.first)}' : 'Rp${fmt(prices.first)}–${fmt(prices.last)}';
}
