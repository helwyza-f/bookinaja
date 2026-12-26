import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../state/auth_controller.dart';
import '../models/permissions.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/app_shell.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../ui/receipt_actions.dart' show loadReceiptSettings;
import '../utils/money_input.dart';
import '../utils/print_prefs.dart';
import '../utils/z_report_print.dart';
import '../widgets/adaptive_page.dart';
import 'cash_pin_sheet.dart';
import 'kasir_order_detail.dart';
import 'reports_screen.dart';
import 'z_report_screen.dart';
import '../utils/biz_time.dart';

/// Sheet operasi kas untuk Kasir: buka laci, buka/tutup shift, kas masuk/keluar.
/// Hanya dipanggil bila fitur cash drawer/sesi kas aktif.
Future<void> showCashSheet(BuildContext context) async {
  final ctrl = context.read<CashController>();
  await ctrl.ensureLoaded();
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: BK.card,
    // Batasi lebar di tablet → sheet ter-center, tak melar penuh (selaras
    // dengan sheet pembayaran).
    constraints: const BoxConstraints(maxWidth: 520),
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
    builder: (_) => ChangeNotifierProvider<CashController>.value(
      value: ctrl,
      child: const _CashSheet(),
    ),
  );
}

/// Isi panel kas - dipakai bersama oleh [_CashSheet] (peek cepat di Kasir) &
/// [CashScreen] (layar penuh dari dashboard). [fromSheet] menentukan perilaku
/// tutup-shift: sheet menutup dirinya dulu sebelum membuka Z-Report; layar tetap
/// terbuka lalu memuat ulang.
class _CashBody extends StatelessWidget {
  const _CashBody({this.fromSheet = false});
  final bool fromSheet;

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<CashController>();
    final s = ctrl.session;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (s != null && s.needsDailyClose) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.crit.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(BK.rSm),
                border: Border.all(color: BK.crit.withValues(alpha: 0.28)),
              ),
              child: Row(children: [
                Icon(Icons.warning_amber_rounded, size: 20, color: BK.crit),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Sesi kemarin belum ditutup. Tutup buku dulu agar tiap hari punya laporan.',
                    style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.35),
                  ),
                ),
              ]),
            ),
            const SizedBox(height: 14),
          ],

          // Buka laci: butuh setelan laci aktif DAN permission pos.cash.drawer
          // (owner-only default; owner & staf berizin bisa membukanya).
          if (ctrl.drawerEnabled && context.watch<AuthController>().can(Perm.posCashDrawer)) ...[
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.accent, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(46)),
              onPressed: () async {
                // PIN aktif → verifikasi dulu sebelum buka laci manual.
                if (ctrl.drawerPinRequired) {
                  final ok = await promptCashPin(context,
                      subtitle: 'Masukkan PIN untuk membuka laci kas.');
                  if (ok != true || !context.mounted) return;
                }
                final ok = await ctrl.openDrawerManual();
                if (!context.mounted) return;
                ok
                    ? BkToast.success(context, 'Laci dibuka')
                    : BkToast.error(context, 'Printer belum terhubung');
              },
              icon: const Icon(Icons.lock_open_rounded, size: 18),
              label: const Text('Buka laci'),
            ),
            if (ctrl.sessionEnabled) const SizedBox(height: 14),
          ],

          if (ctrl.sessionEnabled) ...[
            if (s == null) _noShift(context, ctrl) else _openShift(context, ctrl, s),
          ],

          const SizedBox(height: 8),
          // Ada sesi berjalan → "Lihat laporan" langsung ke Z-Report sesi itu
          // (mode berjalan). Tanpa sesi → buka Laporan (tab/route) seperti biasa.
          if (s != null)
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: BK.accent, minimumSize: const Size.fromHeight(44)),
              onPressed: () {
                final rootNav = Navigator.of(context, rootNavigator: true);
                Navigator.of(context).pop();
                rootNav.push(MaterialPageRoute(
                  builder: (_) => ZReportScreen(sessionId: s.id, initial: s),
                ));
              },
              icon: const Icon(Icons.insights_outlined, size: 18),
              label: const Text('Lihat laporan'),
            )
          else
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: BK.accent, minimumSize: const Size.fromHeight(44)),
              onPressed: () {
                // Bila Laporan tersedia sebagai tab (mode pos_only), pindah ke tab
                // itu agar tampilan konsisten dgn nav - bukan push route duplikat.
                final rootNav = Navigator.of(context, rootNavigator: true);
                final asTab = ShellNav.instance.hasTab('Laporan');
                if (asTab) {
                  rootNav.popUntil((route) => route.isFirst);
                  ShellNav.instance.requestTab('Laporan');
                } else {
                  Navigator.of(context).pop();
                  rootNav.push(MaterialPageRoute(builder: (_) => const ReportsScreen()));
                }
              },
              icon: const Icon(Icons.insights_outlined, size: 18),
              label: const Text('Lihat laporan'),
            ),
        ]);
  }

  Widget _noShift(BuildContext context, CashController ctrl) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
        child: Text('Belum ada shift kas terbuka. Buka shift untuk mulai mencatat kas.',
            style: BKText.captionN.copyWith(height: 1.35)),
      ),
      const SizedBox(height: 12),
      FilledButton.icon(
        style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
        onPressed: () async {
          final amount = await _askAmount(context, title: 'Buka shift', label: 'Modal awal (float)', allowZero: true);
          if (amount == null || !context.mounted) return;
          try {
            await ctrl.openSession(openingFloat: amount);
            if (context.mounted) BkToast.success(context, 'Shift dibuka');
          } catch (e) {
            if (context.mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
          }
        },
        icon: const Icon(Icons.play_circle_outline_rounded, size: 18),
        label: const Text('Buka shift'),
      ),
    ]);
  }

  Widget _openShift(BuildContext context, CashController ctrl, CashSession s) {
    // Gerbang tutup-dulu (Level 1): sesi yang melewati batas hari & owner
    // mewajibkan tutup harian hanya boleh DITUTUP - kas masuk/keluar dinonaktifkan
    // sampai sesi kemarin ditutup (menghasilkan Z-report harian). Tidak memblokir
    // penjualan POS; hanya operasi sesi kas.
    final gated = s.needsDailyClose;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
        child: Column(children: [
          if (s.openedAt != null) ...[
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text('Shift dibuka', style: BKText.bodySm.copyWith(color: BK.ink3)),
              Text(_fmtDateTime(s.openedAt!),
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
            ]),
            const Divider(height: 18, color: BK.line),
          ],
          _row('Modal awal', s.openingFloat),
          _row('Penjualan tunai', s.totals.sales),
          _row('Kas masuk', s.totals.cashIn),
          _row('Kas keluar', -s.totals.cashOut),
          if (s.totals.refund > 0) _row('Refund tunai', -s.totals.refund),
          const Divider(height: 18, color: BK.line),
          _row('Kas seharusnya', s.expected, bold: true),
        ]),
      ),
      const SizedBox(height: 12),
      if (gated) ...[
        Text(
          'Sesi ini dibuka hari sebelumnya. Tutup buku dulu untuk mengunci laporan '
          'harian, lalu buka sesi baru untuk hari ini.',
          style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
        ),
        const SizedBox(height: 12),
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
          onPressed: () => _closeShift(context, ctrl, s),
          icon: const Icon(Icons.event_available_outlined, size: 18),
          label: const Text('Tutup buku kemarin'),
        ),
      ] else ...[
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.live, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(44)),
              onPressed: () => _movement(context, ctrl, isIn: true),
              icon: const Icon(Icons.south_west_rounded, size: 17),
              label: const Text('Kas masuk'),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.crit, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(44)),
              onPressed: () => _movement(context, ctrl, isIn: false),
              icon: const Icon(Icons.north_east_rounded, size: 17),
              label: const Text('Kas keluar'),
            ),
          ),
        ]),
        const SizedBox(height: 10),
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.ink, minimumSize: const Size.fromHeight(48)),
          onPressed: () => _closeShift(context, ctrl, s),
          icon: const Icon(Icons.stop_circle_outlined, size: 18),
          label: const Text('Tutup shift'),
        ),
      ],
    ]);
  }

  Future<void> _movement(BuildContext context, CashController ctrl, {required bool isIn}) async {
    final title = isIn ? 'Kas masuk' : 'Kas keluar';
    final amount = await _askAmount(context, title: title, label: 'Jumlah');
    if (amount == null || amount <= 0 || !context.mounted) return;
    // Kas keluar wajib beralasan (jejak audit) - kas masuk boleh dilewati.
    final reason = await _askText(
      context,
      title: '$title: alasan',
      label: 'Contoh: setor tunai / beli galon',
      required: !isIn,
    );
    if (!context.mounted) return;
    if (!isIn && (reason == null || reason.isEmpty)) return; // batal / tanpa alasan
    try {
      isIn ? await ctrl.cashIn(amount, reason: reason ?? '') : await ctrl.cashOut(amount, reason: reason ?? '');
      if (context.mounted) BkToast.success(context, '$title tercatat');
    } catch (e) {
      if (context.mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  /// Dialog peringatan: true = tetap tutup shift; false/null = selesaikan dulu.
  Future<bool?> _confirmOpenBills(BuildContext context, OpenBillsSummary ob) {
    String since(DateTime? t) {
      if (t == null) return '';
      final m = DateTime.now().difference(t).inMinutes;
      if (m < 60) return '$m mnt';
      if (m < 1440) return '${m ~/ 60} jam';
      return '${m ~/ 1440} hari';
    }

    return showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Row(children: [
          Icon(Icons.warning_amber_rounded, color: BK.pend),
          SizedBox(width: 8),
          Expanded(child: Text('Masih ada transaksi terbuka', style: BKText.title)),
        ]),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Sebaiknya selesaikan dulu sebelum tutup shift supaya rekap kas & tagihan rapi.',
                  style: BKText.bodyMdN.copyWith(height: 1.4)),
              const SizedBox(height: 12),
              if (ob.count > 0)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r10)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${ob.count} bon terbuka · Rp ${rupiah(ob.total)}', style: BKText.bodyStrong),
                    if (ob.outstanding > 0) Text('Belum dibayar Rp ${rupiah(ob.outstanding)}', style: BKText.hintN),
                  ]),
                ),
              if (ob.pendingVerification > 0) ...[
                const SizedBox(height: 8),
                Text('${ob.pendingVerification} pembayaran menunggu verifikasi', style: BKText.bodyMdN),
              ],
              if (ob.items.isNotEmpty) ...[
                const SizedBox(height: 8),
                for (final b in ob.items)
                  InkWell(
                    onTap: () {
                      Navigator.of(dctx).pop(false);
                      Navigator.of(context, rootNavigator: true).push(adaptiveRoute(KasirOrderDetailScreen(orderId: b.id)));
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(b.label.isEmpty ? b.orderNumber : b.label,
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
                            Text('${b.orderNumber} · ${since(b.createdAt)}', style: BKText.hintN),
                          ]),
                        ),
                        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text('Rp ${rupiah(b.total)}', style: BKText.bodyStrong),
                          Text(b.balanceDue > 0 ? 'sisa Rp ${rupiah(b.balanceDue)}' : 'lunas, belum ditutup',
                              style: BKText.hintN.copyWith(color: b.balanceDue > 0 ? BK.crit : BK.live)),
                        ]),
                      ]),
                    ),
                  ),
              ],
            ]),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            child: const Text('Tetap tutup shift'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dctx, false),
            child: const Text('Selesaikan dulu'),
          ),
        ],
      ),
    );
  }

  Future<void> _closeShift(BuildContext context, CashController ctrl, CashSession s) async {
    // Peringatan bon terbuka / pembayaran menunggu verifikasi (tidak memblokir).
    final ob = await ctrl.openBills();
    if (!context.mounted) return;
    if (ob.hasWarning) {
      final proceed = await _confirmOpenBills(context, ob);
      if (proceed != true || !context.mounted) return;
    }
    final counted = await _askAmount(context, title: 'Tutup shift', label: 'Kas fisik terhitung', allowZero: true);
    if (counted == null || !context.mounted) return;
    final ws = context.read<AuthController>().workspace;
    final bizName = ws?.name ?? '';
    // Hormati preferensi lokal: owner bisa mematikan auto-cetak Z-Report dari
    // Setelan Nota (per-perangkat). Dibaca sebelum close agar context aman.
    final autoPrintZ = await PrintPrefs.zReportAutoPrint(ws?.id ?? '');
    if (!context.mounted) return;
    try {
      final closed = await ctrl.closeSession(countedAmount: counted);
      // Setelan nota tenant (logo/alamat/footer) agar Z-Report ber-header identik struk.
      final rs = context.mounted ? await loadReceiptSettings(context) : null;
      // Auto-cetak Z-Report final (best-effort - no-op bila printer tak terhubung),
      // hanya bila diaktifkan.
      if (autoPrintZ) {
        unawaited(printSessionZReport(businessName: bizName, session: closed, receipt: rs));
      }
      if (!context.mounted) return;
      // Tangkap navigator root SEBELUM pop; context sheet defunct setelah pop.
      final rootNav = Navigator.of(context, rootNavigator: true);
      // Dari sheet: tutup sheet dulu. Dari layar Kas: biarkan layar terbuka
      // (sesi jadi null → panel otomatis kembali ke "buka shift").
      if (fromSheet) Navigator.of(context).pop();
      // Tutup buku → langsung tampilkan Z-Report final (nyambung: tutup + lihat
      // hasil). Punya tombol cetak ulang + rekonsiliasi lengkap.
      rootNav.push(MaterialPageRoute(
        builder: (_) => ZReportScreen(sessionId: closed.id, initial: closed),
      ));
    } catch (e) {
      if (context.mounted) BkToast.error(context, 'Gagal menutup shift', subtitle: '$e');
    }
  }

  Widget _row(String label, int amount, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(label, style: TextStyle(fontSize: 12.5, color: bold ? BK.ink : BK.ink3, fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
          Text('Rp ${rupiah(amount)}',
              style: TextStyle(fontSize: 13, color: BK.ink, fontWeight: bold ? FontWeight.w900 : FontWeight.w700)),
        ]),
      );
}

