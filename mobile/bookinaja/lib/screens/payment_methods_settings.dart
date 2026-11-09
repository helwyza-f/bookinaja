import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../models/payment_method.dart';
import '../repositories/settings_repository.dart';
import '../state/settings_controller.dart';
import '../theme.dart';
import '../ui/toast.dart';
import 'bookinaja_pay_screen.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/responsive.dart';

/// Layar admin: kelola metode pembayaran tenant. QRIS otomatis (rekomendasi)
/// di atas, lalu "Bayar di tempat" & "Transfer & QRIS manual" sebagai baris
/// ringkas. Toggle tersimpan otomatis; detail metode manual diedit di sheet
/// (Simpan/Hapus di sana) — tanpa tombol Simpan global. Paritas web.
class PaymentMethodsSettingsScreen extends StatelessWidget {
  const PaymentMethodsSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => PaymentMethodsController(ctx.read<SettingsRepository>()),
      child: const _View(),
    );
  }
}

/// Alasan sebuah metode manual AKTIF belum lengkap (null = lengkap/tak relevan).
/// SATU sumber kebenaran, dipakai gate simpan & state tombol — selaras aturan
/// backend (transfer butuh bank+pemilik+no rek; QRIS butuh gambar QR).
String? _incompleteReason(PaymentMethod m) {
  if (!m.isActive || !m.isManual) return null;
  final meta = m.meta;
  switch (m.manualKind) {
    case PaymentManualKind.qris:
      return meta.qrImageUrl.trim().isEmpty ? 'unggah gambar QR' : null;
    case PaymentManualKind.transfer:
      return (meta.bankName.trim().isEmpty ||
              meta.accountName.trim().isEmpty ||
              meta.accountNumber.trim().isEmpty)
          ? 'lengkapi nama bank, nama pemilik, dan nomor rekening'
          : null;
    case PaymentManualKind.ewallet:
      return (meta.bankName.trim().isEmpty || meta.accountNumber.trim().isEmpty)
          ? 'lengkapi penyedia dan nomor HP'
          : null;
    case PaymentManualKind.custom:
      // Metode bebas: cukup punya nama. Tak ada field wajib.
      return m.displayName.trim().isEmpty ? 'beri nama metode' : null;
  }
}

class _View extends StatelessWidget {
  const _View();

