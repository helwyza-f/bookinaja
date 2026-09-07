import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/app_shell.dart';
import '../ui/toast.dart';
import '../utils/money_input.dart';
import 'reports_screen.dart';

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

class _CashSheet extends StatelessWidget {
  const _CashSheet();

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<CashController>();
    final s = ctrl.session;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(
            child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill))),
          ),
          const SizedBox(height: 14),
          const Text('Kas', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: BK.ink)),
          const SizedBox(height: 14),

          if (s != null && s.needsDailyClose) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.crit.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: BK.crit.withValues(alpha: 0.28)),
              ),
              child: Row(children: const [
                Icon(Icons.warning_amber_rounded, size: 20, color: BK.crit),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Sesi kemarin belum ditutup. Tutup buku dulu agar tiap hari punya laporan.',
                    style: TextStyle(fontSize: 12.5, height: 1.35, color: BK.ink2),
                  ),
                ),
              ]),
            ),
            const SizedBox(height: 14),
          ],

          if (ctrl.drawerEnabled) ...[
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.accent, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(46)),
              onPressed: () async {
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
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.accent, minimumSize: const Size.fromHeight(44)),
            onPressed: () {
              // Bila Laporan tersedia sebagai tab (mode pos_only), pindah ke tab
              // itu agar tampilan konsisten dgn nav — bukan push route duplikat.
              // Mode lain (Laporan bukan tab): push seperti biasa.
              final rootNav = Navigator.of(context, rootNavigator: true);
              final asTab = ShellNav.instance.hasTab('Laporan');
              if (asTab) {
                // Tutup sheet + semua route di atas shell (mis. Kasir), lalu
                // pindah ke tab Laporan → satu tampilan konsisten.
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
        ]),
      ),
    );
  }

  Widget _noShift(BuildContext context, CashController ctrl) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
        child: const Text('Belum ada shift kas terbuka. Buka shift untuk mulai mencatat kas.',
            style: TextStyle(fontSize: 12, color: BK.ink3, height: 1.35)),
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
    // mewajibkan tutup harian hanya boleh DITUTUP — kas masuk/keluar dinonaktifkan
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
              const Text('Shift dibuka', style: TextStyle(fontSize: 12.5, color: BK.ink3, fontWeight: FontWeight.w600)),
              Text(_fmtDateTime(s.openedAt!),
                  style: const TextStyle(fontSize: 12.5, color: BK.ink, fontWeight: FontWeight.w700)),
            ]),
            const Divider(height: 18, color: BK.line),
          ],
          _row('Modal awal', s.openingFloat),
          _row('Penjualan tunai', s.totals.sales),
          _row('Kas masuk', s.totals.cashIn),
          _row('Kas keluar', -s.totals.cashOut),
          const Divider(height: 18, color: BK.line),
          _row('Kas seharusnya', s.expected, bold: true),
        ]),
      ),
      const SizedBox(height: 12),
      if (gated) ...[
        const Text(
          'Sesi ini dibuka hari sebelumnya. Tutup buku dulu untuk mengunci laporan '
          'harian, lalu buka sesi baru untuk hari ini.',
          style: TextStyle(fontSize: 12.5, height: 1.4, color: BK.ink2),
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
    // Kas keluar wajib beralasan (jejak audit) — kas masuk boleh dilewati.
    final reason = await _askText(
      context,
      title: '$title — alasan',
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

  Future<void> _closeShift(BuildContext context, CashController ctrl, CashSession s) async {
    final counted = await _askAmount(context, title: 'Tutup shift', label: 'Kas fisik terhitung', allowZero: true);
    if (counted == null || !context.mounted) return;
    try {
      final closed = await ctrl.closeSession(countedAmount: counted);
      if (!context.mounted) return;
      // Tangkap navigator SEBELUM pop; context sheet jadi defunct setelah pop,
      // jadi dialog varian pakai context navigator yang tetap hidup.
      final nav = Navigator.of(context);
      final navCtx = nav.context;
      nav.pop();
      _showVariance(navCtx, closed);
    } catch (e) {
      if (context.mounted) BkToast.error(context, 'Gagal menutup shift', subtitle: '$e');
    }
  }

  void _showVariance(BuildContext context, CashSession closed) {
    final v = closed.variance ?? 0;
    final pas = v == 0;
    showDialog<void>(
      context: context,
      builder: (_) => AlertDialog(
        backgroundColor: BK.card,
        title: Text(pas ? 'Kas pas ✓' : 'Ada selisih',
            style: const TextStyle(fontWeight: FontWeight.w900, color: BK.ink)),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          _row('Kas seharusnya', closed.expected),
          _row('Kas terhitung', closed.counted ?? 0),
          const Divider(height: 16, color: BK.line),
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            const Text('Selisih', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
            Text('${v > 0 ? '+' : ''}Rp ${rupiah(v)}',
                style: TextStyle(fontWeight: FontWeight.w900, color: pas ? BK.live : BK.crit)),
          ]),
        ]),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Selesai'),
          ),
        ],
      ),
    );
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

const _months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/// Format waktu lokal ringkas: "19 Agu, 11:19".
String _fmtDateTime(DateTime dt) {
  final t = dt.toLocal();
  final hh = t.hour.toString().padLeft(2, '0');
  final mm = t.minute.toString().padLeft(2, '0');
  return '${t.day} ${_months[t.month]}, $hh:$mm';
}

/// Dialog input angka (rupiah). Return null bila batal.
/// Dialog input nominal. Controller dimiliki State (dibuang saat unmount, SETELAH
/// animasi keluar & keyboard turun) — bukan segera setelah pop, yang memicu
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
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
      contentPadding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      title: Text(widget.title, style: const TextStyle(fontWeight: FontWeight.w900, color: BK.ink, fontSize: 17)),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(widget.label, style: const TextStyle(fontSize: 12.5, color: BK.ink3, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        TextField(
          controller: _ctrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: const [ThousandsInputFormatter()],
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: BK.ink),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: BK.card2,
            hintText: '0',
            hintStyle: const TextStyle(color: BK.ink3, fontWeight: FontWeight.w900),
            prefixIcon: const Padding(
              padding: EdgeInsets.only(left: 14, right: 6),
              child: Text('Rp', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: BK.ink2)),
            ),
            prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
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
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
      contentPadding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      title: Text(widget.title, style: const TextStyle(fontWeight: FontWeight.w900, color: BK.ink, fontSize: 17)),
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
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: BK.line),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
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
