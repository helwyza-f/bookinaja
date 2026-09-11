import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../utils/z_report_print.dart';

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
  bool _cashOnly = false; // toggle rincian: false=semua metode, true=tunai saja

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
      final ok = await printSessionZReport(businessName: biz, session: s, kasir: widget.kasir, cashOnly: _cashOnly);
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
    final expected = open ? s.expected : (s.expected != 0 ? s.expected : s.openingFloat + t.sales + t.cashIn - t.cashOut);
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
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [BK.accent, Color.lerp(BK.accent, Colors.black, 0.18)!], // design-ok: gradasi hero brand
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
            _row('Kas masuk', 'Rp ${rupiah(t.cashIn)}'),
            _row('Kas keluar', '− Rp ${rupiah(t.cashOut)}'),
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
          _statusBar(BK.liveSoft, BK.live, Icons.check_circle_rounded, 'Kas cocok — selisih Rp 0')
        else
          _statusBar(BK.critSoft, BK.crit, Icons.warning_amber_rounded,
              'Ada selisih ${variance < 0 ? '−' : ''}Rp ${rupiah(variance.abs())} — perlu ditinjau'),

        // Rincian item terjual selama shift (qty + amount) — melengkapi
        // rekonsiliasi kas. Toggle: SEMUA metode vs TUNAI saja.
        if (s.sales.isNotEmpty || s.salesCash.isNotEmpty) ...[
          const SizedBox(height: 16),
          Row(children: [
            Expanded(
              child: Text('TERJUAL DI SHIFT INI',
                  style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
            ),
            _scopeToggle(),
          ]),
          const SizedBox(height: 8),
          Builder(builder: (_) {
            final lines = _cashOnly ? s.salesCash : s.sales;
            if (lines.isEmpty) {
              return _statusBar(BK.card2, BK.ink2, Icons.payments_outlined,
                  'Tak ada penjualan tunai di shift ini.');
            }
            return BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              child: Column(children: [
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(children: [
                    Expanded(
                      child: Text(
                        _cashOnly ? 'Dibayar tunai' : 'Semua metode',
                        style: BKText.captionN.copyWith(color: BK.ink3),
                      ),
                    ),
                    Text(
                      '${lines.fold<int>(0, (a, e) => a + e.qty)} item · Rp ${rupiah(lines.fold<int>(0, (a, e) => a + e.amount))}',
                      style: BKText.captionN.copyWith(fontWeight: FontWeight.w800, color: BK.ink2),
                    ),
                  ]),
                ),
                const Divider(height: 1, color: BK.line),
                for (final ln in lines)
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
                          if (ln.type.isNotEmpty)
                            Text(ln.type, style: BKText.hintN),
                        ]),
                      ),
                      const SizedBox(width: 10),
                      Text('Rp ${rupiah(ln.amount)}',
                          style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                    ]),
                  ),
              ]),
            );
          }),
        ],

        if (t.drawerOpen > 0) ...[
          const SizedBox(height: 16),
          Text('KONTROL', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          BKCard(child: _row('Laci dibuka manual', '${t.drawerOpen}×')),
        ],

        // Mutasi kas manual
        if (_moves.where((m) => m.kind == 'cash_in' || m.kind == 'cash_out').isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('MUTASI KAS', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
            child: Column(children: [
              for (final m in _moves.where((m) => m.kind == 'cash_in' || m.kind == 'cash_out'))
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(children: [
                    Expanded(
                      child: Text(m.reason.isEmpty ? (m.kind == 'cash_in' ? 'Kas masuk' : 'Kas keluar') : m.reason,
                          style: BKText.bodyMd),
                    ),
                    Text('${m.kind == 'cash_out' ? '− ' : ''}Rp ${rupiah(m.amount)}',
                        style: BKText.bodyStrong.copyWith(
                            fontWeight: FontWeight.w800, color: m.kind == 'cash_out' ? BK.crit : BK.ink)),
                  ]),
                ),
            ]),
          ),
        ],
      ],
    );
  }

  // Toggle lingkup rincian: Semua metode vs Tunai saja.
  Widget _scopeToggle() {
    Widget seg(String label, bool active, VoidCallback onTap) => GestureDetector(
          onTap: active ? null : onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
            decoration: BoxDecoration(
              color: active ? BK.accent : Colors.transparent,
              borderRadius: BorderRadius.circular(BK.rPill),
            ),
            child: Text(label,
                style: BKText.captionN.copyWith(
                    fontWeight: FontWeight.w800, color: active ? Colors.white : BK.ink3)),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.rPill),
        border: Border.all(color: BK.line),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        seg('Semua', !_cashOnly, () => setState(() => _cashOnly = false)),
        seg('Tunai', _cashOnly, () => setState(() => _cashOnly = true)),
      ]),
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
    final t = openedAt?.toLocal();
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
