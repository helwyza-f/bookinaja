import '../../widgets/floating_nav_host.dart';
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../theme.dart';
import '../../ui/error_text.dart';
import '../../models/customer_booking.dart';
import '../../realtime/realtime_bus.dart';
import '../../realtime/realtime_event.dart';
import '../../state/async_value.dart';
import '../../state/my_bookings_controller.dart';
import '../../state/customer_shell_tab.dart';
import 'customer_booking_detail_screen.dart';
import 'customer_order_detail_screen.dart';
import 'customer_payment_screen.dart';
import 'tenant_profile_screen.dart';
import '../../ui/mascot.dart';

/// "Aktivitas" - tab Aktif & Riwayat: booking + self-order customer, live via
/// realtime. Kartu menampilkan status, status bayar, dan aksi lanjut bila perlu.
class MyBookingsScreen extends StatefulWidget {
  const MyBookingsScreen({super.key});
  @override
  State<MyBookingsScreen> createState() => _MyBookingsScreenState();
}

class _MyBookingsScreenState extends State<MyBookingsScreen> {
  StreamSubscription<RealtimeEvent>? _rtSub;
  Timer? _rtDebounce;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<MyBookingsController>().loadAll();
    });
    _rtSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }

  @override
  void dispose() {
    _rtSub?.cancel();
    _rtDebounce?.cancel();
    super.dispose();
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (!(type.startsWith('booking.') || type.startsWith('order.') || type.startsWith('payment.'))) {
      return;
    }
    // Reload koleksi (silent) - debounce agar burst event tak menembak berkali2.
    _rtDebounce?.cancel();
    _rtDebounce = Timer(const Duration(milliseconds: 400), () {
      if (mounted) context.read<MyBookingsController>().silentReload();
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<MyBookingsController>();
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          titleSpacing: 16,
          title: Text('Aktivitas', style: BKText.t20.copyWith(fontWeight: FontWeight.w900)),
          bottom: TabBar(
            labelColor: BK.accent,
            unselectedLabelColor: BK.ink3,
            indicatorColor: BK.accent,
            labelStyle: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800),
            tabs: [Tab(text: 'Aktif'), Tab(text: 'Riwayat')],
          ),
        ),
        body: TabBarView(
          children: [
            _list(c.active, onRefresh: c.loadActive, groupActions: true, emptyHint: 'Belum ada booking atau pesanan aktif.'),
            _list(c.history, onRefresh: c.loadHistory, emptyHint: 'Belum ada riwayat transaksi.'),
          ],
        ),
      ),
    );
  }

  Widget _list(AsyncValue<List<CustomerBookingItem>> state,
      {required Future<void> Function() onRefresh, required String emptyHint, bool groupActions = false}) {
    return state.when(
      loading: () => const LoadingList(),
      error: (e) => StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat',
        hint: friendlyError(e),
        action: FilledButton(style: FilledButton.styleFrom(backgroundColor: BK.accent), onPressed: onRefresh, child: const Text('Coba lagi')),
      ),
      data: (items) {
        if (items.isEmpty) {
          return StateView(
            mascot: MascotPose.empty,
            icon: Icons.event_available_outlined,
            color: BK.ink3,
            title: 'Kosong',
            hint: emptyHint,
            action: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () => CustomerShellTab.go(CustomerShellTab.discover),
              icon: const Icon(Icons.explore_outlined, size: 18),
              label: const Text('Jelajahi tenant'),
            ),
          );
        }
        // Susun konten: bila groupActions, angkat item "perlu tindakan" ke atas
        // di bawah header, lalu sisanya. Header hanya muncul bila keduanya ada.
        final children = <Widget>[];
        if (groupActions) {
          final actions = items.where((e) => e.needsAction).toList();
          final rest = items.where((e) => !e.needsAction).toList();
          if (actions.isNotEmpty) {
            children.add(_sectionHeader('Perlu tindakan', accent: true));
            for (final it in actions) {
              children.add(Padding(padding: const EdgeInsets.only(bottom: 10), child: _BookingCard(it)));
            }
            if (rest.isNotEmpty) children.add(_sectionHeader('Lainnya'));
          }
          for (final it in rest) {
            children.add(Padding(padding: const EdgeInsets.only(bottom: 10), child: _BookingCard(it)));
          }
        } else {
          for (final it in items) {
            children.add(Padding(padding: const EdgeInsets.only(bottom: 10), child: _BookingCard(it)));
          }
        }
        return RefreshIndicator(
          color: BK.accent,
          onRefresh: onRefresh,
          child: ListView(
            padding: EdgeInsets.fromLTRB(16, 12, 16, FloatingNavScope.reserveOf(context)),
            physics: const AlwaysScrollableScrollPhysics(),
            children: children,
          ),
        );
      },
    );
  }

  Widget _sectionHeader(String text, {bool accent = false}) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 4, 2, 10),
        child: Row(children: [
          if (accent) ...[
            const Icon(Icons.bolt_rounded, size: 15, color: BK.accent),
            const SizedBox(width: 5),
          ],
          Text(text.toUpperCase(),
              style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: accent ? BK.accent : BK.ink3, letterSpacing: 0.8)),
        ]),
      );
}

