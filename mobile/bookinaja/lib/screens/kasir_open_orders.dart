import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import 'kasir_history.dart';
import 'kasir_order_detail.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';

/// Hub Pesanan kasir — satu tempat untuk bon **Terbuka** (berjalan, belum
/// ditutup) dan **Riwayat** (transaksi final). Menggantikan dua destinasi lama
/// (papan aksi "Kasir" + daftar "Order") yang isinya tumpang tindih.
class KasirOpenOrdersScreen extends StatefulWidget {
  const KasirOpenOrdersScreen({super.key});

  @override
  State<KasirOpenOrdersScreen> createState() => _KasirOpenOrdersScreenState();
}

class _KasirOpenOrdersScreenState extends State<KasirOpenOrdersScreen>
    with SingleTickerProviderStateMixin {
  late Future<List<PosOrder>> _future;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;
  bool _wasVisible = false;
  late final TabController _tabs = TabController(length: 2, vsync: this);

  @override
  void initState() {
    super.initState();
    _future = context.read<PosController>().fetchOpenOrders();
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }

  void _reload() {
    if (!mounted) return;
    // Block body — arrow `() => _future = ...` MENGEMBALIKAN Future (nilai
    // assignment), yang dilarang setState dan memicu exception di tengah frame.
    final f = context.read<PosController>().fetchOpenOrders();
    setState(() {
      _future = f;
    });
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!(type.startsWith('booking.') ||
        type.startsWith('payment.') ||
        type.startsWith('session.') ||
        type.startsWith('order.'))) {
      return;
    }
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 400), () {
      if (mounted) _reload();
    });
  }

  String _time(DateTime? d) {
    if (d == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final visible = TickerMode.valuesOf(context).enabled;
    if (visible && !_wasVisible) {
      _wasVisible = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _reload();
      });
    } else if (!visible && _wasVisible) {
      _wasVisible = false;
    }

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        titleSpacing: 16,
        title: const Text('Pesanan', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: BK.ink)),
        bottom: TabBar(
          controller: _tabs,
          isScrollable: false,
          labelColor: BK.accent,
          unselectedLabelColor: BK.ink3,
          indicatorColor: BK.accent,
          indicatorSize: TabBarIndicatorSize.label,
          labelStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
          unselectedLabelStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
          tabs: const [Tab(text: 'Terbuka'), Tab(text: 'Riwayat')],
        ),
      ),
      body: TabBarView(
        controller: _tabs,
        children: [
          _openBody(),
          const KasirHistoryList(),
        ],
      ),
    );
  }

  Widget _openBody() {
    return FutureBuilder<List<PosOrder>>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const LoadingList(count: 4);
        }
        if (snap.hasError) {
          return StateView(
            mascot: MascotPose.error,
            icon: Icons.wifi_off_rounded,
            color: BK.crit,
            title: 'Gagal memuat',
            hint: '${snap.error}',
            action: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _reload,
              child: const Text('Coba lagi'),
            ),
          );
        }
        final orders = snap.data ?? const [];
        if (orders.isEmpty) {
          return const StateView(
            mascot: MascotPose.empty,
            icon: Icons.table_restaurant_outlined,
            color: BK.ink3,
            title: 'Tidak ada pesanan terbuka',
            hint: 'Buka pesanan dari keranjang kasir untuk memulai bon berjalan.',
          );
        }
        return RefreshIndicator(
          color: BK.accent,
          onRefresh: () async => _reload(),
          child: ListView.separated(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            itemCount: orders.length,
            separatorBuilder: (_, _) => const SizedBox(height: 12),
            itemBuilder: (_, i) => _OpenOrderCard(order: orders[i], time: _time, onChanged: _reload),
          ),
        );
      },
    );
  }
}

class _OpenOrderCard extends StatelessWidget {
  final PosOrder order;
  final String Function(DateTime?) time;
  final VoidCallback onChanged;
  const _OpenOrderCard({required this.order, required this.time, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final itemCount = order.items.fold<int>(0, (a, l) => a + l.quantity);
    return InkWell(
      borderRadius: BorderRadius.circular(20),
      onTap: () async {
        await Navigator.of(context).push(
          adaptiveRoute(KasirOrderDetailScreen(orderId: order.id)),
        );
        onChanged(); // segarkan daftar setelah aksi di detail
      },
      child: BKCard(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: BK.pendSoft,
                borderRadius: BorderRadius.circular(14),
              ),
              child: const Icon(Icons.receipt_long_rounded, color: BK.pend, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          order.orderNumber,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: BK.ink),
                        ),
                      ),
                      const SizedBox(width: 8),
                      _statusChip(order.isPrepaidSettled ? 'Lunas' : 'Terbuka', order.isPrepaidSettled ? BK.live : BK.pend),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${itemCount > 0 ? '$itemCount item · ' : ''}${time(order.createdAt)}',
                    style: const TextStyle(fontSize: 11.5, color: BK.ink3),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Text(
                        'Rp${rupiah(order.grandTotal)}',
                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: BK.ink),
                      ),
                      if (order.balanceDue > 0) ...[
                        const SizedBox(width: 8),
                        Text(
                          'Sisa Rp${rupiah(order.balanceDue)}',
                          style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: BK.crit),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ],
        ),
      ),
    );
  }

  Widget _statusChip(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(999)),
      child: Text(label, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: color)),
    );
  }
}
