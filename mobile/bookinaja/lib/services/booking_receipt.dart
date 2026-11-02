import '../models/booking_detail.dart';
import '../models/receipt_settings.dart';
import '../theme.dart' show rupiah;
import 'thermal_printer.dart';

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

  // Subtotal add-on & F&B (punya subtotal eksplisit). Sisa dari grand total
  // dianggap harga layanan/sesi — menjaga kolom selalu menjumlah ke Total.
  final ordersTotal = d.orders.fold<int>(0, (a, l) => a + l.subtotal);
  final optionsTotal = d.options.fold<int>(0, (a, l) => a + l.subtotal);
  final serviceSubtotal = (d.grandTotal - ordersTotal - optionsTotal).clamp(0, d.grandTotal);
  final outstanding = (d.grandTotal - d.paidAmount).clamp(0, d.grandTotal);
  final settled = d.isPaymentSettled;

  return <String>[
    'No. Booking : #${_shortCode(d.id)}',
    'Tanggal     : ${_fmtDate(DateTime.now())}',
    if (d.customerName.trim().isNotEmpty) 'Pelanggan   : ${_clip(d.customerName.trim(), width - 14)}',
    if (d.resourceName.trim().isNotEmpty) 'Layanan     : ${_clip(d.resourceName.trim(), width - 14)}',
    if (d.hasSchedule) 'Jadwal      : ${d.dateLabel}',
    if (d.hasSchedule) '              ${d.timeRangeLabel}',
    if (s.showCashier && cashierName.trim().isNotEmpty) 'Kasir       : ${cashierName.trim()}',
    '',
    'RINCIAN',
    amountRow(_clip(d.resourceName.trim().isEmpty ? 'Layanan & sesi' : d.resourceName.trim(), width - 12), serviceSubtotal),
    for (final OrderLine it in [...d.options, ...d.orders]) ...[
      amountRow(_clip(it.name, width - 12), it.subtotal),
      if (it.quantity > 1) '  ${it.quantity} x Rp${rupiah((it.subtotal / it.quantity).round())}',
    ],
    '-' * width,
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

/// Kode booking ringkas untuk nota — 6 karakter terakhir id (huruf besar).
String _shortCode(String id) {
  final clean = id.replaceAll('-', '');
  if (clean.length <= 6) return clean.toUpperCase();
  return clean.substring(clean.length - 6).toUpperCase();
}

/// Potong teks agar tak melebihi [max] kolom (jaga baris item tetap rapi).
String _clip(String v, int max) => v.length <= max ? v : '${v.substring(0, max - 1)}…';

String _fmtDate(DateTime d) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
}