/// Peek cepat kas (bottom sheet) - dipanggil dari header Kasir saat alur POS.
class _CashSheet extends StatelessWidget {
  const _CashSheet();

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(
            child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill))),
          ),
          const SizedBox(height: 14),
          Text('Kas', style: BKText.t17.copyWith(fontWeight: FontWeight.w900)),
          const SizedBox(height: 14),
          const _CashBody(fromSheet: true),
        ]),
      ),
    );
  }
}

/// Layar Kas penuh - dibuka dari aksi cepat dashboard. Beda dari [_CashSheet]:
/// punya app bar, riwayat mutasi hari ini, dan ruang lebih. Isi operasi kas
/// berbagi [_CashBody].
class CashScreen extends StatefulWidget {
  const CashScreen({super.key});

  @override
  State<CashScreen> createState() => _CashScreenState();
}

class _CashScreenState extends State<CashScreen> {
  bool _loadingMoves = false;
  List<CashMovement> _moves = const [];
  String _movesSig = ''; // tanda-tangan sesi+total → muat ulang saat berubah

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _refresh());
  }

  Future<void> _refresh() async {
    await context.read<CashController>().ensureLoaded(force: true);
    if (mounted) await _loadMoves();
  }

  Future<void> _loadMoves() async {
    final s = context.read<CashController>().session;
    if (s == null) {
      setState(() {
        _moves = const [];
        _movesSig = '';
      });
      return;
    }
    setState(() {
      _loadingMoves = true;
      _movesSig = _sigFor(s); // optimistis → hindari loop reload bila gagal
    });
    try {
      final (_, moves) = await context.read<CashRepository>().sessionReport(s.id);
      if (!mounted) return;
      setState(() {
        _moves = moves;
        _loadingMoves = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingMoves = false);
    }
  }

  String _sigFor(CashSession s) => '${s.id}:${s.totals.sales}:${s.totals.cashIn}:${s.totals.cashOut}';

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<CashController>();
    final s = ctrl.session;
    // Sesi berganti / mutasi baru → muat ulang riwayat (di luar fase build).
    if (s != null && _sigFor(s) != _movesSig && !_loadingMoves) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _loadMoves();
      });
    }
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          title: Text('Kas', style: BKText.title),
        ),
        body: RefreshIndicator(
          onRefresh: _refresh,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
            children: [
              const _CashBody(fromSheet: false),
              if (s != null) ...[
                const SizedBox(height: 20),
                _history(),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _history() {
    if (_loadingMoves && _moves.isEmpty) {
      return const Padding(
        padding: EdgeInsets.only(top: 8),
        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('RIWAYAT MUTASI', style: BKText.label),
      const SizedBox(height: 8),
      if (_moves.isEmpty)
        Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
          child: Text('Belum ada mutasi kas di shift ini.',
              style: BKText.captionN.copyWith(height: 1.35)),
        )
      else
        Container(
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
          ),
          child: Column(children: [
            for (var i = 0; i < _moves.length; i++) ...[
              if (i > 0) const Divider(height: 1, color: BK.line),
              _moveRow(_moves[i]),
            ],
          ]),
        ),
    ]);
  }

  Widget _moveRow(CashMovement m) {
    final (label, color, sign) = switch (m.kind) {
      'sale' => ('Penjualan', BK.live, '+'),
      'cash_in' => ('Kas masuk', BK.live, '+'),
      'cash_out' => ('Kas keluar', BK.crit, '−'),
      'refund' => ('Refund tunai', BK.crit, '−'),
      'drawer_open' => ('Laci dibuka', BK.ink3, ''),
      _ => (m.kind, BK.ink3, ''),
    };
    final time = m.createdAt == null ? '' : _fmtDateTime(m.createdAt!);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Row(children: [
        Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: BKText.bodyMd),
            if (m.reason.isNotEmpty || time.isNotEmpty) ...[
              const SizedBox(height: 1),
              Text([if (time.isNotEmpty) time, if (m.reason.isNotEmpty) m.reason].join(' · '),
                  style: BKText.hintN, maxLines: 1, overflow: TextOverflow.ellipsis),
            ],
          ]),
        ),
        const SizedBox(width: 8),
        if (m.kind != 'drawer_open')
          Text('$sign Rp${rupiah(m.amount)}',
              style: BKText.bodyMd.copyWith(color: color, fontWeight: FontWeight.w800)),
      ]),
    );
  }
}

