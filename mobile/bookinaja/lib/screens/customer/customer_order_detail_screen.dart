import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../payment_webview_screen.dart';
import '../../theme.dart';
import 'dynamic_qris_screen.dart';
import '../../ui/bk_image.dart';
import '../../ui/image_source_sheet.dart';
import '../../ui/mascot.dart';
import '../../ui/skeletons.dart';
import '../../ui/error_text.dart';
import '../../ui/toast.dart';
import '../../models/booking_detail.dart'
    show PaymentAttempt, PaymentMethodOption;
import '../../models/customer_order_detail.dart';
import '../../realtime/realtime_bus.dart';
import '../../realtime/realtime_channels.dart';
import '../../realtime/realtime_client.dart';
import '../../realtime/realtime_event.dart';
import '../../repositories/customer_booking_repository.dart';
import '../../state/auth_controller.dart';
import '../../widgets/fulfillment_stepper.dart';
import 'customer_auth_screen.dart';
import 'tenant_profile_screen.dart';

/// Detail order (F&B / direct sale) milik customer — paralel dengan booking
/// detail: rincian item, total, status & riwayat pembayaran, plus ajukan
/// pembayaran manual bila ada sisa tagihan. Realtime via channel order customer.
class CustomerOrderDetailScreen extends StatefulWidget {
  const CustomerOrderDetailScreen({super.key, required this.orderId});
  final String orderId;

  @override
  State<CustomerOrderDetailScreen> createState() =>
      _CustomerOrderDetailScreenState();
}

class _CustomerOrderDetailScreenState extends State<CustomerOrderDetailScreen> {
  // State langsung (bukan FutureBuilder+Future.value yg rapuh soal rebuild dari
  // realtime). setState(_data=...) dijamin memicu rebuild.
  CustomerOrderDetail? _data;
  Object? _error;
  bool _busy = false;

  static const _rtSource = 'customer-order-detail';
  StreamSubscription<RealtimeEvent>? _rtSub;
  Timer? _rtDebounce;
  Timer? _pollTimer;
  bool _rtStarted = false;
  bool _promptedPayFirst = false;
  CustomerOrderDetail? get _current => _data; // gating poll

