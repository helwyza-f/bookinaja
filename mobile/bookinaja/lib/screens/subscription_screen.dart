import '../widgets/web_managed_note.dart';
import '../app_policy.dart';
import 'dart:async';

import 'package:flutter/material.dart';
import '../ui/responsive.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../models/subscription_view.dart';
import '../repositories/billing_repository.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../widgets/langganan_hero.dart';
import '../widgets/plan_cards.dart';
import '../widgets/subscription_actions.dart';
import 'subscription_history_screen.dart';
import '../utils/biz_time.dart';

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

  /// Lifetime = aktif tanpa tanggal berakhir → tak ada paket utk dipilih.
  bool _isLifetime(AuthController auth) {
    final status = _sub?.status.isNotEmpty == true ? _sub!.status : auth.subscriptionStatus;
    if (status.toLowerCase() != 'active') return false;
    final end = _sub?.currentPeriodEnd ?? auth.periodEnd;
    final deal = _sub?.lifetimeDeal ?? auth.lifetimeDeal;
    // Lifetime cicil (lifetime_deal + batas pelunasan) juga tak pilih paket.
    return end == null || (deal && end.isAfter(DateTime.now()));
  }

  /// Pro aktif & belum lewat → Starter dikunci (backend juga menolak).
  bool _proActive(AuthController auth) {
    final status = (_sub?.status.isNotEmpty == true ? _sub!.status : auth.subscriptionStatus).toLowerCase();
    final plan = (_sub?.plan.isNotEmpty == true ? _sub!.plan : auth.plan).toLowerCase();
    final end = _sub?.currentPeriodEnd ?? auth.periodEnd;
    return status == 'active' && plan == 'pro' && end != null && end.isAfter(DateTime.now());
  }

  String _periodEndLabel(AuthController auth) {
    final end = (_sub?.currentPeriodEnd ?? auth.periodEnd)?.biz;
    if (end == null) return '';
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${end.day} ${m[end.month - 1]} ${end.year}';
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
            constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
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
                if (_isLifetime(auth))
                  const SizedBox.shrink()
                else if (!auth.isOwner)
                  const _StaffNote()
                else if (!AppPolicy.inAppSubscriptionPurchase) ...[
                  const WebManagedNote(),
                  const SizedBox(height: 12),
                  _SubscriptionHistoryLink(
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const SubscriptionHistoryScreen()),
                    ),
                  ),
                ] else ...[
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
                    proActive: _proActive(auth),
                    proActiveUntil: _periodEndLabel(auth),
                  ),
                  LifetimeConsultRow(onTap: () => openLifetimeConsult(context)),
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

/// Kartu status paket aktif - pill status + hitung mundur, dipakai di layar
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
      gracePhase: auth.gracePhase,
      daysToLock: (auth.graceLockDay - auth.graceDays).clamp(0, 9999),
      appMode: auth.appMode,
      lifetimeDeal: sub?.lifetimeDeal ?? auth.lifetimeDeal,
    );

    // Satu sumber desain dgn hero di MoreHub (konsisten). Di sini sbg header:
    // tanpa tombol CTA (daftar paket ada tepat di bawah) & tak navigasi.
    return LanggananHero(view: v, showCta: false, interactive: false);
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
