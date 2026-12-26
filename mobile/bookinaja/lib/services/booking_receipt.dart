import '../models/booking_detail.dart';
import '../models/menu_option.dart';
import '../models/receipt_settings.dart';
import '../theme.dart' show rupiah;
import 'thermal_printer.dart';
import '../utils/biz_time.dart';

/// Bangun & cetak struk thermal untuk sebuah booking ([BookingDetail]),
/// mengikuti pengaturan nota ([ReceiptSettings]). Paritas dengan jalur kasir
/// ([printPosReceipt]) namun memakai data booking: jadwal, layanan, add-on/F&B,
/// dan ringkasan pembayaran.
///
/// Mengembalikan true bila byte terkirim ke printer. Pemanggil menangani
/// umpan balik & pengecekan koneksi.
/// Baris body nota booking (monospace). Dipakai bersama cetak thermal & bagikan.
List<String> bookingReceiptBody(ReceiptSettings s, BookingDetail d, {String cashierName = ''}) {
  final width = s.paperSize == '80' ? 48 : 32;

  String amountRow(String label, int value) {
    final right = 'Rp${rupiah(value)}';
    final pad = (width - label.length - right.length).clamp(1, width);
    return '$label${' ' * pad}$right';
  }

  // Baris sama (mis. tambah durasi beberapa kali) digabung - sama dengan
  // Rincian di layar detail. Urutan: paket/opsi dulu, lalu add-on/F&B.
  final keys = <String>[];
  final qty = <String, int>{};
  final sub = <String, int>{};
  final names = <String, String>{};
  final opts = <String, List<String>>{};
  for (final OrderLine it in d.orderedLines) {
    // Opsi beda (Gelas vs Cup) = baris terpisah di nota.
    final k = '${it.kind}::${it.name}::${it.options.join(',')}';
    if (!qty.containsKey(k)) {
      keys.add(k);
      qty[k] = 0;
      sub[k] = 0;
      names[k] = it.name;
      opts[k] = it.options;
    }
    qty[k] = qty[k]! + it.quantity;
    sub[k] = sub[k]! + it.subtotal;
  }
  final itemsTotal = sub.values.fold<int>(0, (a, v) => a + v);
  // Subtotal sebelum penyesuaian = Total − aturan harga + potongan.
  final subtotal = d.grandTotal - d.ruleDiscount + d.discountAmount;
  final outstanding = (d.grandTotal - d.paidAmount).clamp(0, d.grandTotal);
  final settled = d.isPaymentSettled;
  final discLabel = d.promoCode.isNotEmpty
      ? 'Promo ${d.promoName.isNotEmpty ? d.promoName : d.promoCode}'
      : (d.loyaltyPointsUsed > 0 ? 'Tukar ${d.loyaltyPointsUsed} poin' : (d.loyaltyRewardValue > 0 ? 'Hadiah stempel' : 'Diskon'));
  String adjRow(String label, int value) {
    final right = '${value < 0 ? '- ' : '+ '}Rp${rupiah(value.abs())}';
    final l = _clip(label, width - right.length - 1);
    final pad = (width - l.length - right.length).clamp(1, width);
    return '$l${' ' * pad}$right';
  }

  return <String>[
    'No. Booking : #${_shortCode(d.id)}',
    'Tanggal     : ${_fmtDate(bizNow())}',
    if (d.customerName.trim().isNotEmpty) 'Pelanggan   : ${_clip(d.customerName.trim(), width - 14)}',
    if (d.resourceName.trim().isNotEmpty) 'Layanan     : ${_clip(d.resourceName.trim(), width - 14)}',
    if (d.hasSchedule) 'Jadwal      : ${d.dateLabel}',
    if (d.hasSchedule) '              ${d.timeRangeLabel}',
    if (s.showCashier && cashierName.trim().isNotEmpty) 'Kasir       : ${cashierName.trim()}',
    '',
    'RINCIAN',
    // Booking lama tanpa baris paket → satu baris layanan senilai subtotal.
    if (keys.isEmpty)
      amountRow(_clip(d.resourceName.trim().isEmpty ? 'Layanan & sesi' : d.resourceName.trim(), width - 12), subtotal),
    for (final k in keys)
      ...receiptItemRows(
        name: names[k]!,
        qty: qty[k]!,
        subtotal: sub[k]!,
        options: opts[k] ?? const <String>[],
        width: width,
        row: amountRow,
        clip: _clip,
      ),
    '-' * width,
    if (keys.isNotEmpty && (d.ruleDiscount != 0 || d.discountAmount > 0)) ...[
      amountRow('Subtotal', itemsTotal),
      if (d.ruleDiscount != 0) adjRow(d.ruleNames.isNotEmpty ? d.ruleNames : 'Aturan harga', d.ruleDiscount),
      if (d.discountAmount > 0) adjRow(discLabel, -d.discountAmount),
    ],
    amountRow('Total', d.grandTotal),
    amountRow('Dibayar', d.paidAmount),
    if (!settled) amountRow('Sisa', outstanding),
    if (s.showPayment) 'Status     : ${settled ? 'Lunas' : 'Belum lunas'}',
  ];
}

/// Teks nota booking lengkap (header + body + footer) untuk dibagikan via WhatsApp.
String bookingReceiptText(ReceiptSettings s, BookingDetail d,
        {required String tenantName, String cashierName = ''}) =>
    ReceiptSettings.composeReceiptText(
      s: s,
      tenantName: tenantName,
      body: bookingReceiptBody(s, d, cashierName: cashierName),
    );

Future<bool> printBookingReceipt(ReceiptSettings s, BookingDetail d, {String cashierName = ''}) {
  return ThermalPrinter.instance.printReceipt(
    tenantName: s.showTenantName ? s.tenantName : '',
    title: s.showTitle ? s.title : '',
    subtitle: s.showSubtitle ? s.subtitle : '',
    address: s.showAddress ? s.address : '',
    body: bookingReceiptBody(s, d, cashierName: cashierName).join('\n'),
    footer: s.showFooter ? s.footer : '',
    logoUrl: s.logoUrl,
    paperSize: s.paperSize,
    headerAlign: s.headerAlign,
    footerAlign: s.footerAlign,
    wordmark: s.showWordmark ? ReceiptSettings.wordmark : '',
  );
}

/// Kode booking ringkas untuk nota - 6 karakter terakhir id (huruf besar).
String _shortCode(String id) {
  final clean = id.replaceAll('-', '');
  if (clean.length <= 6) return clean.toUpperCase();
  return clean.substring(clean.length - 6).toUpperCase();
}

/// Potong teks agar tak melebihi [max] kolom (jaga baris item tetap rapi).
String _clip(String v, int max) => v.length <= max ? v : '${v.substring(0, max - 1)}.';

String _fmtDate(DateTime d) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
}