  @override
  Widget build(BuildContext context) {
    final c = context.watch<PaymentMethodsController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Metode Pembayaran', style: BKText.title),
        actions: [
          if (c.saving)
            const Padding(
              padding: EdgeInsets.only(right: 18),
              child: Center(child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))),
            ),
        ],
      ),
      body: c.state.when(
        loading: () => const LoadingList(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: c.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (items) => _list(context, c, items),
      ),
    );
  }

  /// Simpan seluruh daftar (API menyimpan list utuh). Dipanggil otomatis tiap
  /// perubahan — tak ada tombol Simpan global. Gagal → muat ulang agar UI tak
  /// menampilkan state yang tak tersimpan.
  static Future<bool> _persist(BuildContext context, PaymentMethodsController c, {String? okMsg}) async {
    final ok = await c.save();
    if (!context.mounted) return ok;
    if (ok) {
      if (okMsg != null) BkToast.success(context, okMsg);
    } else {
      BkToast.error(context, 'Gagal menyimpan', subtitle: c.error);
      await c.load();
    }
    return ok;
  }

  Widget _list(BuildContext context, PaymentMethodsController c, List<PaymentMethod> items) {
    // Index asli dipertahankan agar editAt(i, ...) tetap benar setelah grouping.
    final indexed = [for (int i = 0; i < items.length; i++) (i, items[i])];
    // Bayar di tempat = tunai + metode manual OFFLINE (mis. QRIS/Debit EDC).
    final onsite = indexed.where((e) => e.$2.isCash || (e.$2.isManual && !e.$2.isOnline)).toList();
    // Transfer & QRIS manual = metode manual ONLINE (customer transfer + unggah bukti).
    final manual = indexed.where((e) => e.$2.isManual && e.$2.isOnline).toList();
    // Gateway BYO lama dipensiunkan → hanya tampil bila masih aktif.
    final legacy = indexed.where((e) => e.$2.isGateway && e.$2.isActive).toList();
    final active = items.where((m) => m.isActive).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
      children: [
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _summary(c, active),
              const SizedBox(height: 18),
              _section('QRIS otomatis', 'Direkomendasikan · lunas otomatis tanpa cek bukti'),
              _bpayCard(context, c),
              const SizedBox(height: 18),
              _section('Bayar di tempat', 'Diterima langsung di kasir'),
              _group(context, c, onsite),
              const SizedBox(height: 18),
              _section('Transfer & QRIS manual', 'Pelanggan transfer lalu unggah bukti — kamu verifikasi'),
              if (manual.isNotEmpty) ...[
                _group(context, c, manual),
                const SizedBox(height: 10),
              ],
              _addButton(context, c),
              if (legacy.isNotEmpty) ...[
                const SizedBox(height: 18),
                _section('Gateway lama', 'Akan dipensiunkan — beralih ke QRIS otomatis'),
                _group(context, c, legacy),
              ],
            ]),
          ),
        ),
      ],
    );
  }

  /// Ringkasan: apa saja yang bisa dipakai pelanggan sekarang.
  Widget _summary(PaymentMethodsController c, List<PaymentMethod> active) {
    final names = [
      if (c.bpayActive) 'QRIS otomatis',
      for (final m in active) m.displayName.isNotEmpty ? m.displayName : m.code,
    ];
    final none = names.isEmpty;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: none ? BK.pendSoft : BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.radius),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(none ? Icons.error_outline_rounded : Icons.check_circle_outline_rounded,
            size: 18, color: none ? BK.pend : BK.accent),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(none ? 'Belum ada metode aktif' : 'Pelanggan bisa bayar pakai',
                style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text(
              none ? 'Aktifkan minimal satu metode di bawah.' : names.join(' · '),
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.35),
            ),
          ]),
        ),
      ]),
    );
  }

  Widget _section(String label, String sub) => Padding(
        padding: const EdgeInsets.only(bottom: 8, left: 2),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: BKText.bodyStrong),
          const SizedBox(height: 1),
          Text(sub, style: BKText.smallN.copyWith(color: BK.ink3)),
        ]),
      );

  /// Kartu berisi baris-baris metode, dipisah garis tipis.
  Widget _group(BuildContext context, PaymentMethodsController c, List<(int, PaymentMethod)> rows) => Container(
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Column(children: [
          for (var i = 0; i < rows.length; i++) ...[
            if (i > 0) const Divider(height: 1, indent: 64, color: BK.line),
            _MethodRow(
              key: ValueKey(rows[i].$2.id.isNotEmpty ? rows[i].$2.id : rows[i].$2.code),
              method: rows[i].$2,
              onToggle: (v) => _toggle(context, c, rows[i].$1, rows[i].$2, v),
              onEdit: rows[i].$2.isManual ? () => _edit(context, c, rows[i].$1) : null,
            ),
          ],
        ]),
      );

  Future<void> _toggle(BuildContext context, PaymentMethodsController c, int index, PaymentMethod m, bool v) async {
    // Mengaktifkan metode yang detailnya belum lengkap → buka editor dulu.
    if (v && _incompleteReason(m.copyWith(isActive: true)) != null) {
      await _edit(context, c, index, activate: true);
      return;
    }
    c.editAt(index, m.copyWith(isActive: v));
    final name = m.displayName.isNotEmpty ? m.displayName : m.code;
    await _persist(context, c, okMsg: v ? '$name diaktifkan' : '$name dinonaktifkan');
  }

  /// Editor detail metode manual (sheet/dialog). Perubahan baru tersimpan saat
  /// tekan Simpan di editor; Batal membuang perubahan.
  static Future<void> _edit(BuildContext context, PaymentMethodsController c, int index,
      {bool activate = false, bool isNew = false}) async {
    final original = c.items[index];
    final result = await showAdaptiveSheet<_EditResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => ChangeNotifierProvider<PaymentMethodsController>.value(
        value: c,
        child: _MethodEditor(
          method: activate ? original.copyWith(isActive: true) : original,
          isNew: isNew,
          onUpload: c.uploadImage,
        ),
      ),
    );
    if (!context.mounted) return;
    if (result == null) {
      if (isNew) c.removeAt(index); // batal menambah → buang draf
      return;
    }
    if (result.delete) {
      c.removeAt(index);
      await _persist(context, c, okMsg: 'Metode dihapus');
      return;
    }
    c.editAt(index, result.method!);
    await _persist(context, c, okMsg: isNew ? 'Metode ditambahkan' : 'Perubahan disimpan');
  }

  Widget _addButton(BuildContext context, PaymentMethodsController c) => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.accent,
          side: const BorderSide(color: BK.line),
          backgroundColor: BK.card,
          padding: const EdgeInsets.symmetric(vertical: 13),
          minimumSize: const Size(double.infinity, 0),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
        ),
        onPressed: () => _showAddSheet(context, c),
        icon: const Icon(Icons.add_rounded, size: 18),
        label: const Text('Tambah metode', style: TextStyle(fontWeight: FontWeight.w800)),
      );

  Future<void> _showAddSheet(BuildContext context, PaymentMethodsController c) async {
    final kind = await showAdaptiveSheet<PaymentManualKind>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 16),
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 4),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Tambah metode', style: BKText.title),
                SizedBox(height: 2),
                Text('Pilih jenis — detailnya diisi di langkah berikut.', style: BKText.hintN),
              ]),
            ),
          ),
          const SizedBox(height: 6),
          _addOption(ctx, Icons.account_balance_outlined, 'Transfer bank', 'Rekening tujuan transfer pelanggan',
              PaymentManualKind.transfer),
          _addOption(ctx, Icons.qr_code_2_rounded, 'QRIS statis', 'QR cetak milikmu — pelanggan unggah bukti',
              PaymentManualKind.qris),
          _addOption(ctx, Icons.account_balance_wallet_outlined, 'E-wallet', 'DANA / GoPay / OVO / ShopeePay',
              PaymentManualKind.ewallet),
          _addOption(ctx, Icons.point_of_sale_rounded, 'Mesin EDC / lainnya', 'QRIS EDC, Debit, Kartu kredit di kasir',
              PaymentManualKind.custom),
          const SizedBox(height: 10),
        ]),
      ),
    );
    if (kind == null || !context.mounted) return;
    final index = c.addManual(kind);
    if (index < 0) return;
    await _edit(context, c, index, isNew: true);
  }

  Widget _addOption(BuildContext ctx, IconData icon, String title, String subtitle, PaymentManualKind kind) =>
      InkWell(
        onTap: () => Navigator.pop(ctx, kind),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 11),
          child: Row(children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
              child: Icon(icon, size: 21, color: BK.accent),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(subtitle, style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ]),
        ),
      );

  Widget _bpayCard(BuildContext context, PaymentMethodsController c) {
    final ready = c.bpayActive;
    return Material(
      color: ready ? BK.liveSoft : BK.card,
      borderRadius: BorderRadius.circular(BK.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () async {
          await Navigator.of(context).push(adaptiveRoute(const BookinajaPayScreen()));
          await c.refreshGateway();
        },
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: ready ? BK.live.withValues(alpha: 0.3) : BK.line),
          ),
          child: Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: ready ? BK.live.withValues(alpha: 0.14) : BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Icon(Icons.qr_code_2_rounded, size: 22, color: ready ? BK.live : BK.accent),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(ready ? 'QRIS otomatis aktif' : 'Aktifkan QRIS otomatis', style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(
                  ready
                      ? 'Online & kasir · lunas tercatat sendiri, dana masuk saldo'
                      : 'Pelanggan scan QRIS, lunas otomatis — tanpa cek bukti transfer',
                  style: BKText.hintN,
                ),
              ]),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

