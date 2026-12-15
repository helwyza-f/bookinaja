import 'package:flutter/material.dart';

import '../models/subscription.dart';
import '../theme.dart';

/// Toggle interval bulanan / tahunan (badge hemat pada tahunan).
class IntervalToggle extends StatelessWidget {
  final BillingInterval value;
  final ValueChanged<BillingInterval> onChanged;
  final List<PlanDef>? plans;
  const IntervalToggle({
    super.key,
    required this.value,
    required this.onChanged,
    this.plans,
  });

  @override
  Widget build(BuildContext context) {
    final saving = annualSavingsPercent(plans ?? kSellablePlans);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: BK.line,
        borderRadius: BorderRadius.circular(BK.r10),
      ),
      child: Row(
        children: [
          _seg('Bulanan', BillingInterval.monthly),
          _seg(
            saving > 0 ? 'Tahunan · hemat $saving%' : 'Tahunan',
            BillingInterval.annual,
          ),
        ],
      ),
    );
  }

  Widget _seg(String label, BillingInterval interval) {
    final active = value == interval;
    return Expanded(
      child: GestureDetector(
        onTap: () => onChanged(interval),
        behavior: HitTestBehavior.opaque,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: active ? BK.card : Colors.transparent,
            borderRadius: BorderRadius.circular(BK.r8),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: active ? FontWeight.w700 : FontWeight.w500,
              color: active ? BK.ink : BK.ink3,
            ),
          ),
        ),
      ),
    );
  }
}

