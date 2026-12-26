import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../models/permissions.dart';
import '../repositories/cash_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../ui/receipt_actions.dart' show loadReceiptSettings;
import '../utils/money_input.dart';
import '../utils/z_report_print.dart';
import '../utils/biz_time.dart';

/// Z-Report satu sesi kas. Dua state:
///  • BERJALAN (sesi terbuka): angka live, belum ada hitung fisik/selisih.
///  • FINAL (sesi tertutup): terkunci, lengkap dengan selisih + cetak ulang.
///
/// Dibuka dari kartu Kas ("Lihat laporan") atau riwayat Rekap Kas. Bila
/// [sessionId] diberikan, data ditarik dari server; [initial] dipakai untuk
/// tampil instan (mis. sesi berjalan yang sudah dipegang kartu kas).
class ZReportScreen extends StatefulWidget {
  const ZReportScreen({super.key, this.sessionId, this.initial, this.kasir = ''});
  final String? sessionId;
  final CashSession? initial;
  final String kasir;

  @override
  State<ZReportScreen> createState() => _ZReportScreenState();
}

class _ZReportScreenState extends State<ZReportScreen> {
  CashSession? _session;
  List<CashMovement> _moves = const [];
  bool _loading = true;
  bool _printing = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _session = widget.initial;
    _load();
  }

  Future<void> _load() async {
    final id = widget.sessionId ?? widget.initial?.id;
    if (id == null || id.isEmpty) {
      setState(() => _loading = false);
      return;
    }
    try {
      final (sess, moves) = await context.read<CashRepository>().sessionReport(id);
      if (!mounted) return;
      setState(() {
        _session = sess;
        _moves = moves;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$e';
      });
    }
  }

  Future<void> _print() async {
    final s = _session;
    if (s == null || _printing) return;
    setState(() => _printing = true);
    try {
      final biz = context.read<AuthController>().workspace?.name ?? '';
      final rs = await loadReceiptSettings(context);
      final ok = await printSessionZReport(
          businessName: biz, session: s, kasir: widget.kasir, receipt: rs);
      if (!mounted) return;
      ok
          ? BkToast.success(context, 'Z-Report tercetak')
          : BkToast.error(context, 'Printer belum terhubung',
              subtitle: 'Sambungkan printer thermal lalu coba lagi.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  /// Koreksi hitung fisik shift yang sudah ditutup (owner salah ketik uang laci
  /// saat closing). "Kas seharusnya" tidak bisa diubah (angka sistem); yang
  /// dibetulkan hanya uang fisik, lalu selisih dihitung ulang di server.
  Future<void> _adjustCount(CashSession s) async {
    final expected = s.expected;
    final ctrl = TextEditingController(text: s.counted == null ? '' : '${s.counted}');
    final noteCtrl = TextEditingController();
    bool saving = false;

    await showAdaptiveSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setSheet) {
          final counted = parseThousands(ctrl.text);
          final newVar = counted - expected;
          return Padding(
            padding: EdgeInsets.fromLTRB(
                18,
                16,
                18,
                // Tablet: dialog (showAdaptiveSheet) sudah diangkat Dialog di atas
                // keyboard; HP (bottom sheet) perlu diangkat sendiri.
                (isTabletDevice(sheetCtx) ? 0.0 : MediaQuery.of(sheetCtx).viewInsets.bottom) + 18),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Koreksi hitung fisik', style: BKText.title),
              const SizedBox(height: 4),
              Text('Betulkan uang fisik laci bila salah ketik saat tutup buku. Kas seharusnya (sistem) tidak berubah.',
                  style: BKText.bodySm.copyWith(color: BK.ink2)),
              const SizedBox(height: 16),
              _row('Kas seharusnya (sistem)', 'Rp ${rupiah(expected)}', bold: true),
              const SizedBox(height: 10),
              TextField(
                controller: ctrl,
                keyboardType: TextInputType.number,
                autofocus: true,
                onChanged: (_) => setSheet(() {}),
                style: BKText.bodyStrong,
                decoration: InputDecoration(
                  labelText: 'Hitung fisik (uang di laci)',
                  prefixText: 'Rp ',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)),
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: newVar == 0 ? BK.liveSoft : BK.critSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Row(children: [
                  Icon(newVar == 0 ? Icons.check_circle_rounded : Icons.warning_amber_rounded,
                      size: 18, color: newVar == 0 ? BK.live : BK.crit),
                  const SizedBox(width: 10),
                  Text(
                    newVar == 0
                        ? 'Selisih baru Rp 0, cocok'
                        : 'Selisih baru ${newVar < 0 ? '−' : ''}Rp ${rupiah(newVar.abs())}',
                    style: BKText.bodySm.copyWith(
                        fontWeight: FontWeight.w800, color: newVar == 0 ? BK.live : BK.crit),
                  ),
                ]),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: noteCtrl,
                maxLines: 2,
                minLines: 1,
                style: BKText.bodyMd,
                decoration: InputDecoration(
                  labelText: 'Catatan koreksi (opsional)',
                  hintText: 'mis. salah ketik, kurang satu nol',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)),
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: saving || ctrl.text.trim().isEmpty
                      ? null
                      : () async {
                          setSheet(() => saving = true);
                          try {
                            await context.read<CashRepository>().adjustCount(
                                  s.id,
                                  countedAmount: counted,
                                  note: noteCtrl.text.trim(),
                                );
                            if (sheetCtx.mounted) Navigator.of(sheetCtx).pop();
                            if (!mounted) return;
                            BkToast.success(context, 'Hitung fisik dikoreksi');
                            await _load();
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (sheetCtx.mounted) {
                              BkToast.error(sheetCtx, 'Gagal mengoreksi',
                                  subtitle: '$e'.replaceFirst('Exception: ', ''));
                            }
                          }
                        },
                  child: saving
                      ? const SizedBox(
                          width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Simpan koreksi'),
                ),
              ),
            ]),
          );
        },
      ),
    );
    ctrl.dispose();
    noteCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = _session;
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
        title: const Text('Z-Report', style: BKText.title),
        actions: [
          if (s != null && !s.isOpen && context.read<AuthController>().can(Perm.posCashSettle))
            IconButton(
              tooltip: 'Koreksi hitung fisik',
              onPressed: () => _adjustCount(s),
              icon: const Icon(Icons.edit_note_rounded, color: BK.ink2, size: 22),
            ),
          if (s != null)
            IconButton(
              tooltip: 'Cetak Z-Report',
              onPressed: _printing ? null : _print,
              icon: _printing
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.print_outlined, color: BK.ink2, size: 20),
            ),
        ],
      ),
      body: _loading && s == null
          ? const Center(child: CircularProgressIndicator())
          : (s == null
              ? Center(child: Text(_error ?? 'Sesi tidak ditemukan', style: BKText.bodyMdN))
              : _body(context, s)),
    ),
    );
  }

  Widget _body(BuildContext context, CashSession s) {
    final open = s.isOpen;
    final t = s.totals;
    final expected = open ? s.expected : (s.expected != 0 ? s.expected : s.openingFloat + t.sales + t.cashIn - t.cashOut - t.refund + s.unrecordedCashSales);
    final variance = s.variance ?? 0;
    final emoji = _emoji(s.openedAt);
    final label = _label(s.openedAt);
    final bottomPad = MediaQuery.of(context).padding.bottom + 24;

    return ListView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
      children: [
        // Hero
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: BK.heroGradient, // samakan dgn hero laporan lain (biru brand -> navy)
            ),
            borderRadius: BorderRadius.circular(BK.radius),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Text('$emoji $label${widget.kasir.isEmpty ? '' : ' · ${widget.kasir}'}',
                  style: BKText.bodySm.copyWith(color: Colors.white70)),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(BK.r20)),
                child: Text(open ? '● Berjalan' : (variance == 0 ? '✓ Final' : 'Selisih'),
                    style: BKText.small.copyWith(color: Colors.white)),
              ),
            ]),
            const SizedBox(height: 8),
            Text('Rp ${rupiah(expected)}',
                style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            Text(
              open
                  ? 'Kas seharusnya · sesi berjalan'
                  : (variance == 0 ? 'Kas fisik = sistem · selisih Rp 0' : 'Selisih Rp ${rupiah(variance)}'),
              style: BKText.hintN.copyWith(color: Colors.white70),
            ),
          ]),
        ),
        const SizedBox(height: 16),

        // Rekonsiliasi
        Text('REKONSILIASI LACI', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
        const SizedBox(height: 8),
        BKCard(
          child: Column(children: [
            _row('Modal awal', 'Rp ${rupiah(s.openingFloat)}'),
            _row('Penjualan tunai', 'Rp ${rupiah(t.sales)}'),
            if (s.unrecordedCashSales > 0)
              _row('Tunai di luar sesi', 'Rp ${rupiah(s.unrecordedCashSales)}'),
            _row('Kas masuk', 'Rp ${rupiah(t.cashIn)}'),
            _row('Kas keluar', '− Rp ${rupiah(t.cashOut)}'),
            if (t.refund > 0) _row('Refund tunai', '− Rp ${rupiah(t.refund)}'),
            const Divider(height: 18, color: BK.line),
            _row('Kas seharusnya', 'Rp ${rupiah(expected)}', bold: true),
            if (!open) ...[
              _row('Hitung fisik', 'Rp ${rupiah(s.counted ?? 0)}'),
              _row('Selisih', '${variance < 0 ? '− ' : ''}Rp ${rupiah(variance.abs())}',
                  bold: true, color: variance == 0 ? BK.live : BK.crit),
            ],
          ]),
        ),
        const SizedBox(height: 12),

        // Status bar
        if (open)
          _statusBar(BK.card2, BK.ink2, Icons.schedule_rounded,
              'Hitung fisik & selisih muncul setelah tutup buku')
        else if (variance == 0)
          _statusBar(BK.liveSoft, BK.live, Icons.check_circle_rounded, 'Kas cocok, selisih Rp 0')
        else
          _statusBar(BK.critSoft, BK.crit, Icons.warning_amber_rounded,
              'Ada selisih ${variance < 0 ? '−' : ''}Rp ${rupiah(variance.abs())}, perlu ditinjau'),

        // Penjualan shift PER METODE - inti rekonsiliasi (Tunai = masuk laci).
        if (s.payments.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('PENJUALAN SHIFT · PER METODE',
              style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          BKCard(
            child: Column(children: [
              for (final m in s.payments)
                _row(
                  m.label,
                  'Rp ${rupiah(m.amount)}',
                  color: m.code.toLowerCase() == 'cash' ? BK.live : null,
                ),
              const Divider(height: 18, color: BK.line),
              _row('Total penjualan',
                  'Rp ${rupiah(s.payments.fold<int>(0, (a, e) => a + e.amount))}',
                  bold: true),
            ]),
          ),
        ],

        // Detail item terjual (mode-aware: produk kasir + resource booking).
        if (s.sales.isNotEmpty) ...[
          const SizedBox(height: 16),
          Row(children: [
            Expanded(
              child: Text('DETAIL ITEM TERJUAL',
                  style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
            ),
            Text(
              '${s.sales.fold<int>(0, (a, e) => a + e.qty)} item · Rp ${rupiah(s.sales.fold<int>(0, (a, e) => a + e.amount))}',
              style: BKText.small.copyWith(color: BK.ink3),
            ),
          ]),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
            child: Column(children: [
              for (final ln in s.sales)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    SizedBox(
                      width: 34,
                      child: Text('${ln.qty}×',
                          style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                    ),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(ln.name, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 2),
                        Row(children: [
                          if (ln.type.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: Text(ln.type, style: BKText.hintN),
                            ),
                          if (ln.method.isNotEmpty)
                            Builder(builder: (_) {
                              final cash = ln.method.toLowerCase().contains('cash') ||
                                  ln.method.toLowerCase().contains('tunai');
                              return Container(
                                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                decoration: BoxDecoration(
                                  color: cash ? BK.liveSoft : BK.accentSoft,
                                  borderRadius: BorderRadius.circular(BK.r6),
                                ),
                                child: Text(ln.method,
                                    style: BKText.micro.copyWith(
                                        fontWeight: FontWeight.w800,
                                        color: cash ? BK.live : BK.accent)),
                              );
                            }),
                        ]),
                      ]),
                    ),
                    const SizedBox(width: 10),
                    Text('Rp ${rupiah(ln.amount)}',
                        style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                  ]),
                ),
            ]),
          ),
        ],

        if (_moves.where((m) => m.kind == 'drawer_open').isNotEmpty) ...[
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: Text('BUKA LACI MANUAL', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1))),
            Text('${_moves.where((m) => m.kind == 'drawer_open').length}×',
                style: BKText.small.copyWith(color: BK.ink3)),
          ]),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
            child: Column(children: [
              for (final m in _moves.where((m) => m.kind == 'drawer_open'))
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(children: [
                    Expanded(
                      child: Text(m.createdByName.trim().isEmpty ? '-' : m.createdByName,
                          style: BKText.bodyMd, overflow: TextOverflow.ellipsis),
                    ),
                    Text(_hhmm(m.createdAt), style: BKText.bodySm.copyWith(color: BK.ink3)),
                  ]),
                ),
            ]),
          ),
        ] else if (t.drawerOpen > 0) ...[
          const SizedBox(height: 16),
          Text('KONTROL', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          BKCard(child: _row('Laci dibuka manual', '${t.drawerOpen}×')),
        ],

        // Mutasi kas manual
        if (_moves.where((m) => m.kind == 'cash_in' || m.kind == 'cash_out' || m.kind == 'refund').isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('MUTASI KAS', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
            child: Column(children: [
              for (final m in _moves.where((m) => m.kind == 'cash_in' || m.kind == 'cash_out' || m.kind == 'refund'))
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(children: [
                    Expanded(
                      child: Text(m.reason.isEmpty ? (m.kind == 'cash_in' ? 'Kas masuk' : 'Kas keluar') : m.reason,
                          style: BKText.bodyMd),
                    ),
                    Text('${m.kind == 'cash_in' ? '' : '− '}Rp ${rupiah(m.amount)}',
                        style: BKText.bodyStrong.copyWith(
                            fontWeight: FontWeight.w800, color: m.kind == 'cash_in' ? BK.ink : BK.crit)),
                  ]),
                ),
            ]),
          ),
        ],
      ],
    );
  }

  Widget _statusBar(Color bg, Color fg, IconData icon, String text) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.rSm)),
        child: Row(children: [
          Icon(icon, size: 18, color: fg),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: fg))),
        ]),
      );

  // Jam lokal HH:mm untuk riwayat buka laci. '-' bila tak ada waktu.
  String _hhmm(DateTime? dt) {
    if (dt == null) return '-';
    final l = dt.biz;
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(l.hour)}:${two(l.minute)}';
  }

  Widget _row(String left, String right, {bool bold = false, Color? color}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(
            child: Text(left,
                style: TextStyle(fontSize: 13, color: BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w500)),
          ),
          const SizedBox(width: 10),
          Text(right,
              style: TextStyle(
                  fontSize: 13, color: color ?? BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w700)),
        ]),
      );

  String _label(DateTime? openedAt) {
    final t = openedAt?.biz;
    if (t == null) return 'Sesi';
    final h = t.hour;
    if (h < 11) return 'Pagi';
    if (h < 15) return 'Siang';
    if (h < 18) return 'Sore';
    return 'Malam';
  }

  String _emoji(DateTime? openedAt) {
    switch (_label(openedAt)) {
      case 'Pagi':
        return '🌅';
      case 'Siang':
        return '☀️';
      case 'Sore':
        return '🌤️';
      default:
        return '🌙';
    }
  }
}