/// Hasil editor: metode tersunting, atau permintaan hapus.
class _EditResult {
  final PaymentMethod? method;
  final bool delete;
  const _EditResult.save(this.method) : delete = false;
  const _EditResult.delete()
      : method = null,
        delete = true;
}

/// Satu baris ringkas: ikon · nama + ringkasan · toggle · (chevron edit).
class _MethodRow extends StatelessWidget {
  final PaymentMethod method;
  final ValueChanged<bool> onToggle;
  final VoidCallback? onEdit;
  const _MethodRow({super.key, required this.method, required this.onToggle, this.onEdit});

  @override
  Widget build(BuildContext context) {
    final m = method;
    final incomplete = _incompleteReason(m);
    final on = m.isActive;
    final sub = incomplete != null
        ? 'Belum lengkap — ${incomplete[0].toUpperCase()}${incomplete.substring(1)}'
        : !on
            ? 'Nonaktif'
            : _summaryOf(m);
    return InkWell(
      onTap: onEdit,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 6, 10),
        child: Row(children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: on ? BK.accentSoft : BK.card2,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Icon(_methodIcon(m), size: 20, color: on ? BK.accent : BK.ink3),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(m.displayName.isNotEmpty ? m.displayName : m.code,
                  maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: BKText.bodyStrong.copyWith(color: on ? BK.ink : BK.ink2)),
              const SizedBox(height: 1),
              Text(sub,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.smallN.copyWith(color: incomplete != null ? BK.crit : BK.ink3)),
            ]),
          ),
          Switch(value: on, activeThumbColor: BK.accent, onChanged: onToggle),
          if (onEdit != null) const Icon(Icons.chevron_right_rounded, color: BK.ink3, size: 20) else const SizedBox(width: 6),
        ]),
      ),
    );
  }
}

