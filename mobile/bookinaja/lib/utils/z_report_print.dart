import '../models/cash.dart';
import '../models/receipt_settings.dart';
import '../models/report.dart';
import '../services/thermal_printer.dart';
import '../theme.dart';

const _months = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

// Baris monospace label kiri, nilai kanan. Lebar default 32 kolom (58mm);
// 48 untuk 80mm.
String _ln(String left, String right, [int w = 32]) {
  if (right.isEmpty) return left;
  final pad = w - left.length - right.length;
  if (pad < 1) return '$left $right';
  return left + ' ' * pad + right;
}

/// Cetak Z-report dengan header IDENTITAS tenant (logo/nama/subjudul/alamat/
/// footer) mengikuti [ReceiptSettings] - sama seperti struk penjualan, agar
/// Z-report tak "telanjang". Bila [receipt] null (belum termuat), jatuh ke
/// nama bisnis + [fallbackTitle] saja. Lihat [printPosReceipt] untuk pola sama.
Future<bool> _printZReportDoc({
  required String businessName,
  required String fallbackTitle,
  required String body,
  ReceiptSettings? receipt,
}) {
  final s = receipt;
  final title = (s != null && s.title.trim().isNotEmpty)
      ? s.title.trim()
      : (businessName.trim().isEmpty ? fallbackTitle : businessName.trim());
  return ThermalPrinter.instance.printReceipt(
    title: title,
    subtitle: s?.subtitle ?? '',
    address: s?.address ?? '',
    body: body,
    footer: s?.footer ?? '',
    logoUrl: s?.logoUrl ?? '',
    paperSize: s?.paperSize ?? '58',
    headerAlign: s?.headerAlign ?? 'center',
    footerAlign: s?.footerAlign ?? 'center',
  );
}

int _widthFor(ReceiptSettings? s) => (s?.paperSize == '80') ? 48 : 32;

/// Susun body Z-report (laporan harian) monospace dari penerimaan+produk.
String buildZReportBody({
  required String dateLabel,
  required List<MethodLine> methods,
  required int totalReceived,
  required List<ProductLine> products,
  required int totalItems,
  int transactionsCompleted = 0,
  int transactionsUnpaid = 0,
  int width = 32,
}) {
  String row(String l, String r) => _ln(l, r, width);
  final now = DateTime.now();
  final printedAt =
      '${now.day} ${_months[now.month]} ${now.year}, ${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
  final b = StringBuffer();
  b.writeln('LAPORAN HARIAN');
  b.writeln('');
  b.writeln(row('Periode', dateLabel));
  b.writeln(row('Dicetak', printedAt));
  b.writeln('');
  b.writeln('PENERIMAAN');
  if (methods.isEmpty) {
    b.writeln('(tidak ada)');
  } else {
    for (final m in methods) {
      b.writeln(row(m.label, rupiah(m.amount)));
    }
  }
  b.writeln(row('Total', rupiah(totalReceived)));
  if (transactionsCompleted > 0 || transactionsUnpaid > 0) {
    b.writeln('');
    b.writeln('TRANSAKSI');
    b.writeln(row('Selesai', '$transactionsCompleted'));
    if (transactionsUnpaid > 0) {
      b.writeln(row('Belum bayar', '$transactionsUnpaid'));
    }
  }
  if (products.isNotEmpty) {
    b.writeln('');
    b.writeln('PRODUK TERJUAL');
    for (final p in products) {
      b.writeln(row(p.name, '${p.qty}'));
    }
    b.writeln(row('Total item', '$totalItems'));
  }
  return b.toString();
}

/// Cetak Z-report thermal. Mengembalikan true bila tercetak. Caller menampilkan
/// toast/feedback sendiri.
Future<bool> printZReport({
  required String businessName,
  required String dateLabel,
  required List<MethodLine> methods,
  required int totalReceived,
  required List<ProductLine> products,
  required int totalItems,
  int transactionsCompleted = 0,
  int transactionsUnpaid = 0,
  ReceiptSettings? receipt,
}) async {
  final body = buildZReportBody(
    dateLabel: dateLabel,
    methods: methods,
    totalReceived: totalReceived,
    products: products,
    totalItems: totalItems,
    transactionsCompleted: transactionsCompleted,
    transactionsUnpaid: transactionsUnpaid,
    width: _widthFor(receipt),
  );
  return _printZReportDoc(
    businessName: businessName,
    fallbackTitle: 'LAPORAN HARIAN',
    body: body,
    receipt: receipt,
  );
}

