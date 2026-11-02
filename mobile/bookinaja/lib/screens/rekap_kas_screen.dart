import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../state/auth_controller.dart';
import '../utils/report_section_export.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import 'z_report_screen.dart';

const _kMon = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const _kMonShort = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
/// Bar bulan sebagai AppBar bottom (pil + panah) — lebar-penuh, selaras dgn
/// header periode di layar Laporan lain.
class _MonthBar extends StatelessWidget implements PreferredSizeWidget {
  final String label;
  final VoidCallback onPrev;
  final VoidCallback? onNext;
  const _MonthBar({required this.label, required this.onPrev, this.onNext});

  @override
  Size get preferredSize => const Size.fromHeight(52);

  @override
  Widget build(BuildContext context) {
    return Padding(
          padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
          child: Row(children: [
            Expanded(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.rPill),
                  border: Border.all(color: BK.line),
                ),
                child: Row(children: [
                  const Icon(Icons.calendar_month_rounded, size: 15, color: BK.ink3),
                  const SizedBox(width: 8),
                  Text(label, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                ]),
              ),
            ),
            const SizedBox(width: 8),
            _navBtn(Icons.chevron_left_rounded, onPrev),
            _navBtn(Icons.chevron_right_rounded, onNext),
          ]),
    );
  }

  Widget _navBtn(IconData icon, VoidCallback? onTap) => Container(
        margin: const EdgeInsets.only(left: 4),
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r10), border: Border.all(color: BK.line)),
        child: IconButton(
          onPressed: onTap,
          icon: Icon(icon, color: onTap == null ? BK.ink3 : BK.ink, size: 20),
          visualDensity: VisualDensity.compact,
        ),
      );
}

/// Rekap Kas & Shift — riwayat sesi kas dikelompokkan per tanggal, tiap baris =
/// satu sesi (shift). Label Pagi/Malam & kasir diturunkan dari data sesi. Ketuk
/// → Z-Report sesi itu. Pemilih bulan di header (bukan periode omzet).
class RekapKasScreen extends StatefulWidget {
  const RekapKasScreen({super.key});
  @override
  State<RekapKasScreen> createState() => _RekapKasScreenState();
}