class _BookingCard extends StatelessWidget {
  final CustomerBookingItem b;
  const _BookingCard(this.b);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => _openDetail(context, b),
      child: BKCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Baris jenis: badge kategori (Booking / Pesan di Meja / Bawa pulang)
            // di kiri, status di kanan - pemisah konteks yang jelas.
            Row(children: [
              _typeBadge(b),
              const Spacer(),
              _statusPill(b.status),
            ]),
            const SizedBox(height: 8),
            Text(b.tenantName.isEmpty ? 'Tenant' : b.tenantName,
                maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
            if (_contextLine(b).isNotEmpty) ...[
              const SizedBox(height: 2),
              Text(_contextLine(b), style: BKText.bodySmN.copyWith(color: BK.ink2)),
            ],
            // Progres penyiapan self-order (Diterima/Disiapkan/Siap) langsung di
            // kartu - customer tak perlu buka detail untuk tahu.
            if (b.fulfillmentLabel.isNotEmpty) ...[
              const SizedBox(height: 8),
              Align(alignment: Alignment.centerLeft, child: _fulfillPill(b.fulfillmentStatus, b.fulfillmentLabel, b.isDineIn)),
            ],
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.schedule, size: 14, color: BK.ink3),
                const SizedBox(width: 5),
                Text(_fmtDate(b.date), style: BKText.captionN),
                const Spacer(),
                Text('Rp${rupiah(b.grandTotal)}', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
              ],
            ),
            if (b.balanceDue > 0) ...[
              const SizedBox(height: 4),
              Align(
                alignment: Alignment.centerRight,
                child: Text('Sisa Rp${rupiah(b.balanceDue)}', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.crit)),
              ),
            ],
            // Badge status bayar (payment-truth) - jelas: perlu bayar, di lokasi,
            // bukti direview, atau menunggu pelunasan.
            if (b.payInfo != null) ...[
              const SizedBox(height: 8),
              Align(alignment: Alignment.centerLeft, child: _payBadge(b.payInfo!)),
            ],
            // Order dibayar dari layar detail order (endpoint bayarnya beda dari
            // booking); tombol cepat ini khusus booking.
            if (b.needsPayment && !b.isOrder) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                  ),
                  onPressed: () => _openPayment(context, b.id),
                  icon: const Icon(Icons.payments_outlined, size: 18),
                  label: Text('Lanjutkan pembayaran', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
                ),
              ),
            ],
            // Loop retensi: transaksi selesai → "Pesan lagi" 1-tap balik ke
            // tenant (butuh slug dari list). Booking → katalog, order → menu.
            if (b.isTerminal && b.tenantSlug.isNotEmpty) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: BK.accent,
                    side: const BorderSide(color: BK.accent),
                    padding: const EdgeInsets.symmetric(vertical: 11),
                  ),
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                      builder: (_) => TenantProfileScreen(
                            slug: b.tenantSlug,
                            fallbackName: b.tenantName,
                          ))),
                  icon: const Icon(Icons.replay_rounded, size: 18),
                  label: Text(b.isOrder ? 'Pesan lagi' : 'Booking lagi',
                      style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

void _openPayment(BuildContext context, String bookingId) {
  Navigator.of(context).push(
    MaterialPageRoute(builder: (_) => CustomerPaymentScreen(bookingId: bookingId)),
  );
}

/// Tap → screen detail penuh: booking vs order punya layar masing-masing.
void _openDetail(BuildContext context, CustomerBookingItem b) {
  final page = b.isOrder
      ? CustomerOrderDetailScreen(orderId: b.id)
      : CustomerBookingDetailScreen(bookingId: b.id);
  Navigator.of(context).push(MaterialPageRoute(builder: (_) => page)).then((_) {
    if (context.mounted) context.read<MyBookingsController>().loadAll();
  });
}

/// Badge jenis transaksi - pemisah visual yang jelas antara Booking (biru) dan
/// self-order (oranye): "Booking", "Pesan di Meja", "Bawa pulang", atau "Order".
Widget _typeBadge(CustomerBookingItem b) {
  final (String label, IconData icon, Color fg, Color bg) = b.isOrder
      ? (b.isDineIn
              ? 'Pesan di Meja'
              : b.isTakeaway
                  ? 'Bawa pulang'
                  : 'Order',
          b.isDineIn ? Icons.restaurant_menu_rounded : Icons.takeout_dining_rounded, BK.makan, BK.makanSoft)
      : ('Booking', Icons.event_available_rounded, BK.accent, BK.accentSoft);
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.r20)),
    child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 12, color: fg),
      const SizedBox(width: 5),
      Text(label, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: fg)),
    ]),
  );
}

