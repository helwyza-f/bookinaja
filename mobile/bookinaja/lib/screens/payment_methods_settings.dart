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
import 'payment_gateway_settings.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';
import 'qris_bookinaja_screen.dart';

/// Layar admin: kelola metode pembayaran tenant. Dikelompokkan per jenis
/// (tunai / transfer manual / online) dengan status yang jelas. Metode manual
/// (transfer/e-wallet/QRIS) bisa diedit detail rekening & instruksinya; metode
/// online (gateway) terkunci sampai gateway di-setup.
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

/// Kelompok tampilan metode.
enum _Group { cash, manual, gateway }

_Group _groupOf(PaymentMethod m) {
  if (m.isGateway) return _Group.gateway;
  if (m.isManual) return _Group.manual;
  return _Group.cash;
}

/// Alasan sebuah metode manual AKTIF belum lengkap (null = lengkap/tak relevan).
/// SATU sumber kebenaran, dipakai gate simpan & state tombol — selaras aturan
/// backend (transfer butuh bank+pemilik+no rek; QRIS butuh gambar QR).
String? _incompleteReason(PaymentMethod m) {
  // QRIS Bookinaja platform-managed: QR & kelengkapan diatur di halaman khusus,
  // tak pernah memblokir simpan metode lain.
  if (m.isBookinajaManaged) return null;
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
        title: const Text('Metode Pembayaran',
            style: BKText.title),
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
        data: (items) => items.isEmpty
            ? const StateView(
                mascot: MascotPose.empty,
                icon: Icons.account_balance_wallet_outlined,
                color: BK.ink3,
                title: 'Belum ada metode',
                hint: 'Metode pembayaran akan muncul di sini.')
            : _list(context, c, items),
      ),
      bottomNavigationBar: c.state.hasData ? _saveBar(context, c) : null,
    );
  }

  /// Tombol simpan yang sadar konteks: nonaktif selama ada metode aktif yang
  /// belum lengkap, dengan catatan yang menyebut metode mana & apa kurangnya.
  Widget _saveBar(BuildContext context, PaymentMethodsController c) {
    final incomplete = [
      for (final m in c.items)
        if (_incompleteReason(m) != null) m,
    ];
    final blocked = incomplete.isNotEmpty;
    final first = blocked ? incomplete.first : null;
    final firstName = first == null
        ? ''
        : (first.displayName.isNotEmpty ? first.displayName : first.code);

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (blocked) ...[
            Row(children: [
              const Icon(Icons.error_outline, size: 16, color: BK.crit),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  incomplete.length == 1
                      ? '$firstName belum lengkap — ${_incompleteReason(first!)!}.'
                      : '${incomplete.length} metode aktif belum lengkap.',
                  style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: BK.crit, height: 1.3),
                ),
              ),
            ]),
            const SizedBox(height: 10),
          ],
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: blocked ? BK.ink3 : BK.accent,
                padding: const EdgeInsets.symmetric(vertical: 15),
              ),
              onPressed: c.saving || blocked ? null : () => _save(context, c),
              child: c.saving
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Text(blocked ? 'Lengkapi metode dulu' : 'Simpan', style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
        ]),
      ),
    );
  }

  Future<void> _save(BuildContext context, PaymentMethodsController c) async {
    final ok = await c.save();
    if (!context.mounted) return;
    if (ok) {
      BkToast.success(context, 'Metode pembayaran disimpan');
    } else {
      BkToast.error(context, c.error ?? 'Gagal menyimpan');
    }
  }

  Widget _list(BuildContext context, PaymentMethodsController c, List<PaymentMethod> items) {
    // Index asli dipertahankan agar editAt(i, ...) tetap benar setelah grouping.
    final indexed = [for (int i = 0; i < items.length; i++) (i, items[i])];
    List<(int, PaymentMethod)> pick(_Group g) =>
        indexed.where((e) => _groupOf(e.$2) == g).toList();

    final cash = pick(_Group.cash);
    // QRIS Bookinaja platform-managed dipisah: dikelola di halaman khusus, bukan
    // editor manual generik.
    final managed = indexed.where((e) => e.$2.isBookinajaManaged).toList();
    final manual = pick(_Group.manual).where((e) => !e.$2.isBookinajaManaged).toList();
    final gateway = pick(_Group.gateway);
    final activeCount = items.where((m) => m.isActive).length;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
      children: [
        _intro(activeCount),
        const SizedBox(height: 16),
        if (cash.isNotEmpty) ...[
          _section('TUNAI', 'Bayar langsung di kasir'),
          ...cash.map((e) => _cardFor(c, e.$1, e.$2)),
          const SizedBox(height: 8),
        ],
        // Manual selalu tampil dengan tombol tambah — tenant boleh punya lebih
        // dari satu rekening / QRIS (mis. beberapa bank, atau QR owner & kasir).
        _section('TRANSFER MANUAL', 'Customer transfer & unggah bukti; kamu verifikasi'),
        ...manual.map((e) => _cardFor(c, e.$1, e.$2)),
        _addMethodButton(context, c),
        const SizedBox(height: 8),
        if (managed.isNotEmpty) ...[
          _section('QRIS BOOKINAJA', 'Dikelola & diverifikasi tim Bookinaja'),
          ...managed.map((e) => _managedCard(context, e.$2)),
          const SizedBox(height: 8),
        ],
        if (gateway.isNotEmpty) ...[
          _section('PEMBAYARAN ONLINE', 'Otomatis via payment gateway'),
          _gatewayBanner(context, c),
          ...gateway.map((e) => _cardFor(c, e.$1, e.$2)),
        ],
      ],
    );
  }

  Widget _cardFor(PaymentMethodsController c, int index, PaymentMethod m) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Builder(
          builder: (context) => _MethodCard(
            key: ValueKey(m.id.isNotEmpty ? m.id : m.code),
            method: m,
            gatewayReady: c.gatewayReady,
            onUpload: c.uploadImage,
            onChanged: (v) => c.editAt(index, v),
            // Hanya metode manual (transfer/e-wallet/QRIS) yang bisa dihapus;
            // cash & gateway bawaan tetap.
            onDelete: m.isManual ? () => _confirmDelete(context, c, index, m) : null,
          ),
        ),
      );

  /// Kartu read-only QRIS Bookinaja: platform-managed, atur di halaman khusus.
  Widget _managedCard(BuildContext context, PaymentMethod m) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.radius),
          onTap: () => Navigator.of(context)
              .push(adaptiveRoute(const QrisBookinajaScreen())),
          child: BKCard(
            child: Row(children: [
              Container(
                width: 40, height: 40,
                decoration: BoxDecoration(
                    color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                child: const Icon(Icons.qr_code_2_rounded, color: BK.accent, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(
                      child: Text('QRIS Bookinaja',
                          style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                          color: m.isActive ? BK.live.withValues(alpha: 0.14) : BK.card2,
                          borderRadius: BorderRadius.circular(BK.rSm)),
                      child: Text(m.isActive ? 'Aktif' : 'Nonaktif',
                          style: BKText.small.copyWith(
                              color: m.isActive ? BK.live : BK.ink3,
                              fontWeight: FontWeight.w700)),
                    ),
                  ]),
                  const SizedBox(height: 2),
                  Text('Dikelola platform · atur payout, T&C & saldo',
                      style: BKText.hintN),
                ]),
              ),
              const Icon(Icons.chevron_right, color: BK.ink3),
            ]),
          ),
        ),
      );

  /// Tombol tambah metode manual → sheet pilih subtipe.
  Widget _addMethodButton(BuildContext context, PaymentMethodsController c) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: BK.accent,
            side: const BorderSide(color: BK.line),
            padding: const EdgeInsets.symmetric(vertical: 13),
            minimumSize: const Size(double.infinity, 0),
          ),
          onPressed: () => _showAddSheet(context, c),
          icon: const Icon(Icons.add_rounded, size: 18),
          label: const Text('Tambah rekening / QRIS', style: TextStyle(fontWeight: FontWeight.w800)),
        ),
      );

  void _showAddSheet(BuildContext context, PaymentMethodsController c) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 10),
          // Grab handle
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: BK.line,
              borderRadius: BorderRadius.circular(BK.rPill),
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 16, 20, 4),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Tambah metode manual', style: BKText.title),
                SizedBox(height: 2),
                Text('Customer bayar manual lalu unggah bukti — kamu verifikasi.',
                    style: BKText.hintN),
              ]),
            ),
          ),
          const SizedBox(height: 6),
          _addOption(ctx, c,
              icon: Icons.account_balance_outlined,
              title: 'Transfer bank',
              subtitle: 'Rekening bank tujuan transfer',
              kind: PaymentManualKind.transfer),
          _addOption(ctx, c,
              icon: Icons.qr_code_2_rounded,
              title: 'QRIS',
              subtitle: 'QR statis untuk di-scan customer',
              kind: PaymentManualKind.qris),
          _addOption(ctx, c,
              icon: Icons.account_balance_wallet_outlined,
              title: 'E-wallet',
              subtitle: 'DANA / GoPay / OVO / ShopeePay',
              kind: PaymentManualKind.ewallet),
          _addOption(ctx, c,
              icon: Icons.tune_rounded,
              title: 'Custom / Lainnya',
              subtitle: 'Bebas — mis. QRIS EDC, Debit EDC. Nama sendiri, tanpa field wajib.',
              kind: PaymentManualKind.custom),
          const SizedBox(height: 10),
        ]),
      ),
    );
  }

  /// Satu baris opsi di sheet "Tambah metode manual" — mengikuti bahasa desain
  /// app: icon-chip lembut + judul + sub + chevron, bukan ListTile Material.
  Widget _addOption(
    BuildContext ctx,
    PaymentMethodsController c, {
    required IconData icon,
    required String title,
    required String subtitle,
    required PaymentManualKind kind,
  }) =>
      InkWell(
        onTap: () => Navigator.pop(ctx, _addAnd(c, kind)),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 11),
          child: Row(children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r14),
              ),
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
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ]),
        ),
      );

  // Menambah metode lalu (return apa pun) menutup sheet.
  Object? _addAnd(PaymentMethodsController c, PaymentManualKind kind) {
    c.addManual(kind);
    return null;
  }

  Future<void> _confirmDelete(BuildContext context, PaymentMethodsController c, int index, PaymentMethod m) async {
    final name = m.displayName.isNotEmpty ? m.displayName : m.code;
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus metode?', style: BKText.title),
        content: Text('"$name" akan dihapus. Perubahan berlaku setelah Simpan.',
            style: BKText.bodyN),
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
    if (ok == true) c.removeAt(index);
  }

  Widget _intro(int activeCount) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.radius)),
        child: Row(children: [
          const Icon(Icons.info_outline_rounded, size: 18, color: BK.accent),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              activeCount == 0
                  ? 'Belum ada metode aktif. Aktifkan minimal satu agar customer bisa membayar.'
                  : '$activeCount metode aktif. Aktifkan/nonaktifkan lewat toggle; isi detail untuk metode transfer.',
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.35),
            ),
          ),
        ]),
      );

  Widget _gatewayBanner(BuildContext context, PaymentMethodsController c) {
    final ready = c.gatewayReady;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: GestureDetector(
        onTap: () async {
          await Navigator.of(context).push(
              adaptiveRoute(const PaymentGatewaySettingsScreen()));
          await c.refreshGateway();
        },
        child: Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: ready ? BK.liveSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: ready ? BK.live.withValues(alpha: 0.3) : BK.line),
          ),
          child: Row(children: [
            Icon(ready ? Icons.verified_rounded : Icons.vpn_key_outlined,
                size: 20, color: ready ? BK.live : BK.accent),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(ready ? 'Gateway aktif' : 'Setup payment gateway',
                    style: BKText.bodyStrong),
                const SizedBox(height: 1),
                Text(
                    ready
                        ? 'Metode online di bawah bisa diaktifkan.'
                        : 'Midtrans / Xendit — perlu untuk metode online.',
                    style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }

  Widget _section(String label, String sub) => Padding(
        padding: const EdgeInsets.only(bottom: 10, top: 4, left: 2),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label,
              style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 2),
          Text(sub, style: BKText.smallN),
        ]),
      );
}

class _MethodCard extends StatefulWidget {
  final PaymentMethod method;
  final bool gatewayReady;
  final Future<String> Function(String path) onUpload;
  final ValueChanged<PaymentMethod> onChanged;
  final VoidCallback? onDelete;
  const _MethodCard({
    super.key,
    required this.method,
    required this.gatewayReady,
    required this.onUpload,
    required this.onChanged,
    this.onDelete,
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
              if (widget.onDelete != null)
                IconButton(
                  visualDensity: VisualDensity.compact,
                  icon: const Icon(Icons.delete_outline_rounded, size: 20, color: BK.ink3),
                  tooltip: 'Hapus metode',
                  onPressed: widget.onDelete,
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
            .push(adaptiveRoute(const PaymentGatewaySettingsScreen()));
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
