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

/// Susun body Z-report SATU SESI (rekonsiliasi laci) monospace.
String buildSessionZReportBody({
  required CashSession s,
  String kasir = '',
}) {
  final now = DateTime.now();
  String clock(DateTime? d) =>
      d == null ? '-' : '${d.toLocal().hour.toString().padLeft(2, '0')}:${d.toLocal().minute.toString().padLeft(2, '0')}';
  String day(DateTime? d) =>
      d == null ? '-' : '${d.toLocal().day} ${_months[d.toLocal().month]} ${d.toLocal().year}';
  final t = s.totals;
  final expected = s.isOpen ? s.expected : (s.expected != 0 ? s.expected : s.openingFloat + t.sales + t.cashIn - t.cashOut);
  final b = StringBuffer();
  b.writeln(s.isOpen ? 'Z-REPORT (BERJALAN)' : 'Z-REPORT');
  b.writeln('');
  b.writeln(_ln('Tanggal', day(s.openedAt)));
  if (kasir.isNotEmpty) b.writeln(_ln('Kasir', kasir));
  b.writeln(_ln('Buka', clock(s.openedAt)));
  b.writeln(_ln('Tutup', s.isOpen ? '- berjalan' : clock(s.closedAt)));
  b.writeln(_ln('Dicetak', '${now.day} ${_months[now.month]} ${now.year}, ${clock(now)}'));
  b.writeln('');
  b.writeln('REKONSILIASI LACI');
  b.writeln(_ln('Modal awal', rupiah(s.openingFloat)));
  b.writeln(_ln('Penjualan tunai', rupiah(t.sales)));
  b.writeln(_ln('Kas masuk', rupiah(t.cashIn)));
  b.writeln(_ln('Kas keluar', '- ${rupiah(t.cashOut)}'));
  b.writeln(_ln('Kas seharusnya', rupiah(expected)));
  if (!s.isOpen) {
    b.writeln(_ln('Hitung fisik', rupiah(s.counted ?? 0)));
    b.writeln(_ln('Selisih', rupiah(s.variance ?? 0)));
  }
  // Penjualan shift per metode (Tunai/QRIS/dll) — inti rekonsiliasi.
  if (s.payments.isNotEmpty) {
    b.writeln('');
    b.writeln('PENJUALAN PER METODE');
    var totPay = 0;
    for (final m in s.payments) {
      totPay += m.amount;
      b.writeln(_ln(m.label, rupiah(m.amount)));
    }
    b.writeln(_ln('Total penjualan', rupiah(totPay)));
  }
  // Detail item terjual (produk kasir + resource booking, mode-aware).
  if (s.sales.isNotEmpty) {
    b.writeln('');
    b.writeln('DETAIL ITEM TERJUAL');
    var totQty = 0;
    var totAmt = 0;
    for (final ln in s.sales) {
      totQty += ln.qty;
      totAmt += ln.amount;
      final amt = rupiah(ln.amount);
      var left = '${ln.qty}x ${ln.name}';
      final maxLeft = 32 - amt.length - 1;
      if (maxLeft > 3 && left.length > maxLeft) {
        left = '${left.substring(0, maxLeft - 2)}..';
      }
      b.writeln(_ln(left, amt));
      if (ln.method.isNotEmpty) b.writeln('   ${ln.method}');
    }
    b.writeln(_ln('Total ($totQty item)', rupiah(totAmt)));
  }
  if (t.drawerOpen > 0) {
    b.writeln('');
    b.writeln(_ln('Laci dibuka manual', '${t.drawerOpen}x'));
  }
  return b.toString();
}

/// Cetak Z-report satu sesi. True bila tercetak.
Future<bool> printSessionZReport({
  required String businessName,
  required CashSession session,
  String kasir = '',
}) async {
  return ThermalPrinter.instance.printReceipt(
    title: businessName.trim().isEmpty ? 'Z-REPORT' : businessName.trim(),
    body: buildSessionZReportBody(s: session, kasir: kasir),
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
