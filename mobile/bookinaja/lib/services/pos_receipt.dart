import '../models/receipt_settings.dart';
import '../models/menu_option.dart';
import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../theme.dart' show rupiah;
import 'thermal_printer.dart';

/// Bangun & cetak struk thermal dari hasil transaksi kasir nyata ([PosResult])
/// mengikuti pengaturan nota ([ReceiptSettings]). Terpisah dari sample preview
/// di [ReceiptSettings.renderBody] karena memakai data order asli.
///
/// Mengembalikan true bila byte terkirim ke printer. Pemanggil menangani
/// umpan balik & pengecekan koneksi.
/// Baris body nota kasir (monospace, selaras lebar kertas). Dipakai bersama
/// oleh cetak thermal & bagikan (teks/gambar) via WhatsApp.
List<String> posReceiptBody(ReceiptSettings s, PosResult r, {String cashierName = ''}) {
  final width = s.paperSize == '80' ? 48 : 32;

  String amountRow(String label, int value) {
    final right = 'Rp${rupiah(value)}';
    final pad = (width - label.length - right.length).clamp(1, width);
    return '$label${' ' * pad}$right';
  }

  // Baris nominal bertanda (−/+) untuk penyesuaian harga & diskon.
  String signedRow(String label, int value) {
    final sign = value < 0 ? '-' : '+';
    final right = '$sign Rp${rupiah(value.abs())}';
    final pad = (width - label.length - right.length).clamp(1, width);
    return '$label${' ' * pad}$right';
  }

  // Ada penyesuaian (aturan harga fleksibel / promo) → tampilkan Subtotal + baris
  // penyesuaian agar jumlah baris SINKRON dengan Total (bukan lompat item→Total).
  final hasRule = r.ruleDiscount != 0 && r.ruleNames.trim().isNotEmpty;
  final hasPromo = r.promoDiscount != 0;
  final showBreakdown = hasRule || hasPromo;

  return <String>[
    'No. Order   : ${r.orderNumber}',
    if (r.createdAt != null) 'Tanggal     : ${_fmtDate(r.createdAt!)}',
    if (s.showCashier && cashierName.trim().isNotEmpty) 'Kasir       : ${cashierName.trim()}',
    '',
    'RINCIAN',
    for (final PosOrderLine it in r.items)
      if (it.options.isEmpty) ...[
        amountRow(_clip(it.name, width - 12), it.subtotal),
        '  ${it.quantity} x Rp${rupiah(it.unitPrice)}',
      ] else
        ...receiptItemRows(
          name: it.name,
          qty: it.quantity,
          subtotal: it.subtotal,
          options: it.options,
          width: width,
          row: amountRow,
          clip: _clip,
        ),
    '-' * width,
    if (showBreakdown) ...[
      amountRow('Subtotal', r.itemsSubtotal),
      if (hasRule) signedRow(_clip(r.ruleNames.trim(), width - 14), r.ruleDiscount),
      if (hasPromo)
        signedRow(_clip(r.discountLabel.trim().isEmpty ? 'Diskon' : r.discountLabel.trim(), width - 14), -r.promoDiscount),
    ],
    amountRow('Total', r.total),
    if (r.cashReceived != null) amountRow('Tunai', r.cashReceived!),
    if (r.cashReceived != null) amountRow('Kembalian', r.change),
    // Tagihan belum lunas: tampilkan yang sudah dibayar & sisa tagihan.
    if (r.isUnpaidBill && r.paidAmount > 0) amountRow('Dibayar', r.paidAmount),
    if (r.isUnpaidBill && r.balanceDue > 0) amountRow('Sisa', r.balanceDue),
    if (s.showPayment && r.paymentMethod.isNotEmpty && !(r.isUnpaidBill && r.paidAmount == 0))
      'Metode     : ${r.paymentMethod}',
    if (s.showPayment || r.isUnpaidBill) 'Status     : ${r.statusLabel}',
  ];
}

/// Teks nota kasir lengkap (header + body + footer) untuk dibagikan via WhatsApp.
String posReceiptText(ReceiptSettings s, PosResult r,
        {required String tenantName, String cashierName = ''}) =>
    ReceiptSettings.composeReceiptText(
      s: s,
      tenantName: tenantName,
      body: posReceiptBody(s, r, cashierName: cashierName),
    );

Future<bool> printPosReceipt(ReceiptSettings s, PosResult r, {String cashierName = ''}) {
  return ThermalPrinter.instance.printReceipt(
    tenantName: s.showTenantName ? s.tenantName : '',
    title: s.showTitle ? s.title : '',
    subtitle: s.showSubtitle ? s.subtitle : '',
    address: s.showAddress ? s.address : '',
    body: posReceiptBody(s, r, cashierName: cashierName).join('\n'),
    footer: s.showFooter ? s.footer : '',
    logoUrl: s.logoUrl,
    paperSize: s.paperSize,
    headerAlign: s.headerAlign,
    footerAlign: s.footerAlign,
    wordmark: s.showWordmark ? ReceiptSettings.wordmark : '',
  );
}

/// Potong teks agar tak melebihi [max] kolom (jaga baris item tetap rapi).
String _clip(String v, int max) => v.length <= max ? v : '${v.substring(0, max - 1)}…';

String _fmtDate(DateTime d) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
}