String _summaryOf(PaymentMethod m) {
  if (m.isCash) return 'Tunai di kasir';
  final meta = m.meta;
  switch (m.manualKind) {
    case PaymentManualKind.qris:
      return meta.qrImageUrl.isNotEmpty ? 'QR terpasang' : 'QRIS statis';
    case PaymentManualKind.custom:
      return m.isOnline ? 'Dibayar dari HP pelanggan' : 'Dicatat di kasir';
    case PaymentManualKind.ewallet:
    case PaymentManualKind.transfer:
      final parts = [
        if (meta.bankName.trim().isNotEmpty) meta.bankName.trim(),
        if (meta.accountNumber.trim().isNotEmpty) meta.accountNumber.trim(),
        if (meta.accountName.trim().isNotEmpty) 'a.n. ${meta.accountName.trim()}',
      ];
      return parts.isEmpty ? 'Aktif' : parts.join(' · ');
  }
}

IconData _methodIcon(PaymentMethod m) {
  final c = m.category.toLowerCase();
  final code = m.code.toLowerCase();
  if (c.contains('cash') || code.contains('cash')) return Icons.payments_outlined;
  if (m.manualKind == PaymentManualKind.custom) return Icons.point_of_sale_rounded;
  if (c.contains('qris') || code.contains('qris')) return Icons.qr_code_2_rounded;
  if (c.contains('ewallet') || c.contains('wallet') || code.contains('ewallet')) {
    return Icons.account_balance_wallet_outlined;
  }
  if (m.isGateway) return Icons.credit_card_rounded;
  return Icons.account_balance_outlined;
}

/// Editor detail metode manual dalam sheet: field sesuai jenis + Simpan/Hapus.
class _MethodEditor extends StatefulWidget {
  final PaymentMethod method;
  final bool isNew;
  final Future<String> Function(String path) onUpload;
  const _MethodEditor({required this.method, required this.isNew, required this.onUpload});

  @override
  State<_MethodEditor> createState() => _MethodEditorState();
}

class _MethodEditorState extends State<_MethodEditor> {
  late PaymentMethod _m = widget.method;

