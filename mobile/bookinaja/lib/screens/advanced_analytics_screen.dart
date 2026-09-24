import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../repositories/reports_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../widgets/feature_gate_wall.dart';

/// Analitik lanjutan (fitur Pro): jam sibuk, hari sibuk, retensi pelanggan.
/// Data dari GET /bookings/analytics-advanced (di-gate advanced_analytics).
/// 403 → FeatureGateWall (upgrade). Bukan Pro tak akan lihat isi.
class AdvancedAnalyticsScreen extends StatefulWidget {
  const AdvancedAnalyticsScreen({super.key});
  @override
  State<AdvancedAnalyticsScreen> createState() => _AdvancedAnalyticsState();
}

class _AdvancedAnalyticsState extends State<AdvancedAnalyticsScreen> {
  int _days = 30;
  bool _loading = true;
  bool _paywall = false;
  String? _error;
  Map<String, dynamic> _data = const {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _paywall = false;
    });
    try {
      final d =
          await context.read<ReportsRepository>().advancedAnalytics(days: _days);
      if (!mounted) return;
      setState(() {
        _data = d;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (e.statusCode == 403) {
          _paywall = true;
        } else {
          _error = e.message;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        title: const Text('Analitik lanjutan', style: BKText.title),
      ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: BKInlineListSkeleton(rows: 6),
              )
            : _paywall
                ? const FeatureGateWall(
                    title: 'Analitik lanjutan',
                    description:
                        'Lihat jam & hari tersibuk plus retensi pelanggan (baru vs kembali) untuk keputusan yang lebih tajam. Aktif mulai paket Pro.',
                    planLabel: 'Pro',
                  )
                : _error != null
                    ? _err()
                    : RefreshIndicator(
                        color: BK.accent,
                        onRefresh: _load,
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                          children: _body(),
                        ),
                      ),
      ),
    );
  }

  Widget _err() => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.cloud_off_rounded, size: 40, color: BK.ink3),
            const SizedBox(height: 12),
            Text('Gagal memuat', style: BKText.title),
            const SizedBox(height: 6),
            Text('$_error', textAlign: TextAlign.center, style: BKText.hintN),
            const SizedBox(height: 16),
            BKButton('Coba lagi', onPressed: _load),
          ]),
        ),
      );

  List<Widget> _body() {
    final ret = (_data['retention'] as Map?) ?? const {};
    final hours = _buckets(_data['peak_hours']);
    final days = _buckets(_data['peak_days']);
    return [
      _periodChips(),
      const SizedBox(height: 16),
      _retentionCard(ret),
      const SizedBox(height: 16),
      _sectionTitle('Jam tersibuk'),
      const SizedBox(height: 8),
      _barCard(hours, unitHour: true),
      const SizedBox(height: 16),
      _sectionTitle('Hari tersibuk'),
      const SizedBox(height: 8),
      _barCard(days),
    ];
  }

  List<Map<String, dynamic>> _buckets(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => e.cast<String, dynamic>())
        .toList();
  }

  Widget _periodChips() {
    Widget chip(int d, String label) {
      final on = _days == d;
      return GestureDetector(
        onTap: on
            ? null
            : () {
                setState(() => _days = d);
                _load();
              },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: BoxDecoration(
            color: on ? BK.accent : BK.card,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: on ? BK.accent : BK.line),
          ),
          child: Text(label,
              style: BKText.bodySm.copyWith(
                color: on ? Colors.white : BK.ink2,
                fontWeight: FontWeight.w700,
              )),
        ),
      );
    }

    return Row(children: [
      chip(7, '7 hari'),
      const SizedBox(width: 8),
      chip(30, '30 hari'),
      const SizedBox(width: 8),
      chip(90, '90 hari'),
    ]);
  }

  Widget _sectionTitle(String t) => Text(t,
      style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800));

  Widget _retentionCard(Map ret) {
    final total = (ret['total_customers'] as num?)?.toInt() ?? 0;
    final back = (ret['returning_customers'] as num?)?.toInt() ?? 0;
    final baru = (ret['new_customers'] as num?)?.toInt() ?? 0;
    final rate = ((ret['repeat_rate'] as num?)?.toDouble() ?? 0) * 100;
    Widget stat(String label, String value, Color color) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(value,
                style: BKText.h2.copyWith(color: color, fontWeight: FontWeight.w900)),
            const SizedBox(height: 2),
            Text(label, style: BKText.hintN),
          ]),
        );
    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          _sectionTitle('Retensi pelanggan'),
          const Spacer(),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
                color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
            child: Text('${rate.round()}% kembali',
                style: BKText.hintN.copyWith(
                    color: BK.accent, fontWeight: FontWeight.w800)),
          ),
        ]),
        const SizedBox(height: 14),
        Row(children: [
          stat('Total pelanggan', '$total', BK.ink),
          stat('Kembali', '$back', BK.accent),
          stat('Baru', '$baru', BK.live),
        ]),
      ]),
    );
  }

  Widget _barCard(List<Map<String, dynamic>> rows, {bool unitHour = false}) {
    if (rows.isEmpty) {
      return BKCard(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text('Belum ada data pada periode ini.', style: BKText.hintN),
        ),
      );
    }
    var maxCount = 1;
    for (final r in rows) {
      final c = (r['bookings_count'] as num?)?.toInt() ?? 0;
      if (c > maxCount) maxCount = c;
    }
    return BKCard(
      child: Column(
        children: [
          for (final r in rows)
            _bar(
              label: '${r['label'] ?? r['key'] ?? ''}',
              count: (r['bookings_count'] as num?)?.toInt() ?? 0,
              revenue: (r['revenue'] as num?)?.toDouble() ?? 0,
              max: maxCount,
              highlight: ((r['bookings_count'] as num?)?.toInt() ?? 0) == maxCount,
            ),
        ],
      ),
    );
  }

  Widget _bar({
    required String label,
    required int count,
    required double revenue,
    required int max,
    required bool highlight,
  }) {
    final frac = max <= 0 ? 0.0 : (count / max).clamp(0.0, 1.0);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        SizedBox(
          width: 44,
          child: Text(label,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
        ),
        Expanded(
          child: Stack(children: [
            Container(
              height: 22,
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
            ),
            FractionallySizedBox(
              widthFactor: frac == 0 ? 0.02 : frac,
              child: Container(
                height: 22,
                decoration: BoxDecoration(
                  color: highlight ? BK.accent : BK.accent.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
              ),
            ),
          ]),
        ),
        const SizedBox(width: 10),
        SizedBox(
          width: 34,
          child: Text('$count',
              textAlign: TextAlign.right,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
        ),
      ]),
    );
  }
}
