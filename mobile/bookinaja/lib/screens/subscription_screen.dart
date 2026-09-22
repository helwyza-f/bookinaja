import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../models/subscription_view.dart';
import '../repositories/billing_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../widgets/plan_cards.dart';
import '../widgets/subscription_actions.dart';

/// Layar "Kelola langganan" (dari hero Setelan). Tenang & informatif: status
/// paket aktif + hitung mundur, lalu pilih paket berbayar. Berbagi [PlanCards]
/// dengan paywall.
class SubscriptionScreen extends StatefulWidget {
  const SubscriptionScreen({super.key});

  @override
  State<SubscriptionScreen> createState() => _SubscriptionScreenState();
}

class _SubscriptionScreenState extends State<SubscriptionScreen> {
  BillingInterval _interval = BillingInterval.monthly;
  SubscriptionInfo? _sub;
  List<SubscriptionOrder> _orders = const [];
  List<PlanDef> _plans =
      kSellablePlans; // harga server (override-aware) bila ada
  bool _loading = true;
  String? _busyPlan;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final repo = context.read<BillingRepository>();
    try {
      final sub = await repo.getSubscription();
      if (mounted) setState(() => _sub = sub);
    } catch (_) {
      // Biarkan _sub null → fallback ke status dari AuthController.
    }
    try {
      final pricing = await repo.getPlanPricing();
      if (mounted && pricing.isNotEmpty) {
        setState(() => _plans = sellablePlansWith(pricing));
      }
    } catch (_) {
      // Gagal → tetap pakai harga default (_plans = kSellablePlans).
    }
    try {
      final orders = await repo.getSubscriptionOrders();
      if (mounted) setState(() => _orders = orders);
    } catch (_) {
      // Riwayat bersifat pelengkap; kegagalannya tidak menutup layar langganan.
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _select(String planKey) async {
    setState(() => _busyPlan = planKey);
    await runSubscriptionCheckout(
      context,
      planKey: planKey,
      interval: _interval,
    );
    if (mounted) {
      setState(() => _busyPlan = null);
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Langganan', style: BKText.title),
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: _load,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                SubscriptionStatusCard(
                  sub: _sub,
                  auth: auth,
                  loading: _loading,
                ),
                const SizedBox(height: 18),
                if (!auth.isOwner)
                  const _StaffNote()
                else ...[
                  Text(
                    'Pilih paket',
                    style: BKText.small.copyWith(
                      color: BK.ink3,
                      letterSpacing: 1,
                    ),
                  ),
                  const SizedBox(height: 10),
                  IntervalToggle(
                    value: _interval,
                    plans: _plans,
                    onChanged: (v) => setState(() => _interval = v),
                  ),
                  const SizedBox(height: 12),
                  PlanCards(
                    interval: _interval,
                    plans: _plans,
                    onSelect: _select,
                    busyPlan: _busyPlan,
                  ),
                  ScaleConsultRow(onTap: () => openScaleConsult(context)),
                  const SizedBox(height: 22),
                  _SubscriptionHistory(orders: _orders, loading: _loading),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StaffNote extends StatelessWidget {
  const _StaffNote();
  @override
  Widget build(BuildContext context) {
    return BKCard(
      color: BK.accentSoft,
      border: BK.accentSoft,
      child: Row(
        children: [
          Icon(Icons.info_outline, color: BK.accent, size: 20),
          SizedBox(width: 10),
          Expanded(
            child: Text(
              'Hanya owner workspace yang bisa mengubah langganan. Minta owner untuk mengaktifkan atau upgrade paket.',
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.35),
            ),
          ),
        ],
      ),
    );
  }
}

/// Kartu status paket aktif — pill status + hitung mundur, dipakai di layar
/// langganan (juga bisa dipakai ulang di tempat lain).
class SubscriptionStatusCard extends StatelessWidget {
  final SubscriptionInfo? sub;
  final AuthController auth;
  final bool loading;
  const SubscriptionStatusCard({
    super.key,
    required this.sub,
    required this.auth,
    this.loading = false,
  });

  @override
  Widget build(BuildContext context) {
    // Gabungkan data /billing/subscription (lebih otoritatif) dengan bootstrap.
    final status = (sub?.status.isNotEmpty == true
        ? sub!.status
        : auth.subscriptionStatus);
    final plan = (sub?.plan.isNotEmpty == true ? sub!.plan : auth.plan);
    final periodEnd = sub?.currentPeriodEnd ?? auth.periodEnd;
    final int? trialLeft =
        (status.toLowerCase() == 'trial' && periodEnd != null)
        ? (periodEnd.difference(DateTime.now()).inDays)
              .clamp(0, 1 << 30)
              .toInt()
        : auth.trialDaysLeft;

    final v = SubView.of(
      grace: auth.graceActive,
      status: status,
      plan: plan,
      trialDaysLeft: trialLeft,
      periodEnd: periodEnd,
    );

    final Widget pill = switch (v.kind) {
      SubKind.inactive => Pill.crit(v.pill),
      SubKind.trial => Pill.pend(v.pill),
      SubKind.active => Pill.live(v.pill),
      SubKind.unknown => Pill.mut(v.pill),
    };

    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'PAKET AKTIF',
                  style: BKText.small.copyWith(
                    color: BK.ink3,
                    letterSpacing: 1,
                  ),
                ),
              ),
              if (loading)
                const BKSkeleton(width: 70, height: 20, radius: 20)
              else
                pill,
            ],
          ),
          const SizedBox(height: 8),
          Text(v.headline, style: BKText.t20),
          if (v.countdown != null) ...[
            const SizedBox(height: 3),
            Text(
              v.countdown!,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
            ),
          ],
          const SizedBox(height: 5),
          Text(
            v.meaning,
            style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
          ),
        ],
      ),
    );
  }
}

