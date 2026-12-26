import '../utils/biz_time.dart';

// Model modul Inventory (stok) & stock opname - sisi tenant.

int _int(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
double _num(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
String _str(dynamic v) => v == null ? '' : '$v';
DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.biz;

/// Setelan modul per tenant (opt-in).
class InventorySettings {
  final bool enabled;
  final bool allowNegative;
  final bool autoOutOfStock;

  const InventorySettings({
    this.enabled = false,
    this.allowNegative = false,
    this.autoOutOfStock = false,
  });

  factory InventorySettings.fromJson(Map<String, dynamic> j) => InventorySettings(
        enabled: j['inventory_enabled'] == true,
        allowNegative: j['inventory_allow_negative'] == true,
        autoOutOfStock: j['inventory_auto_out_of_stock'] == true,
      );

  Map<String, dynamic> toJson() => {
        'inventory_enabled': enabled,
        'inventory_allow_negative': allowNegative,
        'inventory_auto_out_of_stock': autoOutOfStock,
      };

  InventorySettings copyWith({bool? enabled, bool? allowNegative, bool? autoOutOfStock}) =>
      InventorySettings(
        enabled: enabled ?? this.enabled,
        allowNegative: allowNegative ?? this.allowNegative,
        autoOutOfStock: autoOutOfStock ?? this.autoOutOfStock,
      );
}

/// Item katalog + info stok. status: untracked|ok|low|out.
class InventoryItem {
  final String id;
  final String name;
  final String category;
  final String kind;
  final String? sku;
  final String unit;
  final bool trackStock;
  final double stockQty;
  final double? lowStockThreshold;
  final double costPrice; // per satuan dasar - bisa pecahan (Rp0,24/ml)
  /// Harga jual & dijual-tidaknya - untuk modal & untung per menu.
  final double price;
  final bool isSellable;
  /// Satuan beli terakhir (mis. "kg" ×1000); '' = belum pernah dipilih.
  final String purchaseUnit;
  final double purchaseFactor;
  final bool isAvailable;
  /// Pernah ada mutasi stok. false = baru dilacak & belum pernah diisi.
  final bool hasMovements;
  final String status;

  const InventoryItem({
    required this.id,
    this.name = '',
    this.category = '',
    this.kind = 'other',
    this.sku,
    this.unit = 'pcs',
    this.trackStock = false,
    this.stockQty = 0,
    this.lowStockThreshold,
    this.costPrice = 0,
    this.price = 0,
    this.isSellable = false,
    this.purchaseUnit = '',
    this.purchaseFactor = 1,
    this.isAvailable = true,
    this.hasMovements = true,
    this.status = 'untracked',
  });

  /// Menu jual dgn harga jual & harga beli terisi → untung per porsi bisa dihitung.
  bool get hasMargin => isSellable && trackStock && price > 0 && costPrice > 0;
  double get margin => price - costPrice;

  bool get isLow => status == 'low';
  bool get isOut => status == 'out';

  /// Tampilan qty ringkas (buang desimal bila bulat).
  String get qtyLabel {
    final q = stockQty;
    final s = q == q.roundToDouble() ? q.toStringAsFixed(0) : q.toStringAsFixed(2);
    return '$s $unit';
  }

  factory InventoryItem.fromJson(Map<String, dynamic> j) => InventoryItem(
        id: _str(j['id']),
        name: _str(j['name']),
        category: _str(j['category']),
        kind: _str(j['kind']).isEmpty ? 'other' : _str(j['kind']),
        sku: (j['sku'] == null || '${j['sku']}'.trim().isEmpty) ? null : _str(j['sku']),
        unit: _str(j['unit']).isEmpty ? 'pcs' : _str(j['unit']),
        trackStock: j['track_stock'] == true,
        stockQty: _num(j['stock_qty']),
        lowStockThreshold: j['low_stock_threshold'] == null ? null : _num(j['low_stock_threshold']),
        costPrice: _num(j['cost_price']),
        price: _num(j['price']),
        isSellable: j['is_sellable'] == true,
        purchaseUnit: _str(j['purchase_unit']),
        purchaseFactor: _num(j['purchase_factor']) > 0 ? _num(j['purchase_factor']) : 1,
        isAvailable: j['is_available'] != false,
        hasMovements: j['has_movements'] != false,
        status: _str(j['status']).isEmpty ? 'untracked' : _str(j['status']),
      );
}

/// Satu baris ledger mutasi stok (kartu stok).
class StockMovement {
  final String id;
  final double delta;
  final String reason; // restock|sale|void_return|opname_adjust|waste|manual
  final String? refType;
  final int? unitCost;
  final String note;
  final String actorName;
  final DateTime? createdAt;
  /// Stok sesudah mutasi ini (dihitung server, benar walau dipaginasi).
  final double? balanceAfter;

  const StockMovement({
    required this.id,
    this.delta = 0,
    this.reason = 'manual',
    this.refType,
    this.unitCost,
    this.note = '',
    this.actorName = '',
    this.createdAt,
    this.balanceAfter,
  });

  factory StockMovement.fromJson(Map<String, dynamic> j) => StockMovement(
        id: _str(j['id']),
        delta: _num(j['delta']),
        reason: _str(j['reason']),
        refType: j['ref_type'] == null ? null : _str(j['ref_type']),
        unitCost: j['unit_cost'] == null ? null : _int(j['unit_cost']),
        note: _str(j['note']),
        actorName: _str(j['actor_name']),
        createdAt: _date(j['created_at']),
        balanceAfter: j['balance_after'] == null ? null : _num(j['balance_after']),
      );
}

/// Sesi stock opname.
class OpnameSession {
  final String id;
  final String status; // open|closed|cancelled
  final String startedByName;
  final DateTime? startedAt;
  final String closedByName;
  final DateTime? closedAt;
  final String note;

  const OpnameSession({
    required this.id,
    this.status = 'open',
    this.startedByName = '',
    this.startedAt,
    this.closedByName = '',
    this.closedAt,
    this.note = '',
  });

  bool get isOpen => status == 'open';

  factory OpnameSession.fromJson(Map<String, dynamic> j) => OpnameSession(
        id: _str(j['id']),
        status: _str(j['status']).isEmpty ? 'open' : _str(j['status']),
        startedByName: _str(j['started_by_name']),
        startedAt: _date(j['started_at']),
        closedByName: _str(j['closed_by_name']),
        closedAt: _date(j['closed_at']),
        note: _str(j['note']),
      );
}

/// Baris hitungan fisik dalam sesi opname.
class OpnameLine {
  final String id;
  final String itemId;
  final String itemName;
  final String unit;
  final String purchaseUnit;
  final double purchaseFactor;
  final double systemQty;
  final double? countedQty;
  final double? variance;
  final String note;

  const OpnameLine({
    required this.id,
    this.itemId = '',
    this.itemName = '',
    this.unit = 'pcs',
    this.purchaseUnit = '',
    this.purchaseFactor = 1,
    this.systemQty = 0,
    this.countedQty,
    this.variance,
    this.note = '',
  });

  factory OpnameLine.fromJson(Map<String, dynamic> j) => OpnameLine(
        id: _str(j['id']),
        itemId: _str(j['item_id']),
        itemName: _str(j['item_name']),
        unit: _str(j['unit']).isEmpty ? 'pcs' : _str(j['unit']),
        purchaseUnit: _str(j['purchase_unit']),
        purchaseFactor: _num(j['purchase_factor']) > 0 ? _num(j['purchase_factor']) : 1,
        systemQty: _num(j['system_qty']),
        countedQty: j['counted_qty'] == null ? null : _num(j['counted_qty']),
        variance: j['variance'] == null ? null : _num(j['variance']),
        note: _str(j['note']),
      );
}

/// Baris resep: satu bahan + takaran per porsi.
class RecipeLine {
  final String ingredientId;
  final double qty;
  final String unit;
  final String note;
  final String ingredientName;
  final String ingredientUnit;
  final double stockQty;
  final double costPrice; // per satuan dasar - bisa pecahan (Rp0,24/ml)

  const RecipeLine({
    required this.ingredientId,
    this.qty = 0,
    this.unit = '',
    this.note = '',
    this.ingredientName = '',
    this.ingredientUnit = '',
    this.stockQty = 0,
    this.costPrice = 0,
  });

  factory RecipeLine.fromJson(Map<String, dynamic> j) => RecipeLine(
        ingredientId: _str(j['ingredient_id']),
        qty: _num(j['qty']),
        unit: _str(j['unit']),
        note: _str(j['note']),
        ingredientName: _str(j['ingredient_name']),
        ingredientUnit: _str(j['ingredient_unit']),
        stockQty: _num(j['stock_qty']),
        costPrice: _num(j['cost_price']),
      );

  Map<String, dynamic> toJson() => {
        'ingredient_id': ingredientId,
        'qty': qty,
        'unit': unit,
        'note': note,
      };

  RecipeLine copyWith({double? qty, String? unit, String? note}) => RecipeLine(
        ingredientId: ingredientId,
        qty: qty ?? this.qty,
        unit: unit ?? this.unit,
        note: note ?? this.note,
        ingredientName: ingredientName,
        ingredientUnit: ingredientUnit,
        stockQty: stockQty,
        costPrice: costPrice,
      );
}

/// Resep item jual: daftar bahan + info porsi & HPP.
class Recipe {
  final String itemId;
  final bool isActive;
  final double yieldQty;
  final String note;
  final List<RecipeLine> lines;
  final double portions; // -1 = n/a
  final int hppPerPortion;
  final int itemPrice;
  final String bottleneckName;

  const Recipe({
    this.itemId = '',
    this.isActive = true,
    this.yieldQty = 1,
    this.note = '',
    this.lines = const [],
    this.portions = -1,
    this.hppPerPortion = 0,
    this.itemPrice = 0,
    this.bottleneckName = '',
  });

  factory Recipe.fromJson(Map<String, dynamic> j) => Recipe(
        itemId: _str(j['item_id']),
        isActive: j['is_active'] != false,
        yieldQty: j['yield_qty'] == null ? 1 : _num(j['yield_qty']),
        note: _str(j['note']),
        lines: (j['lines'] is List ? j['lines'] as List : const [])
            .whereType<Map>()
            .map((e) => RecipeLine.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
        portions: j['portions'] == null ? -1 : _num(j['portions']),
        hppPerPortion: _int(j['hpp_per_portion']),
        itemPrice: _int(j['item_price']),
        bottleneckName: _str(j['bottleneck_name']),
      );
}

/// Ringkasan menu ber-resep untuk section "Menu berbasis resep" di layar Stok.
class RecipeMenu {
  final String itemId;
  final String name;
  final String category;
  final double portions; // -1 = n/a
  final int hppPerPortion;
  final int lineCount;
  final String bottleneckName;
  final int itemPrice;
  final List<String> ingredientIds; // bahan yg dipakai resep ini

  const RecipeMenu({
    required this.itemId,
    this.name = '',
    this.category = '',
    this.portions = -1,
    this.hppPerPortion = 0,
    this.lineCount = 0,
    this.bottleneckName = '',
    this.itemPrice = 0,
    this.ingredientIds = const [],
  });

  int get margin => itemPrice - hppPerPortion;
  int get marginPct => itemPrice > 0 ? (margin / itemPrice * 100).round() : 0;
  String get portionLabel => portions < 0 ? '-' : '${portions.toStringAsFixed(0)} porsi';
  String get status {
    if (portions < 0) return 'ok';
    if (portions <= 0) return 'out';
    return 'ok';
  }

  factory RecipeMenu.fromJson(Map<String, dynamic> j) => RecipeMenu(
        itemId: _str(j['item_id']),
        name: _str(j['name']),
        category: _str(j['category']),
        portions: j['portions'] == null ? -1 : _num(j['portions']),
        hppPerPortion: _int(j['hpp_per_portion']),
        lineCount: _int(j['line_count']),
        bottleneckName: _str(j['bottleneck_name']),
        itemPrice: _int(j['item_price']),
        ingredientIds: [for (final e in (j['ingredient_ids'] as List? ?? const [])) '$e'],
      );
}

/// Sesi opname + baris (GET /inventory/opname/current).
class OpnameView {
  final OpnameSession? session;
  final List<OpnameLine> lines;
  const OpnameView({this.session, this.lines = const []});

  factory OpnameView.fromJson(dynamic res) {
    final map = res is Map ? Map<String, dynamic>.from(res) : const {};
    final sess = map['session'];
    return OpnameView(
      session: sess is Map ? OpnameSession.fromJson(Map<String, dynamic>.from(sess)) : null,
      lines: (map['lines'] is List ? map['lines'] as List : const [])
          .whereType<Map>()
          .map((e) => OpnameLine.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}
