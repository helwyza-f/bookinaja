import '../utils/biz_time.dart';

/// Nada badge status bayar kartu customer.
enum CustomerPayTone { unpaid, partial, review, venue }

/// Info badge status bayar (label siap-tampil + nada).
class CustomerPayInfo {
  final String label;
  final CustomerPayTone tone;
  const CustomerPayInfo(this.label, this.tone);
}

/// Satu baris booking/order milik customer (dari RecentHistoryDTO backend),
/// dipakai di layar "Booking Saya" (aktif & riwayat).
class CustomerBookingItem {
  final String id;
  final String kind; // 'booking' | 'order'
  final String tenantName;
  final String tenantSlug;
  final String resource;
  final DateTime? date;
  final DateTime? endDate;
  final int grandTotal;
  final int balanceDue;
  final String status;
  final String paymentStatus;
  final String paymentMethod;
  // Self-order (dine-in/takeaway) - kosong untuk booking.
  final String channel;
  final String tableLabel;
  final String fulfillmentStatus; // placed | preparing | ready

  const CustomerBookingItem({
    required this.id,
    this.kind = 'booking',
    this.tenantName = '',
    this.tenantSlug = '',
    this.resource = '',
    this.date,
    this.endDate,
    this.grandTotal = 0,
    this.balanceDue = 0,
    this.status = '',
    this.paymentStatus = '',
    this.paymentMethod = '',
    this.channel = '',
    this.tableLabel = '',
    this.fulfillmentStatus = '',
  });

  bool get isOrder => kind == 'order';
  bool get isDineIn => channel == 'dinein';
  bool get isTakeaway => channel == 'takeaway';
  bool get isSelfOrder => isDineIn || isTakeaway;

  /// Label progres penyiapan self-order yang masih berjalan (untuk badge kartu).
  /// Kosong bila bukan self-order berjalan atau sudah selesai/batal.
  String get fulfillmentLabel {
    if (!isSelfOrder || isTerminal) return '';
    switch (fulfillmentStatus) {
      case 'awaiting_payment':
        return 'Menunggu bayar';
      case 'preparing':
        return 'Disiapkan';
      case 'ready':
        return 'Siap';
      case 'placed':
        return 'Diterima';
      default:
        return '';
    }
  }

  /// Kartu ini menuntut tindakan customer sekarang: perlu bayar (booking),
  /// bukti sedang direview, ATAU self-order sudah siap diambil/diantar.
  bool get needsAction {
    if (isTerminal) return false;
    if (needsPayment) return true;
    if (isSelfOrder && fulfillmentStatus == 'ready' && !isFullyPaid) return true;
    final tone = payInfo?.tone;
    return tone == CustomerPayTone.review || tone == CustomerPayTone.unpaid;
  }

  // Kebenaran pembayaran pakai payment_status, BUKAN balanceDue (yg di mode full
  // = 0 walau belum bayar → dulu keliru "lunas" & sembunyikan tombol bayar).
  bool get isFullyPaid => paymentStatus == 'settled' || paymentStatus == 'paid';

  bool get isTerminal =>
      status == 'cancelled' ||
      status == 'canceled' ||
      status == 'completed' ||
      status == 'no_show';

  /// Booking (bukan order) yang perlu dibayar ONLINE sekarang. Hanya saat
  /// payment_status 'pending' (mode full/partial yg bayar DP/penuh di muka),
  /// 'failed'/'expired' (retry). Mode none = 'unpaid' → bayar di tempat, TIDAK
  /// pakai tombol ini. Order dibayar dari layar detail order.
  bool get needsPayment =>
      !isOrder &&
      !isTerminal &&
      (paymentStatus == 'pending' || paymentStatus == 'failed' || paymentStatus == 'expired');

  /// Badge status bayar untuk kartu (payment-truth). null = tak perlu (lunas /
  /// order). Selaras dengan konvensi admin.
  CustomerPayInfo? get payInfo {
    if (isOrder || isTerminal) return null;
    switch (paymentStatus) {
      case 'awaiting_verification':
        return const CustomerPayInfo('Verifikasi bukti', CustomerPayTone.review);
      case 'partial_paid':
        return const CustomerPayInfo('Menunggu pelunasan', CustomerPayTone.partial);
      case 'settled':
      case 'paid':
        return null;
      case 'failed':
      case 'denied':
        return const CustomerPayInfo('Pembayaran gagal', CustomerPayTone.unpaid);
      case 'expired':
        return const CustomerPayInfo('Kadaluarsa', CustomerPayTone.unpaid);
      case 'unpaid':
        return const CustomerPayInfo('Bayar di lokasi', CustomerPayTone.venue);
      case 'pending':
        return const CustomerPayInfo('Belum bayar', CustomerPayTone.unpaid);
      default:
        return null;
    }
  }

  static int _money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
  static DateTime? _date(dynamic v) {
    final s = '${v ?? ''}';
    if (s.isEmpty) return null;
    return DateTime.tryParse(s)?.biz;
  }

  factory CustomerBookingItem.fromJson(Map<String, dynamic> j) => CustomerBookingItem(
        id: '${j['id'] ?? ''}',
        kind: '${j['kind'] ?? 'booking'}',
        tenantName: '${j['tenant_name'] ?? ''}',
        tenantSlug: '${j['tenant_slug'] ?? ''}',
        resource: '${j['resource'] ?? ''}',
        date: _date(j['date']),
        endDate: _date(j['end_date']),
        grandTotal: _money(j['grand_total']),
        balanceDue: _money(j['balance_due']),
        status: '${j['status'] ?? ''}'.toLowerCase(),
        paymentStatus: '${j['payment_status'] ?? ''}'.toLowerCase(),
        paymentMethod: '${j['payment_method'] ?? ''}',
        channel: '${j['channel'] ?? ''}'.toLowerCase(),
        tableLabel: '${j['table_label'] ?? ''}',
        fulfillmentStatus: '${j['fulfillment_status'] ?? ''}'.toLowerCase(),
      );
}