const _months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/// Format waktu lokal ringkas: "19 Agu, 11:19".
String _fmtDateTime(DateTime dt) {
  final t = dt.biz;
  final hh = t.hour.toString().padLeft(2, '0');
  final mm = t.minute.toString().padLeft(2, '0');
  return '${t.day} ${_months[t.month]}, $hh:$mm';
}

/// Dialog input angka (rupiah). Return null bila batal.
/// Dialog input nominal. Controller dimiliki State (dibuang saat unmount, SETELAH
/// animasi keluar & keyboard turun) - bukan segera setelah pop, yang memicu
/// "TextEditingController used after disposed" + korupsi tree (_dependents).
Future<int?> _askAmount(BuildContext context, {required String title, required String label, bool allowZero = false}) {
  return showDialog<int>(
    context: context,
    builder: (_) => _AmountDialog(title: title, label: label, allowZero: allowZero),
  );
}

class _AmountDialog extends StatefulWidget {
  const _AmountDialog({required this.title, required this.label, required this.allowZero});
  final String title;
  final String label;
  final bool allowZero;
  @override
  State<_AmountDialog> createState() => _AmountDialogState();
}

class _AmountDialogState extends State<_AmountDialog> {
  final _ctrl = TextEditingController();
  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: BK.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
      titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
      contentPadding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      title: Text(widget.title, style: BKText.t17.copyWith(fontWeight: FontWeight.w900)),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(widget.label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink3)),
        const SizedBox(height: 8),
        TextField(
          controller: _ctrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: const [ThousandsInputFormatter()],
          style: BKText.h1.copyWith(fontWeight: FontWeight.w900),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: BK.card2,
            hintText: '0',
            hintStyle: const TextStyle(color: BK.ink3, fontWeight: FontWeight.w900),
            prefixIcon: Padding(
              padding: EdgeInsets.only(left: 14, right: 6),
              child: Text('Rp', style: BKText.h2.copyWith(color: BK.ink2)),
            ),
            prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.accent, width: 1.5),
            ),
          ),
        ),
      ]),
      actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          style: TextButton.styleFrom(foregroundColor: BK.ink3),
          child: const Text('Batal'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size(96, 44)),
          onPressed: () {
            final v = parseThousands(_ctrl.text);
            if (v <= 0 && !widget.allowZero) return;
            Navigator.of(context).pop(v);
          },
          child: const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
        ),
      ],
    );
  }
}

