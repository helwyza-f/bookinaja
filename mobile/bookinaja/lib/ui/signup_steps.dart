import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../data/pending_referral.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';

/// Stepper daftar bisnis - paritas wizard web /signup: Akun → (WhatsApp) → Bisnis.
/// Langkah WhatsApp hanya tampil bila memang dilalui (mis. daftar via Google
/// tanpa nomor WA).
class SignupSteps extends StatelessWidget {
  /// 'account' | 'whatsapp' | 'business'
  final String current;
  final bool withWhatsapp;
  const SignupSteps({super.key, required this.current, this.withWhatsapp = false});

  @override
  Widget build(BuildContext context) {
    final steps = [
      ('account', 'Akun'),
      if (withWhatsapp || current == 'whatsapp') ('whatsapp', 'WhatsApp'),
      ('business', 'Bisnis'),
    ];
    final active = steps.indexWhere((s) => s.$1 == current);
    return Row(children: [
      for (var i = 0; i < steps.length; i++) ...[
        _dot(i, active),
        const SizedBox(width: 6),
        Text(steps[i].$2,
            style: BKText.small.copyWith(
              fontWeight: FontWeight.w700,
              color: i == active ? BK.ink : BK.ink3,
            )),
        if (i < steps.length - 1) ...[
          const SizedBox(width: 8),
          const Expanded(child: Divider(color: BK.line, height: 1)),
          const SizedBox(width: 8),
        ],
      ],
    ]);
  }

  Widget _dot(int i, int active) {
    final done = i < active;
    final on = i == active;
    return Container(
      width: 22,
      height: 22,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: done ? BK.live : (on ? BK.accent : BK.line),
      ),
      child: done
          ? const Icon(Icons.check_rounded, size: 14, color: Colors.white)
          : Text('${i + 1}',
              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: on ? Colors.white : BK.ink3)),
    );
  }
}

/// Banner "Diundang oleh X" - dari kode undangan deep link (PendingReferral).
class ReferralInviteBanner extends StatefulWidget {
  const ReferralInviteBanner({super.key});
  @override
  State<ReferralInviteBanner> createState() => _ReferralInviteBannerState();
}

class _ReferralInviteBannerState extends State<ReferralInviteBanner> {
  String? _text;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final code = await PendingReferral.read();
    if (code == null || !mounted) return;
    try {
      final r = await context.read<BillingRepository>().lookupReferral(code);
      if (!mounted || r == null) return;
      final months = r.months;
      final value = r.valueMax > 0 ? ' (senilai hingga ${_rp(r.valueMax * months)})' : '';
      setState(() => _text = 'Kamu diundang oleh ${r.name}. Dapat $months bulan gratis$value saat mulai berlangganan.');
    } catch (_) {}
  }

  static String _rp(int n) {
    final s = n.toString();
    final b = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
      b.write(s[i]);
    }
    return 'Rp$b';
  }

  @override
  Widget build(BuildContext context) {
    if (_text == null) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: BK.liveSoft, borderRadius: BorderRadius.circular(BK.r14)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
        const SizedBox(width: 10),
        Expanded(child: Text(_text!, style: BKText.bodySmN.copyWith(color: BK.ink, height: 1.4))),
      ]),
    );
  }
}