  @override
  Widget build(BuildContext context) {
    final reason = _incompleteReason(_m.copyWith(isActive: true));
    final title = widget.isNew ? 'Tambah ${_m.displayName}' : 'Ubah ${_m.displayName.isNotEmpty ? _m.displayName : _m.code}';
    return Padding(
      padding: EdgeInsets.only(bottom: isTabletDevice(context) ? 0 : MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 8, 4),
            child: Row(children: [
              Expanded(child: Text(title, style: BKText.title, maxLines: 1, overflow: TextOverflow.ellipsis)),
              IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded)),
            ]),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
              child: _MethodCard(
                method: _m,
                gatewayReady: true,
                editorMode: true,
                onUpload: widget.onUpload,
                onChanged: (v) => setState(() => _m = v),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 14),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (reason != null) ...[
                Row(children: [
                  const Icon(Icons.info_outline_rounded, size: 15, color: BK.ink3),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text('Untuk menyimpan: $reason.',
                        style: BKText.smallN.copyWith(color: BK.ink3)),
                  ),
                ]),
                const SizedBox(height: 8),
              ],
              Row(children: [
                if (!widget.isNew)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.crit,
                        side: const BorderSide(color: BK.line),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                      ),
                      onPressed: _confirmDelete,
                      icon: const Icon(Icons.delete_outline_rounded, size: 18),
                      label: const Text('Hapus'),
                    ),
                  ),
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    onPressed: reason != null ? null : () => Navigator.pop(context, _EditResult.save(_m)),
                    child: Text(widget.isNew ? 'Tambah & aktifkan' : 'Simpan',
                        style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }

  Future<void> _confirmDelete() async {
    final name = _m.displayName.isNotEmpty ? _m.displayName : _m.code;
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus metode?', style: BKText.title),
        content: Text('"$name" tidak akan muncul lagi sebagai pilihan bayar.', style: BKText.bodyN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) Navigator.pop(context, const _EditResult.delete());
  }
}

class _MethodCard extends StatefulWidget {
  final PaymentMethod method;
  final bool gatewayReady;
  final Future<String> Function(String path) onUpload;
  final ValueChanged<PaymentMethod> onChanged;
  /// Dipakai di sheet editor: tanpa kartu/header/toggle, field selalu tampil.
  final bool editorMode;
  const _MethodCard({
    required this.method,
    required this.gatewayReady,
    required this.onUpload,
    required this.onChanged,
    this.editorMode = false,
  });

  @override
  State<_MethodCard> createState() => _MethodCardState();
}

class _MethodCardState extends State<_MethodCard> {
  final _picker = ImagePicker();
  late final TextEditingController _bank;
  late final TextEditingController _accName;
  late final TextEditingController _accNumber;
  late final TextEditingController _instructions;
  late final TextEditingController _name; // nama metode (custom, editable)
  late String _qrUrl;
  String? _qrLocalPreview;
  bool _uploadingQr = false;

  /// Metode gateway terkunci bila gateway belum di-setup.
  bool get _locked => widget.method.isGateway && !widget.gatewayReady;

  @override
  void initState() {
    super.initState();
    final m = widget.method;
    _bank = TextEditingController(text: m.meta.bankName);
    _accName = TextEditingController(text: m.meta.accountName);
    _accNumber = TextEditingController(text: m.meta.accountNumber);
    _instructions = TextEditingController(text: m.instructions);
    _name = TextEditingController(text: m.displayName);
    _qrUrl = m.meta.qrImageUrl;
  }

  @override
  void dispose() {
    _bank.dispose();
    _accName.dispose();
    _accNumber.dispose();
    _instructions.dispose();
    _name.dispose();
    super.dispose();
  }

  void _pushMeta() {
    widget.onChanged(widget.method.copyWith(
      // Nama hanya editable untuk metode custom; preset tetap pakai nama default.
      displayName: widget.method.manualKind == PaymentManualKind.custom ? _name.text : null,
      instructions: _instructions.text,
      meta: widget.method.meta.copyWith(
        bankName: _bank.text,
        accountName: _accName.text,
        accountNumber: _accNumber.text,
        qrImageUrl: _qrUrl,
      ),
    ));
  }