  @override
  void initState() {
    super.initState();
    _load();
    _rtSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
    // Fallback bila event realtime terlewat (WS sempat putus/miss): selagi order
    // belum tuntas, poll senyap tiap 10 dtk agar aksi admin (verifikasi/tolak)
    // terlihat tanpa harus tarik-untuk-refresh. Realtime tetap jalur cepatnya.
    _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) => _poll());
  }

  @override
  void dispose() {
    _rtSub?.cancel();
    _rtDebounce?.cancel();
    _pollTimer?.cancel();
    RealtimeClient.instance.clearChannels(source: _rtSource);
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final o = await context.read<CustomerBookingRepository>().orderDetail(
        widget.orderId,
      );
      if (mounted) {
        setState(() {
          _data = o;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
        });
      }
    }
  }

  // Order sudah tuntas (lunas / selesai / batal) → tak perlu poll lagi.
  bool get _isTerminal {
    final o = _current;
    if (o == null) return false;
    return o.isSettled || o.isCancelled || o.status == 'completed';
  }

  void _poll() {
    if (!mounted || _isTerminal) return;
    _bgRefresh(retry: false);
  }

  Future<void> _refresh() => _load();

  void _startRealtime(String customerId) {
    if (_rtStarted || customerId.isEmpty) return;
    _rtStarted = true;
    RealtimeClient.instance.setChannels([
      customerOrderChannel(customerId, widget.orderId),
    ], source: _rtSource);
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (!(type.startsWith('order.') || type.startsWith('payment.'))) return;
    final id = '${event.refs['order_id'] ?? event.entityId ?? ''}'.trim();
    if (id != widget.orderId) return;
    _rtDebounce?.cancel();
    _rtDebounce = Timer(const Duration(milliseconds: 350), _bgRefresh);
  }

  Future<void> _bgRefresh({bool retry = true}) async {
    // Sinkron latar dipicu realtime: SENYAP. Kegagalan transien (mis. hiccup
    // jaringan/CDN yang balikkan 200 non-JSON) tak boleh memunculkan banner
    // error — data lama tetap tampil & event/pull-to-refresh berikutnya pulih.
    // Banner error hanya untuk aksi eksplisit customer (pull-to-refresh / load
    // awal), bukan untuk sinkron pasif yang aksinya sebenarnya sudah sukses.
    try {
      final o = await context.read<CustomerBookingRepository>().orderDetail(
        widget.orderId,
      );
      if (mounted) {
        setState(() {
          _data = o;
          _error = null;
        });
      }
    } catch (_) {
      if (!mounted) return;
      if (retry) {
        // Satu percobaan ulang senyap untuk menutup hiccup sesaat.
        _rtDebounce?.cancel();
        _rtDebounce = Timer(
          const Duration(milliseconds: 1500),
          () => _bgRefresh(retry: false),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    // Deep-link order (mis. scan QR "tunjukkan ke kasir") bisa membuka app tanpa
    // sesi customer. Alih-alih error jaringan yang menyesatkan, tampilkan ajakan
    // masuk yang jelas; setelah login, layar rebuild & memuat order.
    final isCustomer = context.watch<AuthController>().isCustomer;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text(
          'Detail Order',
          style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink),
        ),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: !isCustomer
          ? _loginRequired()
          : Builder(
              builder: (context) {
                final o = _data;
                if (o == null) {
                  if (_error != null) {
                    return StateView(
                      mascot: MascotPose.error,
                      icon: Icons.wifi_off_rounded,
                      color: BK.crit,
                      title: 'Gagal memuat order',
                      hint: friendlyError(_error),
                      action: FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accent,
                        ),
                        onPressed: _refresh,
                        child: const Text('Coba lagi'),
                      ),
                    );
                  }
                  return const BKDetailSkeleton();
                }
                if (!_rtStarted && o.customerId.isNotEmpty) {
                  WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _startRealtime(o.customerId),
                  );
                }
                // Tenant "bayar dulu" (pay_first): begitu order self-order dibuat &
                // belum dibayar, langsung buka pembayaran sekali. Pay-later melewati ini.
                if (!_promptedPayFirst &&
                    o.isSelfOrder &&
                    o.isPayFirst &&
                    o.canPay) {
                  _promptedPayFirst = true;
                  WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _autoPromptPayFirst(o),
                  );
                }
                return RefreshIndicator(
                  onRefresh: _refresh,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                    children: [
                      _hero(o),
                      const SizedBox(height: 16),
                      if (o.isSelfOrder &&
                          !o.isCancelled &&
                          o.status != 'completed') ...[
                        _fulfillmentCard(o),
                        const SizedBox(height: 16),
                      ],
                      if (o.items.isNotEmpty) ...[
                        _itemsCard(o),
                        const SizedBox(height: 16),
                      ],
                      _paymentCard(o),
                      if (o.attempts.isNotEmpty) ...[
                        const SizedBox(height: 16),
                        _attemptsCard(o),
                      ],
                      if (o.notes.isNotEmpty) ...[
                        const SizedBox(height: 16),
                        _notesCard(o),
                      ],
                      // Loop retensi: order selesai/batal → "Pesan lagi" balik ke tenant.
                      if (o.tenantSlug.isNotEmpty &&
                          (o.status == 'completed' ||
                              o.isCancelled ||
                              o.isSettled)) ...[
                        const SizedBox(height: 16),
                        SizedBox(
                          width: double.infinity,
                          child: OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: BK.accent,
                              side: const BorderSide(color: BK.accent),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                            ),
                            onPressed: () => Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => TenantProfileScreen(
                                  slug: o.tenantSlug,
                                  fallbackName: o.tenantName,
                                ),
                              ),
                            ),
                            icon: const Icon(Icons.replay_rounded, size: 18),
                            label: const Text(
                              'Pesan lagi',
                              style: TextStyle(fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                );
              },
            ),
      bottomNavigationBar: (!isCustomer || _data == null || !_data!.canPay)
          ? null
          : _payBar(_data!),
    );
  }

  // Belum ada sesi customer (mis. buka lewat scan QR sebelum login). Ajakan masuk
  // yang jelas; setelah login (auth berubah), build ulang & muat order.
  Widget _loginRequired() => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: StateView(
        mascot: MascotPose.happy,
        icon: Icons.lock_outline_rounded,
        color: BK.accent,
        title: 'Masuk dulu untuk melihat pesanan',
        hint:
            'Pesanan ini terhubung ke akunmu. Masuk untuk melihat status & membayar.',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: () async {
            await Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const CustomerAuthScreen()),
            );
            if (mounted) _load();
          },
          child: const Text('Masuk'),
        ),
      ),
    ),
  );

  Widget _hero(CustomerOrderDetail o) => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                o.orderNumber.isEmpty ? o.kindLabel : '#${o.orderNumber}',
                style: BKText.h2,
              ),
            ),
            _statusPill(o),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          [
            if (o.isDineIn) 'Pesan di Meja' else o.kindLabel,
            if (o.isDineIn && o.tableLabel.isNotEmpty) 'Meja ${o.tableLabel}',
            if (!o.isDineIn && o.resourceName.isNotEmpty) o.resourceName,
          ].join(' · '),
          style: BKText.bodySmN.copyWith(color: BK.ink2),
        ),
      ],
    ),
  );

  Widget _statusPill(CustomerOrderDetail o) {
    if (o.isCancelled) return Pill.crit('Dibatalkan');
    if (o.status == 'completed') return Pill.acc('Selesai');
    if (o.isSettled) return Pill.live('Lunas');
    return Pill.pend('Berjalan');
  }

  // Stepper penyiapan (read-only) — customer memantau progres dapur secara live.
  Widget _fulfillmentCard(CustomerOrderDetail o) {
    // "Bayar di depan" & belum dibayar: dapur ditahan. Tampilkan state khusus
    // (bukan "Pesanan diterima") + arahkan bayar, sejalan dgn guard backend.
    if (o.isAwaitingPayment) {
      return BKCard(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.schedule_rounded, size: 18, color: BK.makan),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Menunggu pembayaran', style: BKText.t145),
                  const SizedBox(height: 4),
                  Text(
                    'Pesanan mulai disiapkan setelah pembayaran diterima. Selesaikan pembayaran lewat tombol di bawah, atau di kasir.',
                    style: BKText.captionN.copyWith(height: 1.4),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final idx = FulfillmentStepperRow.indexOf(o.fulfillmentStatus);
    final headline = idx == 0
        ? 'Pesanan diterima'
        : idx == 1
        ? 'Sedang disiapkan'
        : (o.isDineIn ? 'Siap diantar ke meja' : 'Siap diambil');
    final sub = idx == 2
        ? (o.isSettled
              ? 'Pesananmu siap. Tunjukkan pesanan ini ke kasir untuk mengambil.'
              : 'Tunjukkan pesanan ini di kasir untuk pembayaran & ambil.')
        : 'Pantau progres pesananmu di sini.';
    final placedAt = _hhmm(o.createdAt);
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                idx == 2
                    ? Icons.check_circle_rounded
                    : Icons.restaurant_rounded,
                size: 18,
                color: idx == 2 ? BK.live : BK.makan,
              ),
              const SizedBox(width: 8),
              Expanded(child: Text(headline, style: BKText.t145)),
              if (placedAt.isNotEmpty)
                Text('Diterima $placedAt', style: BKText.hint),
            ],
          ),
          const SizedBox(height: 12),
          FulfillmentStepperRow(status: o.fulfillmentStatus, accent: BK.makan),
          const SizedBox(height: 10),
          Text(sub, style: BKText.captionN.copyWith(height: 1.4)),
          // Order siap → tampilkan nomor + QR untuk ditunjukkan ke kasir (kasir
          // scan → order langsung terbuka di app staff). Berlaku juga saat sudah
          // lunas: dipakai untuk ambil pesanan.
          if (idx == 2) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.ink,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                onPressed: () => _showToCashier(o),
                icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                label: Text(
                  o.isSettled ? 'Tunjukkan untuk ambil' : 'Tunjukkan ke kasir',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ),
            ),
          ],
          if (o.canCustomerCancel) ...[
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: _busy ? null : () => _cancelOrder(o),
                style: TextButton.styleFrom(
                  foregroundColor: BK.crit,
                  padding: EdgeInsets.zero,
                ),
                icon: const Icon(Icons.close_rounded, size: 16),
                label: const Text('Batalkan pesanan', style: BKText.bodyMd),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Ambil "HH:MM" dari ISO timestamp; kosong bila tak valid.
  static String _hhmm(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return '';
    return '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  Future<void> _cancelOrder(CustomerOrderDetail o) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Batalkan pesanan?'),
        content: const Text(
          'Pesanan ini belum dibayar — pembatalan gratis, tanpa biaya. '
          'Hanya bisa dilakukan sebelum dapur mulai menyiapkan.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Tidak'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Ya, batalkan'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await context.read<CustomerBookingRepository>().cancelOrder(
        widget.orderId,
      );
      if (!mounted) return;
      BkToast.info(context, 'Pesanan dibatalkan');
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _itemsCard(CustomerOrderDetail o) => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _cardTitle(Icons.receipt_long_outlined, 'Rincian'),
        const SizedBox(height: 10),
        for (final it in o.items)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        it.quantity > 1 ? '${it.name}  ×${it.quantity}' : it.name,
                        style: BKText.bodyN.copyWith(color: BK.ink),
                      ),
                      if (it.options.isNotEmpty)
                        Text(it.options.join(', '), style: BKText.captionN),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Text('Rp${rupiah(it.subtotal)}', style: BKText.bodyStrong),
              ],
            ),
          ),
      ],
    ),
  );

  Widget _paymentCard(CustomerOrderDetail o) => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            _cardTitle(Icons.payments_outlined, 'Pembayaran'),
            const Spacer(),
            o.isSettled
                ? Pill.live('Lunas')
                : o.hasPendingVerification
                ? Pill.pend('Menunggu verifikasi')
                : Pill.mut(o.paymentLabel),
          ],
        ),
        const SizedBox(height: 10),
        // Tampilkan Subtotal bila ada penyesuaian (diskon ATAU aturan harga),
        // agar total tak muncul "lebih mahal" tanpa penjelasan. Paritas web.
        if (o.discountAmount > 0 || o.pricingRuleDiscount != 0)
          _row('Subtotal', 'Rp${rupiah(o.subtotal)}'),
        if (o.pricingRuleDiscount != 0)
          _row(
            o.pricingRuleNames.isNotEmpty ? o.pricingRuleNames.join(' • ') : 'Aturan harga',
            '${o.pricingRuleDiscount < 0 ? '- ' : '+ '}Rp${rupiah(o.pricingRuleDiscount.abs())}',
          ),
        if (o.discountAmount > 0)
          _row('Diskon', '- Rp${rupiah(o.discountAmount)}'),
        _row('Total', 'Rp${rupiah(o.grandTotal)}', strong: true),
        if (o.paidAmount > 0)
          _row('Sudah dibayar', 'Rp${rupiah(o.paidAmount)}'),
        if (o.balanceDue > 0)
          _row('Sisa tagihan', 'Rp${rupiah(o.balanceDue)}', danger: true),
        if (o.isSelfOrder && o.canPay) ...[
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: BK.makanSoft,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(
                  Icons.info_outline_rounded,
                  size: 15,
                  color: BK.makan,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    o.isPayFirst
                        ? 'Selesaikan pembayaran dulu agar pesananmu langsung disiapkan — lewat tombol Bayar di bawah, atau di kasir.'
                        : 'Bayar lewat tombol Bayar di bawah, atau langsung di kasir. Pilih salah satu — jangan keduanya.',
                    style: BKText.hintN.copyWith(color: BK.ink2, height: 1.35),
                  ),
                ),
              ],
            ),
          ),
        ],
        // Gateway otomatis kini menyatu ke tombol "Bayar" (satu pintu) — tak
        // ada lagi CTA online terpisah di kartu.
        // Tarik pengajuan manual yang masih menunggu verifikasi tenant.
        if (o.hasPendingVerification) ...[
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: _busy ? null : () => _withdrawPayment(o),
              style: TextButton.styleFrom(
                foregroundColor: BK.crit,
                padding: EdgeInsets.zero,
              ),
              icon: const Icon(Icons.undo_rounded, size: 16),
              label: const Text(
                'Tarik pengajuan pembayaran',
                style: BKText.bodyMd,
              ),
            ),
          ),
        ],
      ],
    ),
  );

  bool _hasGateway(CustomerOrderDetail o) =>
      o.methods.any((m) => m.isActive && !m.isManual && !m.isCash);

  Future<void> _payOnline(CustomerOrderDetail o) async {
    final repo = context.read<CustomerBookingRepository>();
    setState(() => _busy = true);
    try {
      final bpay = o.methods.any((m) => m.code == 'bookinaja_qris' && m.isActive);
      final charge = await repo.orderPaymentCheckout(
        widget.orderId,
        method: bpay ? 'bookinaja_qris' : '',
      );
      if (!mounted) return;
      setState(() => _busy = false);
      if (charge.isQris) {
        // QRIS dinamis Bookinaja Pay: tampil QR, lunas otomatis via webhook.
        final paid = await Navigator.of(context).push<bool>(
          MaterialPageRoute(
            builder: (_) => DynamicQrisScreen(
              initial: charge,
              amount: charge.amount > 0 ? charge.amount : o.balanceDue,
              title: 'Bayar pesanan',
              statusProbe: () async {
                final d = await repo.orderDetail(widget.orderId);
                return '${d.paymentStatus}|${d.balanceDue}';
              },
              regenerate: () => repo.orderPaymentCheckout(widget.orderId, method: 'bookinaja_qris'),
            ),
          ),
        );
        if (!mounted) return;
        if (paid == true) BkToast.success(context, 'Pembayaran diterima');
        await _refresh();
        return;
      }
      final url = charge.redirectUrl;
      if (url.isEmpty) {
        BkToast.info(
          context,
          'Gateway pembayaran belum siap',
          subtitle: 'Coba metode transfer/QRIS.',
        );
        return;
      }
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => PaymentWebViewScreen(url: url)));
      if (!mounted) return;
      await _refresh(); // status final ditentukan webhook server → sinkron ulang
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      BkToast.error(context, friendlyError(e));
    }
  }

  /// Layar "tunjukkan ke kasir": nomor order besar + QR (deep link order) yang
  /// bisa di-scan staff untuk membuka order langsung & memproses pembayaran.
  void _showToCashier(CustomerOrderDetail o) {
    final code = o.orderNumber.isNotEmpty
        ? o.orderNumber
        : (widget.orderId.length >= 6
              ? widget.orderId.substring(0, 6).toUpperCase()
              : widget.orderId);
    showDialog<void>(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: BK.card,
        insetPadding: const EdgeInsets.all(24),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(BK.r20),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 22, 20, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('Tunjukkan ke kasir', style: BKText.title),
                const SizedBox(height: 4),
                const Text(
                  'Kasir scan QR atau ketik nomor pesanan ini.',
                  textAlign: TextAlign.center,
                  style: BKText.bodySmN,
                ),
                const SizedBox(height: 18),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(BK.r14),
                    border: Border.all(color: BK.line),
                  ),
                  child: QrImageView(
                    data: 'bookinaja://order/${widget.orderId}',
                    version: QrVersions.auto,
                    size: 200,
                    gapless: false,
                  ),
                ),
                const SizedBox(height: 16),
                // Nomor pesanan untuk kasir ketik manual. Kode bisa panjang
                // (mis. SO-20260908-5E4B4B) → susutkan agar selalu muat satu baris.
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    code,
                    maxLines: 1,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w900,
                      letterSpacing: 0.5,
                      color: BK.ink,
                    ),
                  ),
                ),
                if (o.tableLabel.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Meja ${o.tableLabel}',
                    style: BKText.bodyMd.copyWith(color: BK.ink2),
                  ),
                ],
                const SizedBox(height: 12),
                Text(
                  'Total Rp${rupiah(o.grandTotal)}',
                  style: BKText.bodyLg.copyWith(
                    fontWeight: FontWeight.w800,
                    color: BK.accent,
                  ),
                ),
                const SizedBox(height: 8),
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: const Text('Tutup'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _withdrawPayment(CustomerOrderDetail o) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Tarik pengajuan?'),
        content: const Text(
          'Pengajuan pembayaran yang menunggu verifikasi akan dibatalkan. Kamu bisa bayar ulang atau bayar di kasir.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Ya, tarik'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await context.read<CustomerBookingRepository>().withdrawOrderPayment(
        widget.orderId,
      );
      if (!mounted) return;
      BkToast.info(context, 'Pengajuan ditarik');
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _attemptsCard(CustomerOrderDetail o) {
    final list = [...o.pendingAttempts, ...o.historyAttempts];
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _cardTitle(Icons.history_outlined, 'Riwayat pembayaran'),
          const SizedBox(height: 6),
          for (final a in list) _attemptRow(a),
        ],
      ),
    );
  }

  Widget _attemptRow(PaymentAttempt a) {
    final pill = a.isVerified
        ? Pill.live(a.statusLabel)
        : a.isRejected
        ? Pill.crit(a.statusLabel)
        : Pill.pend(a.statusLabel);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Rp${rupiah(a.amount)}',
                      style: BKText.bodyStrong.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      a.methodLabel,
                      style: BKText.captionN.copyWith(color: BK.ink2),
                    ),
                    if (a.isRejected && a.adminNote.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          'Catatan: ${a.adminNote}',
                          style: BKText.smallN.copyWith(color: BK.crit),
                        ),
                      ),
                  ],
                ),
              ),
              // Attempt lama berbukti → thumbnail kecil (ketuk perbesar) agar riwayat
              // tak makan banyak ruang. Attempt aktif tampil gambar besar di bawah.
              if (a.hasProof && !a.isPending) ...[
                const SizedBox(width: 8),
                GestureDetector(
                  onTap: () => _viewProof(a.proofUrl),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(BK.r8),
                    child: SizedBox(
                      width: 40,
                      height: 40,
                      child: Image.network(
                        a.proofUrl,
                        fit: BoxFit.cover,
                        errorBuilder: (ctx, _, _) => Container(
                          color: BK.card2,
                          alignment: Alignment.center,
                          child: const Icon(
                            Icons.image_outlined,
                            color: BK.ink3,
                            size: 16,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
              const SizedBox(width: 8),
              pill,
            ],
          ),
          // Bukti attempt AKTIF (menunggu verifikasi) — tampil besar agar customer
          // bisa mengeceknya kembali. Attempt lama cukup thumbnail di atas.
          if (a.hasProof && a.isPending) ...[
            const SizedBox(height: 8),
            GestureDetector(
              onTap: () => _viewProof(a.proofUrl),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(BK.rSm),
                child: SizedBox(
                  height: 150,
                  width: double.infinity,
                  child: Image.network(
                    a.proofUrl,
                    fit: BoxFit.cover,
                    loadingBuilder: (ctx, child, progress) => progress == null
                        ? child
                        : const BKSkeleton(
                            width: double.infinity,
                            height: 150,
                            radius: 12,
                          ),
                    errorBuilder: (ctx, _, _) => Container(
                      color: BK.card2,
                      alignment: Alignment.center,
                      child: const Icon(
                        Icons.broken_image_outlined,
                        color: BK.ink3,
                        size: 26,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                const Icon(Icons.zoom_in_rounded, size: 14, color: BK.ink3),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    'Bukti yang kamu unggah · ketuk untuk perbesar',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.hintN.copyWith(color: BK.ink3),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  void _viewProof(String url) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: .9),
      builder: (dctx) => GestureDetector(
        onTap: () => Navigator.of(dctx).pop(),
        child: Stack(
          children: [
            InteractiveViewer(
              minScale: 0.8,
              maxScale: 4,
              child: Center(
                child: Image.network(
                  url,
                  fit: BoxFit.contain,
                  errorBuilder: (ctx, _, _) => const Icon(
                    Icons.broken_image_outlined,
                    color: Colors.white70,
                    size: 40,
                  ),
                ),
              ),
            ),
            Positioned(
              top: 40,
              right: 16,
              child: IconButton(
                icon: const Icon(
                  Icons.close_rounded,
                  color: Colors.white,
                  size: 28,
                ),
                onPressed: () => Navigator.of(dctx).pop(),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _notesCard(CustomerOrderDetail o) => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _cardTitle(Icons.sticky_note_2_outlined, 'Catatan'),
        const SizedBox(height: 6),
        Text(o.notes, style: BKText.bodyMdN),
      ],
    ),
  );

  Widget _payBar(CustomerOrderDetail o) => SafeArea(
    minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
    child: FilledButton.icon(
      style: FilledButton.styleFrom(
        backgroundColor: o.isSelfOrder ? BK.makan : BK.accent,
        padding: const EdgeInsets.symmetric(vertical: 14),
      ),
      onPressed: _busy ? null : () => _pay(o),
      icon: const Icon(Icons.payments_outlined, size: 18),
      label: Text(
        'Bayar Rp${rupiah(o.balanceDue)}',
        style: const TextStyle(fontWeight: FontWeight.w800),
      ),
    ),
  );

  // Auto-buka sheet pembayaran untuk tenant pay_first. PENTING: tak lagi memicu
  // checkout online otomatis (itu bikin attempt pending orphan tiap buka layar) —
  // cukup buka sheet, customer memilih & menekan CTA sendiri.
  Future<void> _autoPromptPayFirst(CustomerOrderDetail o) async {
    if (!mounted || _busy) return;
    if (_hasGateway(o) || o.manualMethods.isNotEmpty) {
      await _pay(o);
    }
  }

  /// Satu pintu pembayaran: buka sheet metode yang memuat opsi "online otomatis"
  /// (gateway, radio) DAN metode manual (transfer/QRIS) sekaligus. Checkout/attempt
  /// baru dibuat SETELAH customer menekan CTA — bukan saat sheet dibuka.
  Future<void> _pay(CustomerOrderDetail o) async {
    final hasG = _hasGateway(o);
    final methods = o.manualMethods;
    if (!hasG && methods.isEmpty) {
      BkToast.info(
        context,
        'Metode pembayaran belum aktif',
        subtitle: 'Bayar di kasir atau hubungi tenant.',
      );
      return;
    }
    final repo = context.read<CustomerBookingRepository>();
    final result =
        await showModalBottomSheet<
          ({String method, String note, String proofUrl})
        >(
          context: context,
          backgroundColor: BK.card,
          isScrollControlled: true,
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
          ),
          builder: (_) => _ManualPaySheet(
            orderId: widget.orderId,
            repo: repo,
            methods: methods,
            amount: o.balanceDue,
            hasGateway: hasG,
          ),
        );
    if (result == null || !mounted) return;
    // Opsi gateway otomatis dipilih dari dalam sheet → alihkan ke checkout online.
    if (result.method == _kOnlineMethod) {
      await _payOnline(o);
      return;
    }
    setState(() => _busy = true);
    try {
      await repo.orderManualPayment(
        widget.orderId,
        method: result.method,
        note: result.note,
        proofUrl: result.proofUrl,
      );
      if (!mounted) return;
      final byBookinaja =
          result.method.toLowerCase() == 'bookinaja_qris_static';
      BkToast.success(
        context,
        'Pembayaran diajukan',
        subtitle: byBookinaja
            ? 'Sedang diverifikasi tim Bookinaja — tidak instan.'
            : 'Menunggu verifikasi tenant.',
      );
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // --- helpers ---
  Widget _cardTitle(IconData icon, String title) => Row(
    children: [
      Icon(icon, size: 16, color: BK.ink2),
      const SizedBox(width: 6),
      Text(title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
    ],
  );

  Widget _row(String k, String v, {bool strong = false, bool danger = false}) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: Text(k, style: BKText.bodyMdN)),
            const SizedBox(width: 8),
            Text(
              v,
              style: TextStyle(
                fontSize: strong ? 15 : 13.5,
                fontWeight: strong ? FontWeight.w800 : FontWeight.w600,
                color: danger ? BK.crit : BK.ink,
              ),
            ),
          ],
        ),
      );
}

/// Sheet pilih metode manual + upload bukti transfer + catatan. Untuk metode
/// transfer/VA/QRIS bukti wajib diunggah (di-upload dulu → dapat URL → dikirim
/// bersama pengajuan) agar tenant bisa memverifikasi.
/// Sentinel: opsi "bayar online otomatis" (gateway) dipilih dari dalam sheet.
const String _kOnlineMethod = '__online__';

class _ManualPaySheet extends StatefulWidget {
  final String orderId;
  final CustomerBookingRepository repo;
  final List<PaymentMethodOption> methods;
  final int amount;
  final bool hasGateway;
  const _ManualPaySheet({
    required this.orderId,
    required this.repo,
    required this.methods,
    required this.amount,
    this.hasGateway = false,
  });
  @override
  State<_ManualPaySheet> createState() => _ManualPaySheetState();
}

class _ManualPaySheetState extends State<_ManualPaySheet> {
  final _picker = ImagePicker();
  PaymentMethodOption? _method;
  bool _onlineSelected =
      false; // opsi "bayar online otomatis" (gateway) dipilih
  final _noteCtrl = TextEditingController();
  String? _proofUrl;
  String? _proofLocalPath;
  bool _uploading = false;

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  /// Metode berbasis transfer/VA/QRIS butuh bukti; e-wallet/lainnya opsional.
  bool _needsProof(PaymentMethodOption m) {
    final c = '${m.category} ${m.code}'.toLowerCase();
    return c.contains('transfer') ||
        c.contains('bank') ||
        c.contains('va') ||
        c.contains('qr');
  }

  Future<void> _pickProof() async {
    final source = await pickImageSource(context, title: 'Unggah bukti bayar');
    if (source == null) return;
    try {
      final x = await _picker.pickImage(
        source: source,
        imageQuality: 70,
        maxWidth: 1600,
      );
      if (x == null || !mounted) return;
      setState(() {
        _uploading = true;
        _proofLocalPath = x.path;
      });
      final url = await widget.repo.uploadOrderProof(widget.orderId, x.path);
      if (!mounted) return;
      setState(() {
        _proofUrl = url;
        _uploading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _proofLocalPath = null;
      });
      BkToast.error(context, friendlyError(e));
    }
  }

  bool get _canSubmit {
    if (_onlineSelected) return !_uploading;
    final m = _method;
    if (m == null || _uploading) return false;
    if (_needsProof(m) && (_proofUrl == null || _proofUrl!.isEmpty)) {
      return false;
    }
    return true;
  }

  Future<void> _copyBankDetail(PaymentMethodOption m) async {
    final text = m.accountNumber.isNotEmpty ? m.accountNumber : m.bankDetail;
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    BkToast.success(context, 'Nomor rekening disalin');
  }

  // Unduh gambar QR lalu buka share sheet (customer bisa simpan ke galeri).
  Future<void> _saveQr(String url, String label) async {
    if (url.isEmpty) return;
    try {
      final res = await http.get(Uri.parse(url));
      if (res.statusCode != 200) throw Exception('http ${res.statusCode}');
      final slug = label
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
          .replaceAll(RegExp(r'^-|-$'), '');
      final dir = await getTemporaryDirectory();
      final file = File(
        '${dir.path}/qris-${slug.isEmpty ? 'pembayaran' : slug}.png',
      );
      await file.writeAsBytes(res.bodyBytes);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)], subject: 'QRIS $label'));
    } catch (_) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menyimpan QR');
    }
  }

  // Langkah bayar manual yang jelas per jenis metode.
  List<String> _paySteps(PaymentMethodOption m) {
    final amt = 'Rp${rupiah(widget.amount)}';
    if (m.isBookinajaManaged) {
      return [
        'Scan QRIS atau simpan ke galeri.',
        'Bayar tepat sebesar $amt.',
        'Screenshot bukti pembayaran.',
        'Unggah bukti, lalu ajukan.',
      ];
    }
    if (m.isQris) {
      return [
        'Scan QRIS atau simpan ke galeri.',
        'Bayar tepat sebesar $amt.',
        'Screenshot bukti pembayaran.',
        'Unggah bukti, lalu ajukan.',
      ];
    }
    if (m.bankDetail.isNotEmpty) {
      return [
        'Transfer tepat $amt ke rekening di atas (ketuk untuk salin nomor).',
        'Screenshot bukti transfer.',
        'Unggah bukti, lalu ajukan.',
      ];
    }
    return ['Bayar tepat $amt sesuai metode.', 'Unggah bukti, lalu ajukan.'];
  }

  Widget _payStepsCard(PaymentMethodOption m) {
    final steps = _paySteps(m);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'CARA BAYAR',
            style: BKText.caption.copyWith(
              fontWeight: FontWeight.w800,
              color: BK.ink3,
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 8),
          for (var i = 0; i < steps.length; i++)
            Padding(
              padding: EdgeInsets.only(bottom: i == steps.length - 1 ? 0 : 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 20,
                    height: 20,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: BK.accent,
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      '${i + 1}',
                      style: BKText.caption.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      steps[i],
                      style: BKText.bodySmN.copyWith(
                        color: BK.ink2,
                        height: 1.35,
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final needsProof = _method != null && _needsProof(_method!);
    // Tinggi di-cap & CTA dipatok agar tombol selalu terjangkau — sheet ini
    // bisa panjang (QR + detail rekening + bukti).
    final maxH = MediaQuery.of(context).size.height * 0.9;
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 4),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('Bayar Rp${rupiah(widget.amount)}', style: BKText.t17),
                    const SizedBox(height: 4),
                    Text(
                      _method?.isBookinajaManaged == true
                          ? 'QRIS Bookinaja · verifikasi manual.'
                          : 'Pilih metode dan ikuti cara bayar.',
                      style: BKText.bodySmN,
                    ),
                    const SizedBox(height: 14),
                    if (widget.hasGateway) ...[
                      _onlineTile(),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          const Expanded(child: Divider(color: BK.line)),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                            child: Text(
                              'atau metode lain',
                              style: BKText.hintN,
                            ),
                          ),
                          const Expanded(child: Divider(color: BK.line)),
                        ],
                      ),
                      const SizedBox(height: 6),
                    ],
                    _methodSelector(),
                    if (_method != null &&
                        _method!.instructions.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(11),
                        decoration: BoxDecoration(
                          color: BK.accentSoft,
                          borderRadius: BorderRadius.circular(BK.rSm),
                        ),
                        child: Text(
                          _method!.instructions,
                          style: BKText.captionN.copyWith(
                            color: BK.accent,
                            height: 1.4,
                          ),
                        ),
                      ),
                    ],
                    // QRIS statis: tampilkan gambar QR tenant agar customer bisa scan.
                    if (_method != null &&
                        _method!.isQris &&
                        _method!.qrImageUrl.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'Scan QRIS ini',
                              style: BKText.caption.copyWith(
                                fontWeight: FontWeight.w700,
                                color: BK.ink2,
                              ),
                            ),
                            const SizedBox(height: 8),
                            ClipRRect(
                              borderRadius: BorderRadius.circular(BK.rSm),
                              child: BkImage(
                                _method!.qrImageUrl,
                                cdnWidth: 520,
                                width: 240,
                                height: 240,
                                fit: BoxFit.contain,
                                error: Container(
                                  width: 240,
                                  height: 240,
                                  color: BK.card2,
                                  child: const Icon(
                                    Icons.qr_code_2_rounded,
                                    size: 40,
                                    color: BK.ink3,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: () => _saveQr(
                                _method!.qrImageUrl,
                                _method!.displayName,
                              ),
                              icon: const Icon(
                                Icons.download_rounded,
                                size: 16,
                              ),
                              label: const Text('Simpan QRIS'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: BK.ink2,
                                side: const BorderSide(color: BK.line),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(BK.rSm),
                                ),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                  vertical: 10,
                                ),
                              ),
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Setelah bayar, unggah bukti di bawah.',
                              style: BKText.hintN,
                            ),
                          ],
                        ),
                      ),
                    ],
                    // Transfer bank: tampilkan detail rekening (bisa disalin).
                    if (_method != null &&
                        !_method!.isQris &&
                        _method!.bankDetail.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      GestureDetector(
                        onTap: () => _copyBankDetail(_method!),
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: BK.card2,
                            borderRadius: BorderRadius.circular(BK.rSm),
                            border: Border.all(color: BK.line),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.account_balance_rounded,
                                size: 18,
                                color: BK.ink2,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (_method!.bankName.isNotEmpty)
                                      Text(
                                        _method!.bankName,
                                        style: BKText.bodySm.copyWith(
                                          fontWeight: FontWeight.w800,
                                          color: BK.ink,
                                        ),
                                      ),
                                    if (_method!.accountNumber.isNotEmpty)
                                      Text(
                                        _method!.accountNumber,
                                        style: BKText.bodyLg.copyWith(
                                          fontWeight: FontWeight.w700,
                                          letterSpacing: 0.5,
                                        ),
                                      ),
                                    if (_method!.accountName.isNotEmpty)
                                      Text(
                                        'a.n. ${_method!.accountName}',
                                        style: BKText.hintN,
                                      ),
                                  ],
                                ),
                              ),
                              const Icon(
                                Icons.copy_rounded,
                                size: 16,
                                color: BK.ink3,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                    if (_method != null) ...[
                      const SizedBox(height: 12),
                      _payStepsCard(_method!),
                    ],
                    if (needsProof) ...[
                      const SizedBox(height: 12),
                      _proofRow(),
                    ],
                    if (!_onlineSelected) ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: _noteCtrl,
                        style: BKText.bodyLgN.copyWith(color: BK.ink),
                        decoration: InputDecoration(
                          labelText: 'Referensi / catatan (opsional)',
                          isDense: true,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(BK.rSm),
                          ),
                        ),
                      ),
                    ],
                    if (_onlineSelected) ...[
                      const SizedBox(height: 10),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(11),
                        decoration: BoxDecoration(
                          color: BK.accentSoft,
                          borderRadius: BorderRadius.circular(BK.rSm),
                        ),
                        child: Text(
                          'Pilih kartu, VA, atau QRIS di halaman pembayaran.',
                          style: BKText.captionN.copyWith(
                            color: BK.accent,
                            height: 1.4,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    disabledBackgroundColor: BK.line,
                  ),
                  onPressed: _canSubmit
                      ? () => Navigator.pop(
                          context,
                          _onlineSelected
                              ? (method: _kOnlineMethod, note: '', proofUrl: '')
                              : (
                                  method: _method!.code,
                                  note: _noteCtrl.text.trim(),
                                  proofUrl: _proofUrl ?? '',
                                ),
                        )
                      : null,
                  child: Text(
                    _onlineSelected
                        ? 'Bayar online otomatis'
                        : _method == null
                        ? 'Pilih metode dulu'
                        : (_uploading
                              ? 'Mengunggah bukti…'
                              : (needsProof &&
                                        (_proofUrl == null ||
                                            _proofUrl!.isEmpty)
                                    ? 'Upload bukti dulu'
                                    : 'Ajukan pembayaran')),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Tile "bayar online otomatis" (gateway): pelunasan seketika tanpa verifikasi
  /// manual. Dipilih → tutup sheet & alihkan ke checkout (dihandle pemanggil).
  Widget _onlineTile() {
    final on = _onlineSelected;
    return GestureDetector(
      onTap: () => setState(() {
        _onlineSelected = true;
        _method = null; // saling eksklusif dgn metode manual
      }),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(
            color: on ? BK.accent : BK.line,
            width: on ? 1.5 : 1,
          ),
        ),
        child: Row(
          children: [
            Icon(
              on ? Icons.radio_button_checked : Icons.radio_button_unchecked,
              size: 20,
              color: on ? BK.accent : BK.ink3,
            ),
            const SizedBox(width: 10),
            const Icon(Icons.bolt_rounded, size: 20, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Bayar online otomatis',
                    style: BKText.bodyStrong.copyWith(
                      fontWeight: FontWeight.w800,
                      color: on ? BK.accent : BK.ink,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    'Kartu / VA / QRIS · lunas seketika',
                    style: BKText.hintN.copyWith(color: BK.ink2),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Selektor adaptif: ≤3 metode = tile penuh; >3 = grid chip 2-kolom ringkas.
  Widget _methodSelector() {
    if (widget.methods.length <= 3) {
      return Column(children: [for (final m in widget.methods) _methodTile(m)]);
    }
    final rows = <Widget>[];
    for (var i = 0; i < widget.methods.length; i += 2) {
      rows.add(
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Row(
            children: [
              Expanded(child: _methodChip(widget.methods[i])),
              const SizedBox(width: 8),
              Expanded(
                child: i + 1 < widget.methods.length
                    ? _methodChip(widget.methods[i + 1])
                    : const SizedBox.shrink(),
              ),
            ],
          ),
        ),
      );
    }
    return Column(children: rows);
  }

  Widget _methodChip(PaymentMethodOption m) {
    final on = _method?.code == m.code;
    final c = '${m.category} ${m.code}'.toLowerCase();
    final icon = c.contains('qr')
        ? Icons.qr_code_2_rounded
        : (c.contains('wallet') || c.contains('ewallet'))
        ? Icons.account_balance_wallet_outlined
        : Icons.account_balance_rounded;
    return GestureDetector(
      onTap: () => setState(() {
        _method = m;
        _onlineSelected = false;
      }),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(
            color: on ? BK.accent : BK.line,
            width: on ? 1.4 : 1,
          ),
        ),
        child: Row(
          children: [
            Icon(icon, size: 18, color: on ? BK.accent : BK.ink2),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                m.displayName,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyMd.copyWith(color: on ? BK.accent : BK.ink),
              ),
            ),
            if (on)
              const Icon(
                Icons.check_circle_rounded,
                size: 16,
                color: BK.accent,
              ),
          ],
        ),
      ),
    );
  }

  Widget _proofRow() {
    if (_proofLocalPath != null) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.liveSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.live, width: 1.5),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.r10),
              child: Image.file(
                File(_proofLocalPath!),
                width: 72,
                height: 72,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => Container(
                  width: 72,
                  height: 72,
                  color: BK.card2,
                  child: const Icon(Icons.image_outlined, color: BK.ink3),
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      Icon(
                        _uploading ? Icons.upload_rounded : Icons.check_circle,
                        size: 19,
                        color: _uploading ? BK.ink3 : BK.live,
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          _uploading
                              ? 'Mengunggah bukti…'
                              : 'Bukti siap dikirim',
                          style: BKText.bodyMd.copyWith(
                            fontWeight: FontWeight.w800,
                            color: _uploading ? BK.ink3 : BK.live,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  TextButton.icon(
                    onPressed: _uploading ? null : _pickProof,
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 32),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    icon: const Icon(Icons.swap_horiz_rounded, size: 17),
                    label: const Text('Ganti bukti'),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return InkWell(
      onTap: _uploading ? null : _pickProof,
      borderRadius: BorderRadius.circular(BK.radius),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.accent, width: 1.5),
        ),
        child: Row(
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: const BoxDecoration(
                color: BK.accent,
                shape: BoxShape.circle,
              ),
              child: _uploading
                  ? const Padding(
                      padding: EdgeInsets.all(14),
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(
                      Icons.add_photo_alternate_rounded,
                      size: 25,
                      color: Colors.white,
                    ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          _uploading
                              ? 'Mengunggah bukti…'
                              : 'Unggah bukti pembayaran',
                          style: BKText.bodyLg.copyWith(
                            fontWeight: FontWeight.w800,
                            color: BK.ink,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: BK.crit,
                          borderRadius: BorderRadius.circular(BK.r10),
                        ),
                        child: Text(
                          'WAJIB',
                          style: BKText.small.copyWith(
                            color: Colors.white,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 5),
                  Text(
                    'Ketuk untuk ambil foto atau pilih dari galeri',
                    style: BKText.bodySmN.copyWith(color: BK.ink2),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, color: BK.accent),
          ],
        ),
      ),
    );
  }

  Widget _methodTile(PaymentMethodOption m) {
    final on = _method?.code == m.code;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: GestureDetector(
        onTap: () => setState(() {
          _method = m;
          _onlineSelected = false;
        }),
        child: Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: on ? BK.accentSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(
              color: on ? BK.accent : BK.line,
              width: on ? 1.5 : 1,
            ),
          ),
          child: Row(
            children: [
              Icon(
                on ? Icons.radio_button_checked : Icons.radio_button_off,
                size: 20,
                color: on ? BK.accent : BK.ink3,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  m.displayName,
                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