/// Susun body Z-report SATU SESI (rekonsiliasi laci) monospace.
String buildSessionZReportBody({
  required CashSession s,
  String kasir = '',
  int width = 32,
}) {
  String row(String l, String r) => _ln(l, r, width);
  final now = DateTime.now();
  String clock(DateTime? d) =>
      d == null ? '-' : '${d.toLocal().hour.toString().padLeft(2, '0')}:${d.toLocal().minute.toString().padLeft(2, '0')}';
  String day(DateTime? d) =>
      d == null ? '-' : '${d.toLocal().day} ${_months[d.toLocal().month]} ${d.toLocal().year}';
  final t = s.totals;
  final expected = s.isOpen ? s.expected : (s.expected != 0 ? s.expected : s.openingFloat + t.sales + t.cashIn - t.cashOut - t.refund + s.unrecordedCashSales);
  final b = StringBuffer();
  b.writeln(s.isOpen ? 'Z-REPORT (BERJALAN)' : 'Z-REPORT');
  b.writeln('');
  b.writeln(row('Tanggal', day(s.openedAt)));
  if (kasir.isNotEmpty) b.writeln(row('Kasir', kasir));
  b.writeln(row('Buka', clock(s.openedAt)));
  b.writeln(row('Tutup', s.isOpen ? '- berjalan' : clock(s.closedAt)));
  b.writeln(row('Dicetak', '${now.day} ${_months[now.month]} ${now.year}, ${clock(now)}'));
  b.writeln('');
  b.writeln('REKONSILIASI LACI');
  b.writeln(row('Modal awal', rupiah(s.openingFloat)));
  b.writeln(row('Penjualan tunai', rupiah(t.sales)));
  if (s.unrecordedCashSales > 0) {
    b.writeln(row('Tunai di luar sesi', rupiah(s.unrecordedCashSales)));
  }
  b.writeln(row('Kas masuk', rupiah(t.cashIn)));
  b.writeln(row('Kas keluar', '- ${rupiah(t.cashOut)}'));
  if (t.refund > 0) b.writeln(row('Refund tunai', '- ${rupiah(t.refund)}'));
  b.writeln(row('Kas seharusnya', rupiah(expected)));
  if (!s.isOpen) {
    b.writeln(row('Hitung fisik', rupiah(s.counted ?? 0)));
    b.writeln(row('Selisih', rupiah(s.variance ?? 0)));
  }
  // Penjualan shift per metode (Tunai/QRIS/dll) - inti rekonsiliasi.
  if (s.payments.isNotEmpty) {
    b.writeln('');
    b.writeln('PENJUALAN PER METODE');
    var totPay = 0;
    for (final m in s.payments) {
      totPay += m.amount;
      b.writeln(row(m.label, rupiah(m.amount)));
    }
    b.writeln(row('Total penjualan', rupiah(totPay)));
  }
  // Detail item terjual (produk kasir + resource booking, mode-aware).
  if (s.sales.isNotEmpty) {
    b.writeln('');
    b.writeln('DETAIL ITEM TERJUAL');
    var totQty = 0;
    var totAmt = 0;
    for (final line in s.sales) {
      totQty += line.qty;
      totAmt += line.amount;
      final amt = rupiah(line.amount);
      var left = '${line.qty}x ${line.name}';
      final maxLeft = width - amt.length - 1;
      if (maxLeft > 3 && left.length > maxLeft) {
        left = '${left.substring(0, maxLeft - 2)}..';
      }
      b.writeln(row(left, amt));
      if (line.method.isNotEmpty) b.writeln('   ${line.method}');
    }
    b.writeln(row('Total ($totQty item)', rupiah(totAmt)));
  }
  if (t.drawerOpen > 0) {
    b.writeln('');
    b.writeln(row('Laci dibuka manual', '${t.drawerOpen}x'));
  }
  return b.toString();
}

/// Cetak Z-report satu sesi. True bila tercetak. [receipt] = setelan nota tenant
/// (logo/nama/alamat/footer) - bila ada, header identik struk penjualan.
Future<bool> printSessionZReport({
  required String businessName,
  required CashSession session,
  String kasir = '',
  ReceiptSettings? receipt,
}) async {
  return _printZReportDoc(
    businessName: businessName,
    fallbackTitle: 'Z-REPORT',
    body: buildSessionZReportBody(s: session, kasir: kasir, width: _widthFor(receipt)),
    receipt: receipt,
  );
}

/// Adapter dari model cash [DailyReport] ke Z-report (dipakai layar kas).
Future<bool> printZReportFromDaily({
  required String businessName,
  required String dateLabel,
  required DailyReport rep,
  ReceiptSettings? receipt,
}) {
  return printZReport(
    businessName: businessName,
    dateLabel: dateLabel,
    receipt: receipt,
    methods: rep.payments
        .map((p) => MethodLine(code: p.methodCode, label: p.label, amount: p.amount))
        .toList(),
    totalReceived: rep.totalReceived,
    products: rep.products.map((p) => ProductLine(name: p.name, qty: p.qty)).toList(),
    totalItems: rep.totalItems,
    transactionsCompleted: rep.transactionsCompleted,
    transactionsUnpaid: rep.transactionsUnpaid,
  );
}