/// Dialog input teks bebas. Return null bila batal, '' bila dikosongkan.
Future<String?> _askText(BuildContext context, {required String title, required String label, bool required = false}) {
  return showDialog<String>(
    context: context,
    builder: (_) => _TextDialog(title: title, label: label, required: required),
  );
}

class _TextDialog extends StatefulWidget {
  const _TextDialog({required this.title, required this.label, required this.required});
  final String title;
  final String label;
  final bool required;
  @override
  State<_TextDialog> createState() => _TextDialogState();
}

class _TextDialogState extends State<_TextDialog> {
  final _ctrl = TextEditingController();
  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: BK.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
      titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
      contentPadding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      title: Text(widget.title, style: BKText.t17.copyWith(fontWeight: FontWeight.w900)),
      content: TextField(
        controller: _ctrl,
        autofocus: true,
        onChanged: widget.required ? (_) => setState(() {}) : null,
        style: const TextStyle(fontSize: 15, color: BK.ink),
        decoration: InputDecoration(
          isDense: true,
          filled: true,
          fillColor: BK.card2,
          hintText: widget.label,
          hintStyle: const TextStyle(color: BK.ink3),
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: const BorderSide(color: BK.line),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: const BorderSide(color: BK.accent, width: 1.5),
          ),
        ),
      ),
      actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
      actions: [
        // Wajib → tak ada "Lewati" (harus beralasan); opsional → boleh dilewati.
        TextButton(
          onPressed: () => Navigator.of(context).pop(widget.required ? null : ''),
          style: TextButton.styleFrom(foregroundColor: BK.ink3),
          child: Text(widget.required ? 'Batal' : 'Lewati'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size(96, 44)),
          onPressed: (widget.required && _ctrl.text.trim().isEmpty)
              ? null
              : () => Navigator.of(context).pop(_ctrl.text.trim()),
          child: const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
        ),
      ],
    );
  }
}