/// Baris konteks di bawah nama tenant. Jenis sudah di badge, jadi di sini cukup
/// meja (dine-in) / nama resource (booking). Takeaway → kosong.
String _contextLine(CustomerBookingItem b) {
  if (b.isDineIn) return b.tableLabel.isNotEmpty ? 'Meja ${b.tableLabel}' : '';
  if (b.isTakeaway) return '';
  return b.resource;
}

/// Pill progres penyiapan self-order - hijau bila siap, oranye (makan) selagi
/// jalan.
Widget _fulfillPill(String status, String label, bool isDineIn) {
  final ready = status == 'ready';
  final fg = ready ? BK.live : BK.makan;
  final bg = ready ? BK.liveSoft : BK.makanSoft;
  final text = ready ? (isDineIn ? 'Siap diantar' : 'Siap diambil') : label;
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.rPill)),
    child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(ready ? Icons.check_circle_rounded : Icons.restaurant_rounded, size: 12, color: fg),
      const SizedBox(width: 5),
      Text(text, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: fg)),
    ]),
  );
}

/// Badge status bayar customer (ikon + label berkode-warna).
Widget _payBadge(CustomerPayInfo info) {
  final (Color fg, Color bg, IconData icon) = switch (info.tone) {
    CustomerPayTone.review => (BK.pend, BK.pendSoft, Icons.fact_check_outlined),
    CustomerPayTone.partial => (BK.accent, BK.accentSoft, Icons.timelapse_rounded),
    CustomerPayTone.venue => (BK.ink3, BK.card2, Icons.storefront_outlined),
    CustomerPayTone.unpaid => (BK.crit, BK.critSoft, Icons.schedule_rounded),
  };
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.rPill)),
    child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 12, color: fg),
      const SizedBox(width: 5),
      Text(info.label, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: fg, letterSpacing: .2)),
    ]),
  );
}

Widget _statusPill(String status) {
  switch (status) {
    case 'completed':
      return Pill.live('Selesai');
    case 'active':
    case 'ongoing':
      return Pill.live('Berlangsung');
    case 'confirmed':
      return Pill.acc('Siap');
    case 'pending':
      return Pill.pend('Menunggu');
    // Status order (self-order / direct sale) agar tak tampil mentah.
    case 'open':
      return Pill.acc('Berjalan');
    case 'pending_payment':
      return Pill.pend('Menunggu bayar');
    case 'paid':
    case 'settled':
      return Pill.live('Lunas');
    case 'cancelled':
    case 'canceled':
    case 'void':
      return Pill.mut('Batal');
    case 'no_show':
      return Pill.mut('Tidak hadir');
    default:
      return Pill.mut(status.isEmpty ? '-' : status);
  }
}

String _fmtDate(DateTime? d) {
  if (d == null) return '-';
  String two(int n) => n.toString().padLeft(2, '0');
  return '${bkDateShort(d)} · ${two(d.hour)}:${two(d.minute)}';
}
