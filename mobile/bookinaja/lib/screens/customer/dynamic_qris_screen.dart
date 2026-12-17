import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import '../../models/customer_payment.dart';
import '../../theme.dart';
import '../../ui/toast.dart';

/// QRIS dinamis "Bookinaja Pay" (Midtrans Core API, akun platform) untuk
/// pembayaran customer→tenant - PARITAS web `DynamicQrisView`. QR bernominal
/// pas, lunas OTOMATIS via webhook (tanpa unggah bukti). Layar ini polling
/// [statusProbe] tiap 4 dtk; begitu nilainya berubah dari awal → lunas → pop(true).
class DynamicQrisScreen extends StatefulWidget {
  const DynamicQrisScreen({
    super.key,
    required this.initial,
    required this.amount,
    required this.title,
    required this.statusProbe,
    required this.regenerate,
    this.kasirMode = false,
    this.onClaim,
  });

  /// Kasir: "Sudah bayar, belum terdeteksi" (HP server QRIS offline dll).
  /// true = klaim tercatat → layar ditutup sbg lunas.
  final Future<bool> Function(BuildContext context, int payAmount)? onClaim;

  /// Mode kasir: tampil sebagai dialog/sheet di atas kasir (tanpa Scaffold),
  /// QR & nominal lebih besar, tanpa Simpan QR/Salin URL/langkah pelanggan,
  /// tombol Batal kembali ke pilihan metode (pop false).
  final bool kasirMode;

  final GatewayCheckout initial;
  final int amount;
  final String title;

  /// Sidik status pembayaran (mis. "payment_status|balance_due"). Berubah = lunas.
  final Future<String> Function() statusProbe;

  /// Buat QR baru saat kedaluwarsa.
  final Future<GatewayCheckout> Function() regenerate;

  @override
  State<DynamicQrisScreen> createState() => _DynamicQrisScreenState();
}

class _DynamicQrisScreenState extends State<DynamicQrisScreen> {
  late GatewayCheckout _charge = widget.initial;

  /// Nominal yg diminta saat scan = tagihan + kode verifikasi (QiosPay).
  int get _code => _charge.uniqueCode > 0 ? _charge.uniqueCode : 0;
  int get _payAmount => _charge.payAmount > 0 ? _charge.payAmount : widget.amount;
  final _qrKey = GlobalKey();
  Timer? _tick;
  Timer? _poll;
  DateTime? _expiresAt;
  Duration _remaining = Duration.zero;
  String? _baseline;
  bool _checking = false;
  bool _paid = false;
  bool _regenerating = false;

