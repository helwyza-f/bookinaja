import '../utils/fnb_category.dart';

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
  });

  bool get hasImage => imageUrl.trim().isNotEmpty;

  /// Kategori ternormalisasi (Bahasa Indonesia, Title Case) untuk tampilan.
  String get categoryLabel => normalizeFnbCategory(category);

  /// Status stok turunan: untracked | ok | low | out.
  String get stockStatus {
    if (!trackStock) return 'untracked';
    if (stockQty <= 0) return 'out';
    if (lowStockThreshold != null && stockQty <= lowStockThreshold!) return 'low';
    return 'ok';
  }

  /// Label qty ringkas (buang desimal bila bulat).
  String get qtyLabel {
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
    );
  }
}

/// Baris keranjang kasir.
class CartLine {
  final MenuItem item;
  int qty;
  CartLine(this.item, [this.qty = 1]);
  int get subtotal => item.price * qty;
}