class _RekapKasScreenState extends State<RekapKasScreen> {
  late DateTime _month; // hari-1 bulan aktif (lokal)
  bool _loading = true;
  String? _error;
  List<CashSessionRow> _rows = const [];

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _month = DateTime(now.year, now.month, 1);
    _load();
  }

  String get _monthQuery => '${_month.year}-${_month.month.toString().padLeft(2, '0')}';
  bool get _canGoNext {
    final now = DateTime.now();
    return _month.isBefore(DateTime(now.year, now.month, 1));
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await context.read<CashRepository>().sessions(month: _monthQuery);
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  void _shiftMonth(int delta) {
    setState(() => _month = DateTime(_month.year, _month.month + delta, 1));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final closedCount = _rows.where((r) => !r.isOpen).length;
    final varianceSum = _rows.fold<int>(0, (s, r) => s + (r.variance ?? 0));
    final bottomPad = MediaQuery.of(context).padding.bottom + 24;

    final body = _loading
        ? const Center(child: CircularProgressIndicator())
        : (_error != null
            ? _errorState()
            : (_rows.isEmpty
                ? _emptyState()
                : ListView(
                    padding: EdgeInsets.fromLTRB(16, 6, 16, bottomPad),
                    children: [
                      ..._groupedByDate(),
                      const SizedBox(height: 18),
                      Text('BULAN INI', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                      const SizedBox(height: 8),
                      BKCard(
                        child: Column(children: [
                          _summaryRow('Sesi tutup buku', '$closedCount sesi'),
                          _summaryRow('Selisih terakumulasi',
                              '${varianceSum < 0 ? '− ' : ''}Rp ${rupiah(varianceSum.abs())}',
                              color: varianceSum == 0 ? null : BK.crit),
                        ]),
                      ),
                    ],
                  )));

    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        elevation: 0,
        centerTitle: false,
        title: const Text('Rekap Kas & Shift', style: BKText.title),
        actions: [
          // Pilih format → dokumen sama dgn export Rekap Kas web.
          PopupMenuButton<String>(
            tooltip: 'Export Rekap Kas (PDF/Excel)',
            enabled: _rows.isNotEmpty,
            icon: const Icon(Icons.ios_share_rounded, color: BK.ink2, size: 20),
            onSelected: (fmt) {
              final doc = cashSessionsDoc(
                businessName: context.read<AuthController>().workspace?.name ?? '',
                month: _month,
                rows: _rows,
              );
              fmt == 'pdf' ? exportSectionPdf(context, doc) : exportSectionXlsx(context, doc);
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'pdf', child: Text('PDF')),
              PopupMenuItem(value: 'xlsx', child: Text('Excel (.xlsx)')),
            ],
          ),
        ],
        bottom: _MonthBar(
          label: '${_kMon[_month.month]} ${_month.year}',
          onPrev: () => _shiftMonth(-1),
          onNext: _canGoNext ? () => _shiftMonth(1) : null,
        ),
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: _load,
        child: body,
      ),
    ),
    );
  }

  /// Kelompokkan baris (sudah DESC) menurut tanggal lokal → header + kartu berisi sesi.
  List<Widget> _groupedByDate() {
    final out = <Widget>[];
    String? curKey;
    List<CashSessionRow> bucket = [];
    void flush() {
      if (bucket.isEmpty) return;
      final first = bucket.first.openedAt?.toLocal();
      final today = DateTime.now();
      final isToday = first != null && first.year == today.year && first.month == today.month && first.day == today.day;
      final dateLabel = first == null ? '-' : '${first.day} ${_kMonShort[first.month]}';
      out.add(Padding(
        padding: const EdgeInsets.fromLTRB(3, 14, 3, 7),
        child: Row(children: [
          Text(isToday ? 'Hari ini · $dateLabel' : dateLabel,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink2)),
          const Spacer(),
          Text(bucket.length == 1 ? '1 sesi' : '${bucket.length} sesi', style: BKText.smallN),
        ]),
      ));
      out.add(BKCard(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
        child: Column(children: [
          for (int i = 0; i < bucket.length; i++) ...[
            _sessionTile(bucket[i]),
            if (i < bucket.length - 1) const Divider(height: 1, color: BK.line),
          ],
        ]),
      ));
      bucket = [];
    }

    for (final r in _rows) {
      final d = r.openedAt?.toLocal();
      final key = d == null ? '-' : '${d.year}-${d.month}-${d.day}';
      if (curKey != null && key != curKey) flush();
      curKey = key;
      bucket.add(r);
    }
    flush();
    return out;
  }

  Widget _sessionTile(CashSessionRow r) {
    final variance = r.variance ?? 0;
    final (statusText, statusColor, statusBg) = r.isOpen
        ? ('Berjalan', BK.accent, BK.accentSoft)
        : (variance == 0
            ? ('Cocok', BK.live, BK.liveSoft)
            : ('${variance < 0 ? '−' : ''}${_shortRp(variance.abs())}', BK.crit, BK.critSoft));
    return InkWell(
      onTap: () => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => ZReportScreen(sessionId: r.id, kasir: r.kasir),
      )),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 11),
        child: Row(children: [
          Container(
            width: 34, height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
            child: Text(r.sessionEmoji, style: const TextStyle(fontSize: 16)),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${r.sessionLabel}${r.kasir.isEmpty ? '' : ' · ${r.kasir}'}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(_timeRange(r), style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp ${rupiah(r.amount)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 3),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(color: statusBg, borderRadius: BorderRadius.circular(BK.r20)),
              child: Text(statusText, style: BKText.micro.copyWith(color: statusColor, fontWeight: FontWeight.w700)),
            ),
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }

  String _timeRange(CashSessionRow r) {
    String clock(DateTime? d) =>
        d == null ? '' : '${d.toLocal().hour.toString().padLeft(2, '0')}:${d.toLocal().minute.toString().padLeft(2, '0')}';
    final from = clock(r.openedAt);
    final to = r.isOpen ? 'berjalan' : clock(r.closedAt);
    return '$from – $to · ${r.txnCount} nota';
  }

  String _shortRp(int v) {
    if (v >= 1000000) return 'Rp ${(v / 1000000).toStringAsFixed(v % 1000000 == 0 ? 0 : 1)}jt';
    if (v >= 1000) return 'Rp ${(v / 1000).round()}rb';
    return 'Rp $v';
  }

  Widget _summaryRow(String left, String right, {Color? color}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(child: Text(left, style: BKText.bodyMd.copyWith(color: BK.ink2))),
          Text(right, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: color ?? BK.ink)),
        ]),
      );

  Widget _emptyState() => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const SizedBox(height: 60),
          StateView(
            mascot: MascotPose.happy,
            icon: Icons.point_of_sale_outlined,
            color: BK.accent,
            title: 'Belum ada sesi kas',
            hint: 'Sesi kas yang dibuka & ditutup pada ${_kMon[_month.month]} ${_month.year} akan muncul di sini.',
          ),
        ],
      );

  Widget _errorState() => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const SizedBox(height: 60),
          StateView(
            mascot: MascotPose.error,
            icon: Icons.wifi_off_rounded,
            color: BK.crit,
            title: 'Gagal memuat',
            hint: _error ?? '',
            action: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _load,
              child: const Text('Coba lagi'),
            ),
          ),
        ],
      );
}
