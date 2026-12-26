import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import '../api/api_client.dart';
import '../models/subscription.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_channels.dart';
import '../realtime/realtime_client.dart';
import '../state/auth_controller.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../utils/biz_time.dart';

enum _Phase { waiting, paid, expired, failed }

/// Layar pembayaran langganan via QRIS (Xendit Payments API; dulu Midtrans).
///
/// Render string QR langsung, hitung mundur sampai expiry, polling status
/// ORDER (bukan status langganan - supaya perpanjang paket yang sama tak
/// terbaca "lunas" palsu). QR kedaluwarsa/gagal → bisa buat QR baru di tempat.
/// Hasil: pop(true) bila lunas.
class SubscriptionQrisScreen extends StatefulWidget {
  const SubscriptionQrisScreen({
    super.key,
    required this.result,
    required this.planKey,
    required this.interval,
  });
  final CheckoutResult result;
  final String planKey;
  final BillingInterval interval;

  @override
  State<SubscriptionQrisScreen> createState() => _SubscriptionQrisScreenState();
}

class _SubscriptionQrisScreenState extends State<SubscriptionQrisScreen>
    with WidgetsBindingObserver {
  // Lunas ditandai webhook Xendit → server publish `subscription.order.updated`
  // via websocket → layar cek status seketika. Polling hanya cadangan jarang
  // (socket putus); cek instan juga saat app kembali aktif.
  static const _pollEvery = Duration(seconds: 20);
  static const _rtSource = 'subscription_qris';
  StreamSubscription? _rtSub;
  static const _failStatuses = {'cancelled', 'denied', 'failed'};

  late CheckoutResult _charge = widget.result;
  _Phase _phase = _Phase.waiting;
  Timer? _poll;
  Timer? _tick;
  DateTime? _expiresAt;
  // Hitung mundur lewat notifier: hanya teks timer yang rebuild tiap detik,
  // bukan seluruh layar (QR mahal digambar ulang → terasa lag).
  final _remaining = ValueNotifier<Duration>(Duration.zero);
  bool _regenerating = false;
  bool _cancelling = false;
  bool _sharing = false;

  String get _planLabel {
    final k = widget.planKey.toLowerCase();
    return k.isEmpty ? 'Paket' : 'Paket ${k[0].toUpperCase()}${k.substring(1)}';
  }

  String get _periodLabel => widget.interval.isAnnual ? 'Tahunan' : 'Bulanan';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final slug = context.read<AuthController>().workspace?.slug ?? '';
    if (slug.isNotEmpty) {
      RealtimeClient.instance.setChannels([tenantDashboardChannel(slug)], source: _rtSource);
    }
    _rtSub = RealtimeBus.instance.events.listen((e) {
      if (e.type == 'subscription.order.updated' && e.entityId == _charge.orderId && _phase == _Phase.waiting) {
        _check();
      }
    });
    _start();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _rtSub?.cancel();
    RealtimeClient.instance.clearChannels(source: _rtSource);
    _stopTimers();
    _remaining.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Kembali dari aplikasi e-wallet → cek status segera.
    if (state == AppLifecycleState.resumed && _phase == _Phase.waiting) _check();
  }

  void _stopTimers() {
    _poll?.cancel();
    _tick?.cancel();
  }

  void _start() {
    _stopTimers();
    _expiresAt = DateTime.tryParse(_charge.expiryTime)?.biz;
    _phase = _Phase.waiting;
    _updateRemaining();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      final wasWaiting = _phase == _Phase.waiting;
      _updateRemaining();
      if (wasWaiting && _phase != _Phase.waiting) setState(() {});
    });
    _poll = Timer.periodic(_pollEvery, (_) => _check());
  }

  void _updateRemaining() {
    final exp = _expiresAt;
    if (exp == null) return;
    final left = exp.difference(DateTime.now());
    _remaining.value = left.isNegative ? Duration.zero : left;
    if (left <= Duration.zero && _phase == _Phase.waiting) {
      _phase = _Phase.expired;
      _stopTimers();
    }
  }

  Future<void> _check() async {
    if (_charge.orderId.isEmpty) return;
    try {
      final status = await context
          .read<BillingRepository>()
          .getSubscriptionOrderStatus(_charge.orderId);
      if (!mounted || _phase != _Phase.waiting) return;
      if (status == 'paid' || status == 'settled') {
        _stopTimers();
        HapticFeedback.mediumImpact();
        setState(() => _phase = _Phase.paid);
        await Future.delayed(const Duration(milliseconds: 1800));
        if (mounted) Navigator.of(context).pop(true);
      } else if (status == 'expired') {
        _stopTimers();
        setState(() => _phase = _Phase.expired);
      } else if (_failStatuses.contains(status)) {
        _stopTimers();
        setState(() => _phase = _Phase.failed);
      }
    } catch (_) {
      /* jaringan putus sesaat - lanjut polling */
    }
  }

  Future<void> _regenerate() async {
    setState(() => _regenerating = true);
    try {
      final res = await context
          .read<BillingRepository>()
          .checkout(plan: widget.planKey, interval: widget.interval);
      if (!mounted) return;
      if (!res.hasQris) {
        BkToast.info(context, 'Gagal membuat QR baru', subtitle: 'Coba lagi sebentar.');
        return;
      }
      setState(() {
        _charge = res;
        _start();
      });
    } on ApiException catch (e) {
      if (mounted) BkToast.info(context, 'Gagal membuat QR baru', subtitle: e.message);
    } catch (_) {
      if (mounted) BkToast.info(context, 'Gagal membuat QR baru', subtitle: 'Periksa koneksi lalu coba lagi.');
    } finally {
      if (mounted) setState(() => _regenerating = false);
    }
  }

  Future<void> _cancel() async {
    if (_phase != _Phase.waiting) {
      Navigator.of(context).pop(false);
      return;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Batalkan pembayaran?'),
        content: const Text(
            'Kode QR ini tidak akan dipakai lagi. Kamu bisa membuat tagihan baru kapan saja.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Lanjut bayar')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Batalkan', style: TextStyle(color: BK.crit)),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _cancelling = true);
    try {
      await context.read<BillingRepository>().cancelSubscriptionOrder(_charge.orderId);
    } catch (_) {
      /* tetap keluar - order pending kedaluwarsa sendiri */
    }
    if (mounted) Navigator.of(context).pop(false);
  }

  /// Simpan/bagikan QR sebagai PNG - untuk bayar dari HP yang sama lewat
  /// menu "pilih dari galeri" di aplikasi e-wallet.
  Future<void> _shareQr() async {
    setState(() => _sharing = true);
    try {
      final painter = QrPainter(
        data: _charge.qrString,
        version: QrVersions.auto,
        gapless: true,
        eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: Colors.black),
        dataModuleStyle: const QrDataModuleStyle(
            dataModuleShape: QrDataModuleShape.square, color: Colors.black),
      );
      final recorder = ui.PictureRecorder();
      final canvas = Canvas(recorder);
      const size = 720.0;
      const pad = 48.0;
      canvas.drawRect(const Rect.fromLTWH(0, 0, size + pad * 2, size + pad * 2),
          Paint()..color = Colors.white);
      canvas.translate(pad, pad);
      painter.paint(canvas, const Size(size, size));
      final img = await recorder
          .endRecording()
          .toImage((size + pad * 2).toInt(), (size + pad * 2).toInt());
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      if (data == null) throw Exception('render QR gagal');
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/qris-${_charge.orderId}.png');
      await file.writeAsBytes(data.buffer.asUint8List(), flush: true);
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'image/png')],
          subject: 'QRIS Bookinaja',
        ),
      );
    } catch (e) {
      if (mounted) BkToast.info(context, 'Gagal menyimpan QR', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  String _fmt(Duration d) {
    final m = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final s = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return d.inHours > 0 ? '${d.inHours}:$m:$s' : '$m:$s';
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _phase != _Phase.waiting,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _cancel();
      },
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          title: Text('Bayar langganan', style: BKText.title),
        ),
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(BK.s4, BK.s2, BK.s4, BK.s5),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _paymentCard(),
                    if (_phase == _Phase.waiting) ...[
                      const SizedBox(height: BK.s3),
                      _howToCard(),
                      const SizedBox(height: BK.s3),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.verified_user_outlined, size: 14, color: BK.ink3),
                          const SizedBox(width: 6),
                          Text('Pembayaran diproses aman oleh Xendit',
                              style: BKText.small.copyWith(color: BK.ink3)),
                        ],
                      ),
                      const SizedBox(height: BK.s2),
                      TextButton(
                        onPressed: _cancelling ? null : _cancel,
                        child: Text(_cancelling ? 'Membatalkan…' : 'Batalkan pembayaran',
                            style: BKText.bodySm.copyWith(color: BK.ink3)),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _paymentCard() {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.all(BK.s4),
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: BK.heroGradient,
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('TOTAL PEMBAYARAN',
                          style: BKText.micro.copyWith(color: BK.onImage, letterSpacing: 1)),
                      const SizedBox(height: 4),
                      Text('Rp${rupiah(_charge.amount)}',
                          style: BKText.h2.copyWith(fontWeight: FontWeight.w900, color: Colors.white)),
                      if (_charge.prorationCredit > 0) ...[
                        const SizedBox(height: 4),
                        Text.rich(
                          TextSpan(children: [
                            const TextSpan(text: 'Harga Pro '),
                            TextSpan(
                              text: 'Rp${rupiah(_charge.baseAmount)}',
                              style: const TextStyle(decoration: TextDecoration.lineThrough),
                            ),
                          ]),
                          style: BKText.small.copyWith(color: BK.onImage),
                        ),
                        Text(
                          'Potongan sisa Starter (${_charge.creditDays} hari): −Rp${rupiah(_charge.prorationCredit)}',
                          style: BKText.small.copyWith(color: BK.onImage),
                        ),
                      ],
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: BK.onImageSoft,
                    borderRadius: BorderRadius.circular(BK.r10),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(_planLabel, style: BKText.bodyStrong.copyWith(color: Colors.white)),
                      Text(_periodLabel, style: BKText.small.copyWith(color: BK.onImage)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: BK.s4, vertical: BK.s5),
            child: switch (_phase) {
              _Phase.paid => _resultState(
                  icon: Icons.check_circle_rounded,
                  color: BK.live,
                  soft: BK.liveSoft,
                  title: 'Pembayaran berhasil',
                  body: '$_planLabel sudah aktif. Mengarahkan kembali…',
                ),
              _Phase.expired || _Phase.failed => Column(
                  children: [
                    _resultState(
                      icon: Icons.timer_off_rounded,
                      color: BK.pend,
                      soft: BK.pendSoft,
                      title: _phase == _Phase.expired
                          ? 'Kode QR kedaluwarsa'
                          : 'Pembayaran tidak berhasil',
                      body: _phase == _Phase.expired
                          ? 'Batas waktu pembayaran sudah lewat. Buat kode QR baru untuk melanjutkan.'
                          : 'Transaksi dibatalkan atau ditolak. Silakan buat kode QR baru.',
                    ),
                    const SizedBox(height: BK.s4),
                    BKButton.primary('Buat QR baru',
                        icon: Icons.refresh_rounded,
                        expand: true,
                        loading: _regenerating,
                        onPressed: _regenerating ? null : _regenerate),
                  ],
                ),
              _Phase.waiting => _qrBody(),
            },
          ),
          const Divider(height: 1, color: BK.line),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: BK.s4, vertical: BK.s3),
            child: Text('No. tagihan: ${_charge.orderId}',
                style: BKText.small.copyWith(color: BK.ink3),
                maxLines: 1,
                overflow: TextOverflow.ellipsis),
          ),
        ],
      ),
    );
  }

  Widget _qrBody() {
    return Column(
      children: [
        Container(
          constraints: const BoxConstraints(maxWidth: 300),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: BK.s3),
                child: Image.asset('assets/payment/qris_standard_logo.webp', height: 26),
              ),
              const Divider(height: 1, color: BK.line),
              const SizedBox(height: BK.s3),
              Text('Bookinaja', style: BKText.bodyStrong),
              Text('PT Helwiza Teknologi Nusantara', style: BKText.small.copyWith(color: BK.ink3)),
              Padding(
                padding: const EdgeInsets.all(BK.s3),
                child: RepaintBoundary(
                  child: QrImageView(
                    data: _charge.qrString,
                    version: QrVersions.auto,
                    size: 232,
                    backgroundColor: Colors.white,
                  ),
                ),
              ),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(vertical: BK.s2),
                color: BK.card2,
                child: Text('Satu QR untuk semua aplikasi pembayaran',
                    textAlign: TextAlign.center, style: BKText.small.copyWith(color: BK.ink3)),
              ),
            ],
          ),
        ),
        if (_expiresAt != null) ...[
          const SizedBox(height: BK.s3),
          ValueListenableBuilder<Duration>(
            valueListenable: _remaining,
            builder: (_, left, _) {
              final low = left < const Duration(minutes: 5);
              return Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.schedule_rounded, size: 16, color: low ? BK.pend : BK.ink2),
                  const SizedBox(width: 6),
                  Text('Bayar dalam ${_fmt(left)}',
                      style: BKText.bodyStrong.copyWith(
                        color: low ? BK.pend : BK.ink,
                        fontFeatures: const [ui.FontFeature.tabularFigures()],
                      )),
                ],
              );
            },
          ),
        ],
        const SizedBox(height: BK.s2),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
            const SizedBox(width: 8),
            Text('Menunggu pembayaran…', style: BKText.bodyMdN.copyWith(color: BK.accent)),
          ],
        ),
        const SizedBox(height: BK.s4),
        Row(
          children: [
            Expanded(
              child: BKButton('Simpan QR',
                  icon: Icons.download_rounded,
                  variant: BKVariant.outline,
                  tone: BKTone.neutral,
                  size: BKSize.sm,
                  expand: true,
                  loading: _sharing,
                  onPressed: _sharing ? null : _shareQr),
            ),
            const SizedBox(width: BK.s2),
            Expanded(
              child: BKButton('Cek status',
                  icon: Icons.refresh_rounded,
                  variant: BKVariant.outline,
                  tone: BKTone.neutral,
                  size: BKSize.sm,
                  expand: true,
                  onPressed: _check),
            ),
          ],
        ),
        // Tes sandbox: simulator Midtrans minta URL gambar QR (bukan scan).
        if (_charge.qrUrl.contains('sandbox'))
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: _charge.qrUrl));
              BkToast.success(context, 'URL gambar QR disalin (tes sandbox)');
            },
            child: Text('Salin URL gambar QR (sandbox)',
                style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
          ),
      ],
    );
  }

  Widget _resultState({
    required IconData icon,
    required Color color,
    required Color soft,
    required String title,
    required String body,
  }) {
    return Column(
      children: [
        Container(
          width: 64,
          height: 64,
          decoration: BoxDecoration(color: soft, shape: BoxShape.circle),
          child: Icon(icon, color: color, size: 36),
        ),
        const SizedBox(height: BK.s3),
        Text(title, style: BKText.h3, textAlign: TextAlign.center),
        const SizedBox(height: 6),
        Text(body, style: BKText.hintN, textAlign: TextAlign.center),
      ],
    );
  }

  Widget _howToCard() {
    const steps = [
      'Buka aplikasi e-wallet atau m-banking (GoPay, OVO, DANA, ShopeePay, BCA, dll.).',
      'Pilih menu Scan / QRIS, lalu arahkan kamera ke kode QR.',
      'Pastikan nominal sesuai, lalu konfirmasi pembayaran.',
      'Layar ini memperbarui otomatis setelah pembayaran diterima.',
    ];
    return Container(
      padding: const EdgeInsets.all(BK.s4),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Cara bayar', style: BKText.bodyStrong),
          const SizedBox(height: BK.s3),
          for (var i = 0; i < steps.length; i++) ...[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 22,
                  height: 22,
                  alignment: Alignment.center,
                  decoration: const BoxDecoration(color: BK.accentSoft, shape: BoxShape.circle),
                  child: Text('${i + 1}',
                      style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: BK.s2),
                Expanded(child: Text(steps[i], style: BKText.bodyMdN)),
              ],
            ),
            if (i < steps.length - 1) const SizedBox(height: BK.s2),
          ],
          const SizedBox(height: BK.s3),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Text(
              'Bayar dari HP ini? Ketuk "Simpan QR", lalu buka lewat menu pilih dari galeri di aplikasi pembayaranmu.',
              style: BKText.small.copyWith(color: BK.ink2),
            ),
          ),
        ],
      ),
    );
  }
}