  @override
  void initState() {
    super.initState();
    _applyExpiry();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) => _updateRemaining());
    _poll = Timer.periodic(const Duration(seconds: 4), (_) => _check());
    _check();
  }

  @override
  void dispose() {
    _tick?.cancel();
    _poll?.cancel();
    super.dispose();
  }

  void _applyExpiry() {
    _expiresAt = parseMidtransExpiry(_charge.expiryTime);
    _updateRemaining();
  }

  void _updateRemaining() {
    if (!mounted || _expiresAt == null) return;
    final r = _expiresAt!.difference(DateTime.now());
    setState(() => _remaining = r.isNegative ? Duration.zero : r);
  }

  bool get _expired => _expiresAt != null && _remaining == Duration.zero;

  Future<void> _check() async {
    if (_paid || _expired) return;
    try {
      final s = await widget.statusProbe();
      if (!mounted || _paid) return;
      if (_baseline == null) {
        _baseline = s;
        return;
      }
      if (s != _baseline) {
        setState(() => _paid = true);
        _poll?.cancel();
        HapticFeedback.mediumImpact();
        await Future<void>.delayed(const Duration(milliseconds: 1400));
        if (mounted) Navigator.of(context).pop(true);
      }
    } catch (_) {
      // jaringan putus sesaat - coba lagi di tick berikutnya
    }
  }

  /// Tombol "Cek pembayaran": cek sekarang tanpa menunggu polling 4 dtk.
  Future<void> _manualCheck() async {
    if (_checking) return;
    setState(() => _checking = true);
    await _check();
    if (!mounted) return;
    setState(() => _checking = false);
    if (!_paid) BkToast.info(context, 'Belum ada pembayaran masuk', subtitle: 'Coba lagi beberapa detik lagi.');
  }

  Future<void> _regen() async {
    setState(() => _regenerating = true);
    try {
      final c = await widget.regenerate();
      if (!mounted) return;
      if (!c.isQris) throw Exception('QR tidak tersedia');
      setState(() {
        _charge = c;
        _baseline = null;
        _applyExpiry();
      });
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membuat QR baru', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _regenerating = false);
    }
  }

  Future<void> _save() async {
    try {
      final boundary = _qrKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return;
      final image = await boundary.toImage(pixelRatio: 3);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      if (bytes == null) return;
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/qris-${_charge.orderId.isEmpty ? 'pembayaran' : _charge.orderId}.png');
      await file.writeAsBytes(bytes.buffer.asUint8List());
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)], subject: 'QRIS pembayaran'));
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan QR');
    }
  }

  String _fmt(Duration d) =>
      '${d.inMinutes.remainder(60).toString().padLeft(2, '0')}:${d.inSeconds.remainder(60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    if (widget.kasirMode) {
      return SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(BK.s4, BK.s3, BK.s4, BK.s4),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              Expanded(child: Text(widget.title, style: BKText.title)),
              IconButton(
                onPressed: () => Navigator.of(context).pop(false),
                icon: const Icon(Icons.close_rounded),
                tooltip: 'Batal',
              ),
            ]),
            const SizedBox(height: BK.s2),
            _qrBody(),
          ]),
        ),
      );
    }
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text(widget.title, style: BKText.title),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(BK.s4),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: _qrBody(),
            ),
          ),
        ),
      ),
    );
  }

  Widget _qrBody() {
    final low = _expiresAt != null && _remaining < const Duration(minutes: 5);
    // Kasir (tablet landscape): QR menyesuaikan tinggi layar agar dialog muat
    // tanpa scroll.
    final screenH = MediaQuery.sizeOf(context).height;
    final qrSize = widget.kasirMode ? (screenH * 0.34).clamp(190.0, 280.0) : 232.0;
    return Column(
      children: [
        RepaintBoundary(
          key: _qrKey,
          child: Container(
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                // Header ala web: logo QRIS + nominal scan (hijau saat lunas).
                AnimatedContainer(
                  duration: const Duration(milliseconds: 450),
                  padding: const EdgeInsets.symmetric(horizontal: BK.s4, vertical: BK.s3),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      colors: _paid
                          ? const [Color(0xFF047857), Color(0xFF10B981)] // design-ok: hijau lunas
                          : const [Color(0xFF1B2B5A), Color(0xFF2F6BFF)], // design-ok: biru QRIS (paritas web)
                    ),
                  ),
                  child: Row(children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
                      child: Image.asset('assets/payment/qris_standard_logo.webp', height: 16),
                    ),
                    const SizedBox(width: BK.s3),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text('Rp${rupiah(_payAmount)}',
                            style: BKText.title.copyWith(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                              fontSize: widget.kasirMode ? 24 : 18,
                              fontFeatures: const [ui.FontFeature.tabularFigures()],
                            )),
                        if (_code > 0)
                          Text('Tagihan Rp${rupiah(widget.amount)} + kode verifikasi Rp${rupiah(_code)}',
                              textAlign: TextAlign.right,
                              style: BKText.captionN.copyWith(color: Colors.white.withValues(alpha: 0.85))),
                      ]),
                    ),
                  ]),
                ),
                Stack(
                  alignment: Alignment.center,
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(BK.s3),
                      // Lunas → QR memudar, overlay centang muncul di atasnya
                      // (ukuran kartu tetap, tak melompat).
                      child: AnimatedOpacity(
                        opacity: _paid ? 0.08 : 1,
                        duration: const Duration(milliseconds: 400),
                        child: QrImageView(
                          data: _charge.qrString,
                          version: QrVersions.auto,
                          size: qrSize,
                          backgroundColor: Colors.white,
                        ),
                      ),
                    ),
                    if (_paid) _PaidOverlay(amount: _payAmount),
                    if (_expired && !_paid)
                      Container(
                        width: qrSize + 8,
                        height: qrSize + 8,
                        color: Colors.white.withValues(alpha: 0.92),
                        alignment: Alignment.center,
                        child: Column(mainAxisSize: MainAxisSize.min, children: [
                          Text('QR kedaluwarsa', style: BKText.bodyStrong),
                          const SizedBox(height: BK.s2),
                          FilledButton.icon(
                            onPressed: _regenerating ? null : _regen,
                            style: FilledButton.styleFrom(backgroundColor: BK.accent),
                            icon: _regenerating
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                : const Icon(Icons.refresh_rounded, size: 18),
                            label: const Text('Buat QR baru'),
                          ),
                        ]),
                      ),
                  ],
                ),
                // Status + sisa waktu di dalam kartu (paritas web).
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: BK.s4, vertical: BK.s3),
                  decoration: const BoxDecoration(border: Border(top: BorderSide(color: BK.line))),
                  child: Row(children: [
                    if (_paid) ...[
                      const Icon(Icons.check_circle_rounded, size: 16, color: BK.live),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text('Pembayaran diterima · tercatat otomatis',
                            style: BKText.bodyStrong.copyWith(color: BK.live)),
                      ),
                    ] else ...[
                      if (!_expired) ...[
                        const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                        const SizedBox(width: 8),
                      ],
                      Expanded(
                        child: Text(_expired ? 'QR kedaluwarsa' : 'Menunggu pembayaran…',
                            style: BKText.bodyMdN.copyWith(color: BK.ink2)),
                      ),
                      if (_expiresAt != null && !_expired) ...[
                        Icon(Icons.schedule_rounded, size: 16, color: low ? BK.pend : BK.ink2),
                        const SizedBox(width: 4),
                        Text(_fmt(_remaining),
                            style: BKText.bodyStrong.copyWith(
                              color: low ? BK.pend : BK.ink,
                              fontFeatures: const [ui.FontFeature.tabularFigures()],
                            )),
                      ],
                    ],
                  ]),
                ),
              ],
            ),
          ),
        ),
        if (!_paid) ...[
        if (!_expired)
          TextButton.icon(
            onPressed: _checking ? null : _manualCheck,
            icon: _checking
                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.refresh_rounded, size: 16),
            label: const Text('Cek pembayaran'),
          ),
        if (_code > 0 && !widget.kasirMode) ...[
          const SizedBox(height: BK.s3),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.info_outline_rounded, size: 16, color: BK.ink3),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                    'Nominal saat scan Rp${rupiah(_payAmount)} sudah termasuk kode verifikasi Rp${rupiah(_code)}. '
                    'Kode ini dipakai untuk mencocokkan pembayaranmu secara otomatis.',
                    style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35)),
              ),
            ]),
          ),
        ],
        if (widget.kasirMode) ...[
          if (widget.onClaim != null)
            TextButton(
              onPressed: () async {
                final ok = await widget.onClaim!(context, _payAmount);
                if (ok && mounted) Navigator.of(context).pop(true);
              },
              child: Text('Pelanggan sudah bayar, tapi belum terdeteksi?',
                  style: BKText.captionN.copyWith(color: BK.ink3, decoration: TextDecoration.underline)),
            ),
          const SizedBox(height: BK.s4),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () => Navigator.of(context).pop(false),
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.ink,
                side: const BorderSide(color: BK.line),
                minimumSize: const Size.fromHeight(46),
              ),
              child: const Text('Batal · pilih metode lain'),
            ),
          ),
        ] else ...[
        if (widget.onClaim != null)
          TextButton(
            onPressed: () async {
              final ok = await widget.onClaim!(context, _payAmount);
              if (ok && mounted) Navigator.of(context).pop(true);
            },
            child: Text('Sudah bayar, tapi status belum berubah?',
                style: BKText.captionN.copyWith(color: BK.ink3, decoration: TextDecoration.underline)),
          ),
        const SizedBox(height: BK.s4),
        _steps(),
        const SizedBox(height: BK.s4),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _save,
              icon: const Icon(Icons.download_rounded, size: 18),
              label: const Text('Simpan QR'),
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.ink,
                side: const BorderSide(color: BK.line),
                minimumSize: const Size.fromHeight(46),
              ),
            ),
          ),
          const SizedBox(width: BK.s2),
          Expanded(
            child: OutlinedButton(
              onPressed: () => Navigator.of(context).pop(false),
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.ink3,
                side: const BorderSide(color: BK.line),
                minimumSize: const Size.fromHeight(46),
              ),
              child: const Text('Ganti metode'),
            ),
          ),
        ]),
        ],
        if (_charge.qrUrl.contains('sandbox')) ...[
          const SizedBox(height: BK.s2),
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: _charge.qrUrl));
              BkToast.success(context, 'URL QR (sandbox) disalin');
            },
            child: const Text('Salin URL QR (sandbox)'),
          ),
        ],
        ],
      ],
    );
  }

  Widget _steps() {
    const steps = [
      'Buka aplikasi e-wallet atau m-banking yang mendukung QRIS.',
      'Scan QR di atas, nominal sudah terisi otomatis.',
      'Selesaikan pembayaran. Status berubah lunas sendiri.',
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < steps.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 20,
                height: 20,
                alignment: Alignment.center,
                decoration: const BoxDecoration(color: BK.accent, shape: BoxShape.circle),
                child: Text('${i + 1}', style: BKText.micro.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 10),
              Expanded(child: Text(steps[i], style: BKText.bodyMdN.copyWith(color: BK.ink2))),
            ]),
          ),
      ],
    );
  }
}

