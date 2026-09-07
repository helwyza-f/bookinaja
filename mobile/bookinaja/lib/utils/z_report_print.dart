import '../models/cash.dart';
import '../models/report.dart';
import '../services/thermal_printer.dart';
import '../theme.dart';

const _months = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

// Baris monospace 32 kolom (kertas 58mm): label kiri, nilai kanan.
String _ln(String left, String right) {
  const w = 32;
  if (right.isEmpty) return left;
  final pad = w - left.length - right.length;
  if (pad < 1) return '$left $right';
  return left + ' ' * pad + right;
}

/// Susun body Z-report (laporan harian) monospace dari penerimaan+produk.
String buildZReportBody({
  required String dateLabel,
  required List<MethodLine> methods,
  required int totalReceived,
  required List<ProductLine> products,
  required int totalItems,
  int transactionsCompleted = 0,
  int transactionsUnpaid = 0,
}) {
  final now = DateTime.now();
  final printedAt =
      '${now.day} ${_months[now.month]} ${now.year}, ${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
  final b = StringBuffer();
  b.writeln('LAPORAN HARIAN');
  b.writeln('');
  b.writeln(_ln('Periode', dateLabel));
  b.writeln(_ln('Dicetak', printedAt));
  b.writeln('');
  b.writeln('PENERIMAAN');
  if (methods.isEmpty) {
    b.writeln('(tidak ada)');
  } else {
    for (final m in methods) {
      b.writeln(_ln(m.label, rupiah(m.amount)));
    }
  }
  b.writeln(_ln('Total', rupiah(totalReceived)));
  if (transactionsCompleted > 0 || transactionsUnpaid > 0) {
    b.writeln('');
    b.writeln('TRANSAKSI');
    b.writeln(_ln('Selesai', '$transactionsCompleted'));
    if (transactionsUnpaid > 0) {
      b.writeln(_ln('Belum bayar', '$transactionsUnpaid'));
    }
  }
  if (products.isNotEmpty) {
    b.writeln('');
    b.writeln('PRODUK TERJUAL');
    for (final p in products) {
      b.writeln(_ln(p.name, '${p.qty}'));
    }
    b.writeln(_ln('Total item', '$totalItems'));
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
}) async {
  final body = buildZReportBody(
    dateLabel: dateLabel,
    methods: methods,
    totalReceived: totalReceived,
    products: products,
    totalItems: totalItems,
    transactionsCompleted: transactionsCompleted,
    transactionsUnpaid: transactionsUnpaid,
  );
  return ThermalPrinter.instance.printReceipt(
    title: businessName.trim().isEmpty ? 'LAPORAN HARIAN' : businessName.trim(),
    body: body,
  );
}

/// Adapter dari model cash [DailyReport] ke Z-report (dipakai layar kas).
Future<bool> printZReportFromDaily({
  required String businessName,
  required String dateLabel,
  required DailyReport rep,
}) {
  return printZReport(
    businessName: businessName,
    dateLabel: dateLabel,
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