class _SubscriptionHistory extends StatelessWidget {
  const _SubscriptionHistory({required this.orders, required this.loading});

  final List<SubscriptionOrder> orders;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Icon(Icons.history_rounded, size: 18, color: BK.ink2),
            const SizedBox(width: 8),
            Text(
              'Riwayat pembayaran',
              style: BKText.body.copyWith(fontWeight: FontWeight.w800),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          'Status pembayaran dan pengajuan langganan terbaru.',
          style: BKText.bodySmN.copyWith(color: BK.ink2),
        ),
        const SizedBox(height: 10),
        if (loading && orders.isEmpty)
          const BKCard(
            child: Column(
              children: [
                BKSkeleton(height: 54, radius: BK.r10),
                SizedBox(height: 10),
                BKSkeleton(height: 54, radius: BK.r10),
              ],
            ),
          )
        else if (orders.isEmpty)
          BKCard(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Column(
                  children: [
                    const Icon(Icons.receipt_long_outlined, color: BK.ink3),
                    const SizedBox(height: 8),
                    Text(
                      'Belum ada riwayat pembayaran',
                      style: BKText.bodySm.copyWith(color: BK.ink2),
                    ),
                  ],
                ),
              ),
            ),
          )
        else
          BKCard(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                for (var i = 0; i < orders.length; i++) ...[
                  _SubscriptionOrderRow(order: orders[i]),
                  if (i != orders.length - 1)
                    const Divider(height: 1, color: BK.line),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _SubscriptionOrderRow extends StatelessWidget {
  const _SubscriptionOrderRow({required this.order});

  final SubscriptionOrder order;

  @override
  Widget build(BuildContext context) {
    final plan = order.plan.isEmpty
        ? 'Langganan'
        : '${order.plan[0].toUpperCase()}${order.plan.substring(1)}';
    final interval = order.interval.toLowerCase() == 'annual'
        ? 'Tahunan'
        : 'Bulanan';
    final method = order.paymentMethod.toLowerCase() == 'manual_qris'
        ? 'QRIS Bookinaja'
        : 'Payment gateway';

    return Padding(
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Icon(
              order.paymentMethod.toLowerCase() == 'manual_qris'
                  ? Icons.qr_code_2_rounded
                  : Icons.account_balance_wallet_outlined,
              size: 19,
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
                if (order.reviewNote.trim().isNotEmpty) ...[
                  const SizedBox(height: 5),
                  Text(
                    order.reviewNote,
                    style: BKText.captionN.copyWith(color: BK.ink2),
                  ),
                ],
              ],
            ),
          ),
        ],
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
    case 'deny':
    case 'cancel':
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
