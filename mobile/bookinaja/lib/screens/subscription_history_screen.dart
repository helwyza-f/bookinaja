import 'dart:async';

import 'package:flutter/material.dart';
import '../ui/responsive.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../repositories/billing_repository.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../theme.dart';
import 'subscription_payment_detail_screen.dart';

class SubscriptionHistoryScreen extends StatefulWidget {
  const SubscriptionHistoryScreen({super.key});

  @override
  State<SubscriptionHistoryScreen> createState() =>
      _SubscriptionHistoryScreenState();
}

class _SubscriptionHistoryScreenState extends State<SubscriptionHistoryScreen> {
  List<SubscriptionOrder> _orders = const [];
  bool _loading = true;
  bool _failed = false;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  @override
  void initState() {
    super.initState();
    _load();
    _realtimeSub = RealtimeBus.instance.events.listen((event) {
      if (!event.type.toLowerCase().startsWith('subscription.payment_')) return;
      _refreshDebounce?.cancel();
      _refreshDebounce = Timer(const Duration(milliseconds: 300), _load);
    });
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    if (mounted) setState(() => _loading = true);
    try {
      final orders = await context
          .read<BillingRepository>()
          .getSubscriptionOrders(limit: 50);
      if (!mounted) return;
      setState(() {
        _orders = orders;
        _failed = false;
      });
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Riwayat Pembayaran', style: BKText.title),
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: _load,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                Text(
                  'Pembayaran Langganan',
                  style: BKText.t20.copyWith(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 4),
                Text(
                  'Pantau pembayaran, pengajuan yang sedang diverifikasi, dan transaksi sebelumnya.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
                ),
                const SizedBox(height: 16),
                if (_loading && _orders.isEmpty)
                  const _HistorySkeleton()
                else if (_failed && _orders.isEmpty)
                  _HistoryMessage(
                    icon: Icons.cloud_off_outlined,
                    title: 'Riwayat gagal dimuat',
                    subtitle: 'Periksa koneksi, lalu coba lagi.',
                    action: TextButton(
                      onPressed: _load,
                      child: const Text('Coba lagi'),
                    ),
                  )
                else if (_orders.isEmpty)
                  const _HistoryMessage(
                    icon: Icons.receipt_long_outlined,
                    title: 'Belum ada pembayaran',
                    subtitle: 'Transaksi langganan akan muncul di sini.',
                  )
                else
                  BKCard(
                    padding: EdgeInsets.zero,
                    child: Column(
                      children: [
                        for (var i = 0; i < _orders.length; i++) ...[
                          _SubscriptionOrderRow(
                            order: _orders[i],
                            onTap: () async {
                              final changed = await Navigator.of(context)
                                  .push<bool>(
                                    MaterialPageRoute(
                                      builder: (_) =>
                                          SubscriptionPaymentDetailScreen(
                                            order: _orders[i],
                                          ),
                                    ),
                                  );
                              if (changed == true) _load();
                            },
                          ),
                          if (i != _orders.length - 1)
                            const Divider(height: 1, color: BK.line),
                        ],
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _HistorySkeleton extends StatelessWidget {
  const _HistorySkeleton();

  @override
  Widget build(BuildContext context) {
    return const BKCard(
      child: Column(
        children: [
          BKSkeleton(height: 62, radius: BK.r10),
          SizedBox(height: 10),
          BKSkeleton(height: 62, radius: BK.r10),
          SizedBox(height: 10),
          BKSkeleton(height: 62, radius: BK.r10),
        ],
      ),
    );
  }
}

class _HistoryMessage extends StatelessWidget {
  const _HistoryMessage({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.action,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return BKCard(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Center(
          child: Column(
            children: [
              Icon(icon, size: 32, color: BK.ink3),
              const SizedBox(height: 10),
              Text(
                title,
                style: BKText.body.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(subtitle, style: BKText.bodySmN.copyWith(color: BK.ink2)),
              if (action != null) ...[const SizedBox(height: 8), action!],
            ],
          ),
        ),
      ),
    );
  }
}

class _SubscriptionOrderRow extends StatelessWidget {
  const _SubscriptionOrderRow({required this.order, required this.onTap});

  final SubscriptionOrder order;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final plan = order.plan.isEmpty
        ? 'Langganan'
        : '${order.plan[0].toUpperCase()}${order.plan.substring(1)}';
    final interval = order.interval.toLowerCase() == 'annual'
        ? 'Tahunan'
        : 'Bulanan';
    final manual = order.paymentMethod.toLowerCase() == 'manual_qris';
    final method = manual ? 'QRIS Bookinaja' : 'Payment gateway';

    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.r10),
              ),
              child: Icon(
                manual
                    ? Icons.qr_code_2_rounded
                    : Icons.account_balance_wallet_outlined,
                size: 20,
                color: BK.ink2,
              ),
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '$plan · $interval',
                          style: BKText.bodySm.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      _orderStatus(order.status),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '$method · ${_orderDate(order.createdAt)}',
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    'Rp${rupiah(order.amount)}',
                    style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3, size: 20),
          ],
        ),
      ),
    );
  }
}

Widget _orderStatus(String raw) {
  switch (raw.toLowerCase()) {
    case 'awaiting_verification':
      return Pill.pend('Menunggu verifikasi');
    case 'paid':
    case 'settlement':
    case 'capture':
    case 'success':
      return Pill.live('Berhasil');
    case 'rejected':
      return Pill.crit('Ditolak');
    case 'cancel':
    case 'cancelled':
      return Pill.mut('Dibatalkan');
    case 'deny':
    case 'expire':
    case 'failure':
      return Pill.crit('Gagal');
    case 'pending':
    case 'created':
      return Pill.mut('Menunggu pembayaran');
    default:
      return Pill.mut(raw.isEmpty ? 'Tidak diketahui' : raw);
  }
}

String _orderDate(DateTime? date) {
  if (date == null) return '-';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  final hour = date.hour.toString().padLeft(2, '0');
  final minute = date.minute.toString().padLeft(2, '0');
  return '${date.day} ${months[date.month - 1]} ${date.year}, $hour.$minute';
}