/// Daftar kartu paket Starter & Pro (Pro disorot). CTA per paket memanggil
/// [onSelect] dengan key paket. [busyPlan] menandai paket yang sedang diproses.
/// [primaryStyle] = tombol solid untuk paket yang dipilih (dipakai di paywall).
class PlanCards extends StatelessWidget {
  final BillingInterval interval;
  final ValueChanged<String> onSelect;
  final String? busyPlan;
  final String selectCtaPrefix; // "Pilih" | "Upgrade"
  final List<PlanDef>? plans; // null → katalog default (kSellablePlans)
  /// Pro masih aktif: kartu Starter dikunci (downgrade baru setelah Pro
  /// berakhir) dan tombol Pro jadi "Perpanjang Pro". [proActiveUntil] = label tgl.
  final bool proActive;
  final String proActiveUntil;
  const PlanCards({
    super.key,
    required this.interval,
    required this.onSelect,
    this.busyPlan,
    this.selectCtaPrefix = 'Pilih',
    this.plans,
    this.proActive = false,
    this.proActiveUntil = '',
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        for (final p in (plans ?? kSellablePlans)) ...[
          _card(p),
          const SizedBox(height: 10),
        ],
      ],
    );
  }

  Widget _card(PlanDef p) {
    final rec = p.recommended;
    final busy = busyPlan == p.key;
    final locked = proActive && p.key == 'starter';
    final cta = proActive && p.key == 'pro'
        ? 'Perpanjang Pro'
        : '$selectCtaPrefix ${p.name}';
    return Stack(
      clipBehavior: Clip.none,
      children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: EdgeInsets.fromLTRB(16, rec ? 20 : 16, 16, 16),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(
              color: rec ? BK.accent : BK.line,
              width: rec ? 1.6 : 1,
            ),
            boxShadow: rec
                ? const [
                    BoxShadow(
                      color: BK.shadowAccent,
                      blurRadius: 22,
                      offset: Offset(0, 10),
                    ),
                  ]
                : BK.elev1,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header: nama + harga (angka besar, /bln samar).
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          p.name,
                          style: BKText.titleSm.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (p.tagline.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            p.tagline,
                            style: BKText.hintN.copyWith(color: BK.ink2),
                          ),
                        ],
                        if (interval.isAnnual) ...[
                          const SizedBox(height: 2),
                          Text(
                            'Ditagih Rp${rupiah(p.annual)}/tahun',
                            style: BKText.hintN.copyWith(color: BK.ink3),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        'Rp${rupiah(p.monthlyDisplay(interval))}',
                        style: BKText.t20.copyWith(
                          fontWeight: FontWeight.w800,
                          color: rec ? BK.accent : BK.ink,
                        ),
                      ),
                      const SizedBox(width: 2),
                      Text(
                        '/bln',
                        style: BKText.smallN.copyWith(color: BK.ink3),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Container(height: 1, color: BK.line),
              const SizedBox(height: 12),
              // Fitur: satu baris per item, check dalam lingkaran lembut.
              for (final h in p.highlights) ...[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 18,
                      height: 18,
                      decoration: const BoxDecoration(
                        color: BK.liveSoft,
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: const Icon(
                        Icons.check_rounded,
                        size: 12,
                        color: BK.live,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        h,
                        style: BKText.bodySm.copyWith(
                          color: BK.ink2,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
              ],
              const SizedBox(height: 4),
              SizedBox(
                width: double.infinity,
                child: locked
                    ? Column(
                        children: [
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size.fromHeight(46),
                              side: const BorderSide(color: BK.line),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(BK.rSm),
                              ),
                            ),
                            onPressed: null,
                            child: Text(
                              'Pro masih aktif',
                              style: BKText.bodyStrong.copyWith(color: BK.ink3),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            proActiveUntil.isEmpty
                                ? 'Bisa beralih ke Starter setelah masa Pro berakhir.'
                                : 'Bisa beralih ke Starter setelah masa Pro berakhir ($proActiveUntil).',
                            textAlign: TextAlign.center,
                            style: BKText.small.copyWith(color: BK.ink3),
                          ),
                        ],
                      )
                    : rec
                    ? FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accent,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.rSm),
                          ),
                        ),
                        onPressed: busy ? null : () => onSelect(p.key),
                        child: busy
                            ? const _BtnSpinner(color: Colors.white)
                            : Text(
                                cta,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                      )
                    : OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: BK.ink,
                          backgroundColor: BK.card2,
                          side: const BorderSide(color: BK.line),
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.rSm),
                          ),
                        ),
                        onPressed: busy ? null : () => onSelect(p.key),
                        child: busy
                            ? const _BtnSpinner(color: BK.ink)
                            : Text(
                                cta,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                      ),
              ),
            ],
          ),
        ),
        if (rec)
          Positioned(
            top: -11,
            left: 16,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: BK.accent,
                borderRadius: BorderRadius.circular(BK.r16),
                boxShadow: const [
                  BoxShadow(
                    color: BK.shadowAccent,
                    blurRadius: 10,
                    offset: Offset(0, 3),
                  ),
                ],
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.star_rounded, size: 12, color: Colors.white),
                  SizedBox(width: 4),
                  Text(
                    'Rekomendasi',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                      letterSpacing: 0.2,
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// Baris "Lifetime Deal - konsultasi" (setara Pro, sekali bayar; dijual manual).
class LifetimeConsultRow extends StatelessWidget {
  final VoidCallback onTap;
  const LifetimeConsultRow({super.key, required this.onTap});
  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r14),
      onTap: onTap,
      child: BKCard(
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Lifetime Deal',
                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
                  ),
                  Text('Semua fitur Pro, sekali bayar', style: BKText.smallN),
                ],
              ),
            ),
            Text(
              'Konsultasi',
              style: BKText.caption.copyWith(
                fontWeight: FontWeight.w700,
                color: BK.accent,
              ),
            ),
            const SizedBox(width: 4),
            const Icon(Icons.open_in_new, size: 15, color: BK.accent),
          ],
        ),
      ),
    );
  }
}

class _BtnSpinner extends StatelessWidget {
  final Color color;
  const _BtnSpinner({required this.color});
  @override
  Widget build(BuildContext context) => SizedBox(
    height: 18,
    width: 18,
    child: CircularProgressIndicator(
      strokeWidth: 2,
      valueColor: AlwaysStoppedAnimation(color),
    ),
  );
}