  Future<void> _pickQr() async {
    try {
      // QR cukup tajam di ~900px; kompres agresif agar payload kecil & tak kena
      // batas ukuran upload (413). Kontras tinggi QR tetap terbaca di quality 70.
      final x = await _picker.pickImage(
        source: ImageSource.gallery,
        imageQuality: 70,
        maxWidth: 900,
        maxHeight: 900,
      );
      if (x == null) return;
      setState(() {
        _uploadingQr = true;
        _qrLocalPreview = x.path;
      });
      final url = await widget.onUpload(x.path);
      if (!mounted) return;
      setState(() {
        _qrUrl = url;
        _uploadingQr = false;
      });
      _pushMeta();
    } catch (e) {
      if (!mounted) return;
      // Bersihkan preview lokal agar tak terlihat "sudah ada QR" padahal upload
      // gagal (biang bug pill hijau tapi simpan menolak).
      setState(() {
        _uploadingQr = false;
        _qrLocalPreview = null;
      });
      final tooLarge = e is ApiException && e.statusCode == 413;
      BkToast.error(context, 'Gagal upload QR',
          subtitle: tooLarge ? 'Gambar terlalu besar. Crop QR-nya atau pilih file lebih kecil.' : '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.method;
    final active = m.isActive && !_locked;
    if (widget.editorMode) {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: _manualFields(m));
    }
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40, height: 40,
                decoration: BoxDecoration(
                  color: active ? BK.accentSoft : BK.card2,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Icon(_iconFor(m), size: 20, color: active ? BK.accent : BK.ink3),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      m.displayName.isNotEmpty ? m.displayName : m.code,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 3),
                    _statusPill(m),
                  ],
                ),
              ),
              Switch(
                value: active,
                activeThumbColor: BK.accent,
                onChanged: _locked ? null : (v) => widget.onChanged(m.copyWith(isActive: v)),
              ),
            ],
          ),
          if (_locked) ...[
            const SizedBox(height: 10),
            _lockedNotice(),
          ],
          if (m.isManual && m.isActive) ...[
            const SizedBox(height: 6),
            Divider(height: 1, color: BK.line),
            const SizedBox(height: 12),
            ..._manualFields(m),
          ],
        ],
      ),
    );
  }

  /// Pill status yang jelas: apa yang perlu dilakukan admin.
  Widget _statusPill(PaymentMethod m) {
    if (_locked) return Pill.pend('Terkunci · perlu gateway');
    if (!m.isActive) return Pill.mut('Nonaktif');
    if (m.isManual) {
      // Kelengkapan QR = URL hasil upload, bukan preview lokal (yang muncul
      // instan saat pilih gambar tapi belum tentu ter-upload). Konsisten dgn
      // gate simpan.
      final needsQr = m.manualKind == PaymentManualKind.qris && _qrUrl.isEmpty;
      final needsAcc = switch (m.manualKind) {
        PaymentManualKind.transfer =>
          _bank.text.trim().isEmpty || _accName.text.trim().isEmpty || _accNumber.text.trim().isEmpty,
        PaymentManualKind.ewallet => _bank.text.trim().isEmpty || _accNumber.text.trim().isEmpty,
        PaymentManualKind.qris => false,
        PaymentManualKind.custom => false, // tak butuh rekening; gating nama via _incompleteReason
      };
      if (needsQr) return Pill.crit('Aktif · unggah QR');
      if (needsAcc) return Pill.crit('Aktif · lengkapi rekening');
      // Ringkasan detail yang sudah diisi.
      final summary = _summary(m);
      return summary != null ? Pill.live(summary) : Pill.live('Aktif');
    }
    return Pill.live('Aktif');
  }

  String? _summary(PaymentMethod m) {
    switch (m.manualKind) {
      case PaymentManualKind.qris:
        return 'Aktif · QR terpasang';
      case PaymentManualKind.custom:
        return _qrUrl.isNotEmpty ? 'Aktif · QR terpasang' : 'Aktif · dicatat di kasir';
      case PaymentManualKind.ewallet:
      case PaymentManualKind.transfer:
        final parts = [
          if (_bank.text.trim().isNotEmpty) _bank.text.trim(),
          if (_accNumber.text.trim().isNotEmpty) _accNumber.text.trim(),
        ];
        return parts.isEmpty ? null : parts.join(' · ');
    }
  }

  /// Field detail sesuai subtipe manual (transfer / e-wallet / QRIS).
  List<Widget> _manualFields(PaymentMethod m) {
    switch (m.manualKind) {
      case PaymentManualKind.qris:
        return [
          _qrPicker(),
          const SizedBox(height: 10),
          _field('Nama merchant (opsional)', _accName, hint: 'Nama yang tertera di QR'),
          const SizedBox(height: 10),
          _field('Instruksi (opsional)', _instructions, hint: 'mis. Scan pakai aplikasi apa pun', maxLines: 2),
        ];
      case PaymentManualKind.ewallet:
        return [
          _field('Penyedia', _bank, hint: 'mis. DANA, GoPay, OVO, ShopeePay', onChanged: _refreshPill),
          const SizedBox(height: 10),
          _field('Nama pemilik', _accName, hint: 'Nama sesuai akun e-wallet'),
          const SizedBox(height: 10),
          _field('Nomor HP terdaftar', _accNumber, hint: '08xxxxxxxxxx', keyboard: TextInputType.phone, onChanged: _refreshPill),
          const SizedBox(height: 10),
          _field('Instruksi (opsional)', _instructions, hint: 'Catatan untuk customer', maxLines: 2),
        ];
      case PaymentManualKind.transfer:
        return [
          _field('Nama bank', _bank, hint: 'mis. BCA, Mandiri, BNI', onChanged: _refreshPill),
          const SizedBox(height: 10),
          _field('Nama pemilik rekening', _accName, hint: 'Nama sesuai rekening', onChanged: _refreshPill),
          const SizedBox(height: 10),
          _field('Nomor rekening', _accNumber, hint: 'Nomor tujuan transfer', keyboard: TextInputType.number, onChanged: _refreshPill),
          const SizedBox(height: 10),
          _field('Instruksi (opsional)', _instructions, hint: 'Catatan untuk customer', maxLines: 2),
        ];
      case PaymentManualKind.custom:
        // Metode bebas: nama sendiri + (opsional) QR & instruksi. Cocok untuk
        // mesin QRIS/Debit EDC yang dicatat di kasir. QR TAK wajib (mis. EDC).
        return [
          _field('Nama metode', _name, hint: 'mis. QRIS EDC, Debit EDC, Kartu Kredit', onChanged: _refreshPill),
          const SizedBox(height: 10),
          _channelSelector(m),
          const SizedBox(height: 10),
          _qrPicker(optional: true),
          const SizedBox(height: 10),
          _field('Instruksi (opsional)', _instructions, hint: 'mis. Bayar di mesin EDC lalu simpan struk', maxLines: 2),
        ];
    }
  }

  void _refreshPill() {
    _pushMeta();
    setState(() {}); // agar pill status ikut update saat rekening diisi
  }

  /// Pilihan penerimaan pembayaran: ONLINE (customer bayar dari HP sebelum
  /// datang) vs OFFLINE (bayar langsung di lokasi, mis. mesin EDC). Menentukan
  /// apakah metode muncul di sheet "ajukan pembayaran" customer.
  Widget _channelSelector(PaymentMethod m) {
    final isOffline = !m.isOnline;
    Widget opt(String label, String sub, IconData icon, bool selected, VoidCallback onTap) {
      return Expanded(
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: selected ? BK.accentSoft : BK.card,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: selected ? BK.accent : BK.line, width: selected ? 1.4 : 1),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Icon(icon, size: 16, color: selected ? BK.accent : BK.ink3),
                const SizedBox(width: 6),
                Text(label, style: BKText.bodySmN.copyWith(fontWeight: FontWeight.w700, color: selected ? BK.accent : BK.ink)),
              ]),
              const SizedBox(height: 2),
              Text(sub, style: BKText.hint.copyWith(color: BK.ink3, height: 1.25)),
            ]),
          ),
        ),
      );
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Diterima di mana', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      const SizedBox(height: 6),
      Row(children: [
        opt('Online', 'Dibayar dari HP', Icons.smartphone_rounded, !isOffline,
            () => widget.onChanged(m.copyWith(channel: 'online'))),
        const SizedBox(width: 8),
        opt('Offline', 'Bayar di lokasi', Icons.storefront_rounded, isOffline,
            () => widget.onChanged(m.copyWith(channel: 'offline'))),
      ]),
    ]);
  }

  Widget _lockedNotice() {
    return GestureDetector(
      onTap: () async {
        await Navigator.of(context)
            .push(adaptiveRoute(const BookinajaPayScreen()));
        if (!mounted) return;
        // Perbarui status gateway agar metode ter-unlock bila baru di-setup.
        await context.read<PaymentMethodsController>().refreshGateway();
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.rSm)),
        child: Row(children: [
          const Icon(Icons.lock_outline_rounded, size: 16, color: BK.pend),
          const SizedBox(width: 8),
          Expanded(
            child: Text('Setup payment gateway dulu untuk memakai metode ini.',
                style: BKText.hint.copyWith(color: BK.pend, height: 1.3)),
          ),
          const Icon(Icons.chevron_right, size: 16, color: BK.pend),
        ]),
      ),
    );
  }

  Widget _qrPicker({bool optional = false}) {
    Widget inner;
    if (_uploadingQr) {
      inner = const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)));
    } else if (_qrLocalPreview != null) {
      inner = ClipRRect(borderRadius: BorderRadius.circular(BK.rSm), child: Image.file(File(_qrLocalPreview!), fit: BoxFit.cover));
    } else if (_qrUrl.isNotEmpty) {
      inner = ClipRRect(
          borderRadius: BorderRadius.circular(BK.rSm),
          child: Image.network(_qrUrl, fit: BoxFit.cover,
              errorBuilder: (_, _, _) => _qrPlaceholder()));
    } else {
      inner = _qrPlaceholder();
    }
    final hasQr = _qrUrl.isNotEmpty || _qrLocalPreview != null;
    // Untuk metode custom (mis. EDC) QR tak wajib → jangan tampilkan border/teks
    // merah "Wajib" yang menyesatkan.
    final showMissing = !hasQr && !optional;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(optional ? 'Gambar QR (opsional)' : 'Gambar QR (QRIS)',
          style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
      const SizedBox(height: 6),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        GestureDetector(
          onTap: _uploadingQr ? null : _pickQr,
          child: Container(
            width: 96, height: 96,
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: showMissing ? BK.crit.withValues(alpha: 0.4) : BK.line),
            ),
            child: inner,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(
                hasQr
                    ? 'QR terpasang. Ketuk gambar untuk ganti.'
                    : (optional
                        ? 'Opsional — hanya bila pakai QRIS statis. Metode non-QR (mis. EDC) boleh kosong.'
                        : 'Wajib: unggah QR statis dari galeri.'),
                style: BKText.captionN.copyWith(color: showMissing ? BK.crit : BK.ink3, height: 1.35)),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.accent,
                side: const BorderSide(color: BK.line),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              ),
              onPressed: _uploadingQr ? null : _pickQr,
              icon: const Icon(Icons.upload_rounded, size: 16),
              label: Text(hasQr ? 'Ganti QR' : 'Unggah QR'),
            ),
          ]),
        ),
      ]),
    ]);
  }

  Widget _qrPlaceholder() => const Center(child: Icon(Icons.qr_code_2_rounded, color: BK.ink3, size: 34));

  Widget _field(String label, TextEditingController controller,
      {String? hint, int maxLines = 1, TextInputType? keyboard, VoidCallback? onChanged}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        const SizedBox(height: 5),
        TextField(
          controller: controller,
          maxLines: maxLines,
          keyboardType: keyboard,
          onChanged: (_) => (onChanged ?? _pushMeta)(),
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
            isDense: true,
            filled: true,
            fillColor: BK.card2,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.accent),
            ),
          ),
        ),
      ],
    );
  }

  IconData _iconFor(PaymentMethod m) {
    final c = m.category.toLowerCase();
    final code = m.code.toLowerCase();
    if (c.contains('cash') || code.contains('cash')) return Icons.payments_outlined;
    if (m.manualKind == PaymentManualKind.custom) return Icons.tune_rounded;
    if (c.contains('qris') || code.contains('qris')) return Icons.qr_code_2_rounded;
    if (c.contains('ewallet') || c.contains('wallet')) return Icons.account_balance_wallet_outlined;
    if (m.isGateway) return Icons.credit_card_rounded;
    if (c.contains('transfer') || c.contains('bank')) return Icons.account_balance_outlined;
    return Icons.payment_rounded;
  }
}
