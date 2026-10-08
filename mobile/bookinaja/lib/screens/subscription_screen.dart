import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../models/subscription_view.dart';
import '../repositories/billing_repository.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../widgets/plan_cards.dart';
import '../widgets/subscription_actions.dart';
import 'subscription_history_screen.dart';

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
  List<PlanDef> _plans =
      kSellablePlans; // harga server (override-aware) bila ada
  bool _loading = true;
  String? _busyPlan;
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
                  const SizedBox(height: 12),
                  _SubscriptionHistoryLink(
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const SubscriptionHistoryScreen(),
                      ),
                    ),
                  ),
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

    // Warna & ikon senada tone (trial = oranye, mengikuti badge "Trial").
    final (Color accentC, Color softC, IconData icon) = switch (v.kind) {
      SubKind.trial => (BK.pend, BK.pendSoft, Icons.rocket_launch_rounded),
      SubKind.active => (BK.live, BK.liveSoft, Icons.verified_rounded),
      SubKind.inactive => (BK.crit, BK.critSoft, Icons.lock_clock_rounded),
      SubKind.unknown => (BK.ink2, BK.card2, Icons.card_membership_rounded),
    };

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        // Tint lembut di kiri-atas memudar ke putih — modern & tak ramai.
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [softC, BK.card],
          stops: const [0, 0.75],
        ),
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
        boxShadow: BK.elev1,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Ikon badge di kartu putih mengambang.
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.r14),
                  boxShadow: BK.elev1,
                ),
                alignment: Alignment.center,
                child: Icon(icon, color: accentC, size: 24),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'PAKET AKTIF',
                      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
                    ),
                    const SizedBox(height: 3),
                    Text(v.headline, style: BKText.t20),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (loading)
                const BKSkeleton(width: 70, height: 20, radius: 20)
              else
                pill,
            ],
          ),
          if (v.countdown != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: BK.card,
                borderRadius: BorderRadius.circular(BK.r10),
                border: Border.all(color: BK.line),
              ),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(Icons.schedule_rounded, size: 13, color: accentC),
                const SizedBox(width: 5),
                Text(
                  v.countdown!,
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: accentC),
                ),
              ]),
            ),
          ],
          const SizedBox(height: 10),
          Text(
            v.meaning,
            style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
          ),
        ],
      ),
    );
  }
}

class _SubscriptionHistoryLink extends StatelessWidget {
  const _SubscriptionHistoryLink({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return BKCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.radius),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(BK.r10),
                ),
                child: const Icon(
                  Icons.history_rounded,
                  color: BK.ink2,
                  size: 20,
                ),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Riwayat pembayaran',
                      style: BKText.bodySm.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Lihat status pembayaran dan verifikasi',
                      style: BKText.captionN.copyWith(color: BK.ink3),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