/// Waktu kedaluwarsa Midtrans: RFC3339 (backend baru) atau "YYYY-MM-DD HH:MM:SS"
/// tanpa zona = WIB. Tanpa ini perangkat di zona lain salah hitung mundur.
DateTime? parseMidtransExpiry(String raw) {
  final v = raw.trim();
  if (v.isEmpty) return null;
  final hasZone = RegExp(r'(Z|[+-]\d{2}:?\d{2})$').hasMatch(v);
  final iso = hasZone ? v : '${v.replaceFirst(' ', 'T')}+07:00';
  return DateTime.tryParse(iso)?.toLocal();
}

/// Overlay "Lunas" di atas QR: lingkaran hijau + centang memantul, lalu teks.
class _PaidOverlay extends StatelessWidget {
  final int amount;
  const _PaidOverlay({required this.amount});

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 500),
      curve: Curves.easeOutBack,
      builder: (context, t, _) => Column(mainAxisSize: MainAxisSize.min, children: [
        Transform.scale(
          scale: t,
          child: Container(
            width: 84,
            height: 84,
            decoration: BoxDecoration(
              color: BK.live,
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: BK.live.withValues(alpha: 0.3), blurRadius: 18, offset: const Offset(0, 6))],
            ),
            child: const Icon(Icons.check_rounded, size: 50, color: Colors.white),
          ),
        ),
        const SizedBox(height: BK.s3),
        Opacity(
          opacity: t.clamp(0.0, 1.0),
          child: Column(children: [
            Text('Lunas', style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: BK.live)),
            const SizedBox(height: 2),
            Text('Rp${rupiah(amount)} diterima', style: BKText.bodyMdN.copyWith(color: BK.ink2)),
          ]),
        ),
      ]),
    );
  }
}
