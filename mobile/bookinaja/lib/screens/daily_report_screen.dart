import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../services/thermal_printer.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';

/// Laporan Harian (tutup buku per hari) — ringkasan penerimaan per metode bayar,
/// produk terjual, dan jumlah transaksi. Mandiri: tak butuh sesi kas aktif.
class DailyReportScreen extends StatefulWidget {
  const DailyReportScreen({super.key});

  @override
  State<DailyReportScreen> createState() => _DailyReportScreenState();
}

class _DailyReportScreenState extends State<DailyReportScreen> {
  DateTime _day = DateTime.now();
  bool _loading = true;
  String? _error;
  DailyReport? _rep;

  @override
  void initState() {
    super.initState();
    _load();
  }

  String get _dateStr =>
      '${_day.year.toString().padLeft(4, '0')}-${_day.month.toString().padLeft(2, '0')}-${_day.day.toString().padLeft(2, '0')}';

  bool get _isToday {
    final now = DateTime.now();
    return _day.year == now.year && _day.month == now.month && _day.day == now.day;
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rep = await context.read<CashRepository>().dailyReport(date: _dateStr);
      if (!mounted) return;
      setState(() {
        _rep = rep;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e'.replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  bool _printing = false;

  // Baris monospace 32 kolom (kertas 58mm): label kiri, nilai kanan.
  static String _ln(String left, String right) {
    const w = 32;
    if (right.isEmpty) return left;
    final pad = w - left.length - right.length;
    if (pad < 1) return '$left $right';
    return left + ' ' * pad + right;
  }

  Future<void> _print() async {
    final rep = _rep;
    if (rep == null) return;
    setState(() => _printing = true);
    try {
      final now = DateTime.now();
      final printedAt =
          '${now.day} ${_months[now.month]} ${now.year}, ${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
      final bizName = context.read<AuthController>().workspace?.name.trim() ?? '';

      final b = StringBuffer();
      b.writeln('LAPORAN HARIAN');
      b.writeln('');
      b.writeln(_ln('Tanggal', _dateStr));
      b.writeln(_ln('Dicetak', printedAt));
      b.writeln('');
      b.writeln('PENERIMAAN');
      if (rep.payments.isEmpty) {
        b.writeln('(tidak ada)');
      } else {
        for (final p in rep.payments) {
          b.writeln(_ln(p.label, rupiah(p.amount)));
        }
      }
      b.writeln(_ln('Total', rupiah(rep.totalReceived)));
      b.writeln('');
      b.writeln('TRANSAKSI');
      b.writeln(_ln('Selesai', '${rep.transactionsCompleted}'));
      if (rep.transactionsUnpaid > 0) {
        b.writeln(_ln('Belum bayar', '${rep.transactionsUnpaid}'));
      }
      if (rep.products.isNotEmpty) {
        b.writeln('');
        b.writeln('PRODUK TERJUAL');
        for (final p in rep.products) {
          b.writeln(_ln(p.name, '${p.qty}'));
        }
        b.writeln(_ln('Total item', '${rep.totalItems}'));
      }

      final ok = await ThermalPrinter.instance.printReceipt(
        title: bizName.isEmpty ? 'LAPORAN HARIAN' : bizName,
        body: b.toString(),
      );
      if (!mounted) return;
      ok
          ? BkToast.success(context, 'Laporan tercetak')
          : BkToast.error(context, 'Printer belum terhubung', subtitle: 'Sambungkan printer thermal lalu coba lagi.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  void _shiftDay(int deltaDays) {
    final next = _day.add(Duration(days: deltaDays));
    if (next.isAfter(DateTime.now())) return; // tak boleh ke masa depan
    setState(() => _day = next);
    _load();
  }

  static const _months = [
    '', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
  ];
  String get _dayLabel => _isToday ? 'Hari ini' : '${_day.day} ${_months[_day.month]} ${_day.year}';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Laporan Harian',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
        actions: [
          IconButton(
            tooltip: 'Cetak',
            onPressed: (_loading || _printing || _rep == null) ? null : _print,
            icon: _printing
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.print_outlined, color: BK.ink),
          ),
        ],
      ),
      body: Column(children: [
        _dateBar(),
        Expanded(child: _body()),
      ]),
    );
  }

  Widget _dateBar() {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
      child: Row(children: [
        _navBtn(Icons.chevron_left_rounded, () => _shiftDay(-1)),
        Expanded(
          child: Center(
            child: Text(_dayLabel,
                style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: BK.ink)),
          ),
        ),
        _navBtn(Icons.chevron_right_rounded, _isToday ? null : () => _shiftDay(1)),
      ]),
    );
  }

  Widget _navBtn(IconData icon, VoidCallback? onTap) => IconButton(
        onPressed: onTap,
        icon: Icon(icon, color: onTap == null ? BK.ink3 : BK.ink),
        splashRadius: 22,
      );

  Widget _body() {
    if (_loading) return const BKSettingsSkeleton(groups: 2);
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.wifi_off_rounded, size: 40, color: BK.crit),
            const SizedBox(height: 10),
            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: BK.ink2)),
            const SizedBox(height: 14),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _load,
              child: const Text('Coba lagi'),
            ),
          ]),
        ),
      );
    }
    final rep = _rep ?? const DailyReport();
    final empty = rep.totalReceived == 0 && rep.products.isEmpty && rep.transactionsCompleted == 0 && rep.transactionsUnpaid == 0;
    if (empty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Belum ada transaksi pada hari ini.',
              textAlign: TextAlign.center, style: TextStyle(color: BK.ink3, fontSize: 13.5)),
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
        children: [
          _summaryRow(rep),
          const SizedBox(height: 14),
          if (context.isTablet)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: _paymentsCard(rep)),
                const SizedBox(width: 14),
                Expanded(child: _productsCard(rep)),
              ],
            )
          else ...[
            _paymentsCard(rep),
            const SizedBox(height: 14),
            _productsCard(rep),
          ],
        ],
      ),
    );
  }

  Widget _summaryRow(DailyReport rep) => Row(children: [
        Expanded(child: _statTile('Total penerimaan', rupiah(rep.totalReceived), BK.accent, Icons.account_balance_wallet_rounded)),
        const SizedBox(width: 10),
        Expanded(child: _statTile('Transaksi selesai', '${rep.transactionsCompleted}', BK.ink, Icons.receipt_long_rounded)),
        if (rep.transactionsUnpaid > 0) ...[
          const SizedBox(width: 10),
          Expanded(child: _statTile('Belum bayar', '${rep.transactionsUnpaid}', BK.crit, Icons.warning_amber_rounded)),
        ],
      ]);

  Widget _statTile(String label, String value, Color color, IconData icon) => Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(BK.rLg),
          border: Border.all(color: color.withValues(alpha: 0.15)),
        ),
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              right: -8,
              top: -8,
              child: Icon(icon, size: 56, color: color.withValues(alpha: 0.12)),
            ),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(
                children: [
                  Icon(icon, size: 15, color: color),
                  const SizedBox(width: 6),
                  Expanded(child: Text(label, style: TextStyle(fontSize: 12, color: color, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis)),
                ],
              ),
              const SizedBox(height: 10),
              Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: color)),
            ]),
          ],
        ),
      );

  Widget _paymentsCard(DailyReport rep) => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _cardTitle('PENERIMAAN'),
          const SizedBox(height: 6),
          if (rep.payments.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('Belum ada penerimaan.', style: TextStyle(color: BK.ink3, fontSize: 12.5)),
            )
          else
            ...rep.payments.map((p) => _lineRow(p.label, rupiah(p.amount))),
          const Divider(height: 20, color: BK.line),
          _lineRow('Total', rupiah(rep.totalReceived), bold: true),
        ]),
      );

  Widget _productsCard(DailyReport rep) => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _cardTitle('PRODUK TERJUAL'),
          const SizedBox(height: 6),
          if (rep.products.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('Belum ada produk terjual.', style: TextStyle(color: BK.ink3, fontSize: 12.5)),
            )
          else
            ...rep.products.map((p) => _lineRow(p.name, '${p.qty}')),
          const Divider(height: 20, color: BK.line),
          _lineRow('Total item', '${rep.totalItems}', bold: true),
        ]),
      );

  Widget _cardTitle(String t) => Text(t,
      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3));

  Widget _lineRow(String left, String right, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          Expanded(
            child: Text(left,
                style: TextStyle(
                    fontSize: 13.5, color: BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w500)),
          ),
          const SizedBox(width: 10),
          Text(right,
              style: TextStyle(
                  fontSize: 13.5, color: BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w700)),
        ]),
      );
}
