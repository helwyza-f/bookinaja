import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api_client.dart';
import '../repositories/reports_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../widgets/feature_gate_wall.dart';

/// Analitik lanjutan (fitur Pro) Fase 1: insight otomatis, heatmap hari×jam
/// (omzet), utilisasi unit, kontribusi menu, retensi, pelanggan berisiko hilang.
/// Booking + order kasir. Paritas halaman web /admin/analytics.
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
                        'Kapan paling ramai, unit & menu mana yang laku, dan pelanggan rutin yang mulai hilang - lengkap dengan saran. Aktif mulai paket Pro.',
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
    final insights = (_data['insights'] as List?)?.map((e) => '$e').toList() ?? const <String>[];
    final heat = _buckets(_data['heatmap']);
    final util = _buckets(_data['utilization']);
    final menu = _buckets(_data['menu_mix']);
    final risk = _buckets(_data['at_risk']);
    return [
      _periodChips(),
      const SizedBox(height: 16),
      if (insights.isNotEmpty) ...[_insightCard(insights), const SizedBox(height: 16)],
      _sectionTitle('Kapan paling ramai'),
      const SizedBox(height: 4),
      Text('Omzet per hari & jam - makin gelap makin ramai.', style: BKText.hintN),
      const SizedBox(height: 8),
      _heatmapCard(heat),
      if (util.isNotEmpty) ...[
        const SizedBox(height: 16),
        _sectionTitle('Keterisian unit'),
        const SizedBox(height: 4),
        Text('Jam terbooking dibanding jam buka.', style: BKText.hintN),
        const SizedBox(height: 8),
        _utilCard(util),
      ],
      if (menu.isNotEmpty) ...[
        const SizedBox(height: 16),
        _sectionTitle('Kontribusi menu'),
        const SizedBox(height: 4),
        Text('Porsi omzet tiap item & perubahan dari periode sebelumnya.', style: BKText.hintN),
        const SizedBox(height: 8),
        _menuCard(menu),
      ],
      const SizedBox(height: 16),
      _retentionCard(ret),
      const SizedBox(height: 16),
      _sectionTitle('Pelanggan berisiko hilang'),
      const SizedBox(height: 4),
      Text('Pernah datang 2+ kali, tapi sudah 30+ hari tidak kembali.', style: BKText.hintN),
      const SizedBox(height: 8),
      _riskCard(risk),
    ];
  }

  Widget _empty(String t) => BKCard(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(t, style: BKText.hintN),
        ),
      );

  Widget _insightCard(List<String> items) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.radius)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Icon(Icons.lightbulb_outline_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 6),
            Text('Insight', style: BKText.bodyStrong.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
          ]),
          const SizedBox(height: 8),
          for (final t in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Padding(padding: EdgeInsets.only(top: 7), child: Icon(Icons.circle, size: 5, color: BK.ink2)),
                const SizedBox(width: 8),
                Expanded(child: Text(t, style: BKText.bodySm.copyWith(color: BK.ink, height: 1.4))),
              ]),
            ),
        ]),
      );

  // Heatmap 7 baris (Sen..Min) × jam aktif. Intensitas = omzet sel / omzet maks.
  Widget _heatmapCard(List<Map<String, dynamic>> cells) {
    if (cells.isEmpty) return _empty('Belum ada transaksi pada periode ini.');
    final map = <String, Map<String, dynamic>>{};
    var minH = 23, maxH = 0;
    double maxRev = 0;
    for (final c in cells) {
      final d = (c['dow'] as num).toInt(), h = (c['hour'] as num).toInt();
      map['$d-$h'] = c;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      final r = (c['revenue'] as num?)?.toDouble() ?? 0;
      if (r > maxRev) maxRev = r;
    }
    const order = [1, 2, 3, 4, 5, 6, 0];
    const names = {0: 'Min', 1: 'Sen', 2: 'Sel', 3: 'Rab', 4: 'Kam', 5: 'Jum', 6: 'Sab'};
    final hours = [for (var h = minH; h <= maxH; h++) h];
    Widget cell(int d, int h) {
      final c = map['$d-$h'];
      final r = (c?['revenue'] as num?)?.toDouble() ?? 0;
      final f = maxRev <= 0 ? 0.0 : (r / maxRev);
      return Container(
        width: 26,
        height: 22,
        margin: const EdgeInsets.all(1.5),
        decoration: BoxDecoration(
          color: c == null ? BK.card2 : BK.accent.withValues(alpha: 0.15 + 0.85 * f),
          borderRadius: BorderRadius.circular(4),
        ),
      );
    }

    return BKCard(
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final d in order)
            Row(children: [
              SizedBox(width: 32, child: Text(names[d]!, style: BKText.hintN.copyWith(fontWeight: FontWeight.w700))),
              for (final h in hours) cell(d, h),
            ]),
          const SizedBox(height: 4),
          Row(children: [
            const SizedBox(width: 32),
            for (final h in hours)
              SizedBox(
                width: 29,
                child: Text(h.toString().padLeft(2, '0'), textAlign: TextAlign.center, style: BKText.hintN.copyWith(fontSize: 10)),
              ),
          ]),
        ]),
      ),
    );
  }

  Widget _utilCard(List<Map<String, dynamic>> rows) => BKCard(
        child: Column(children: [
          for (final r in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('${r['name']}', overflow: TextOverflow.ellipsis, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700))),
                  Text('${(((r['rate'] as num?)?.toDouble() ?? 0) * 100).round()}%',
                      style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                ]),
                const SizedBox(height: 4),
                ClipRRect(
                  borderRadius: BorderRadius.circular(BK.rSm),
                  child: LinearProgressIndicator(
                    value: ((r['rate'] as num?)?.toDouble() ?? 0).clamp(0.0, 1.0),
                    minHeight: 8,
                    backgroundColor: BK.card2,
                    color: ((r['rate'] as num?)?.toDouble() ?? 0) < 0.3 ? BK.pend : BK.accent,
                  ),
                ),
                const SizedBox(height: 2),
                Text('${(r['booked_hours'] as num?)?.toStringAsFixed(0) ?? 0} dari ${(r['open_hours'] as num?)?.toStringAsFixed(0) ?? 0} jam buka · ${r['bookings']} booking',
                    style: BKText.hintN),
              ]),
            ),
        ]),
      );

  Widget _menuCard(List<Map<String, dynamic>> rows) => BKCard(
        child: Column(children: [
          for (final r in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${r['name']}', overflow: TextOverflow.ellipsis, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
                    Text('${r['qty']} terjual · ${(((r['share'] as num?)?.toDouble() ?? 0) * 100).round()}% omzet', style: BKText.hintN),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text('Rp${rupiah(((r['revenue'] as num?) ?? 0).round())}', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                  if (r['change_pct'] != null)
                    Builder(builder: (_) {
                      final c = (r['change_pct'] as num).toDouble();
                      return Text('${c >= 0 ? '▲' : '▼'}${(c.abs() * 100).round()}%',
                          style: BKText.hintN.copyWith(color: c >= 0 ? BK.live : BK.crit, fontWeight: FontWeight.w700));
                    })
                  else
                    Text('baru', style: BKText.hintN),
                ]),
              ]),
            ),
        ]),
      );

  Widget _riskCard(List<Map<String, dynamic>> rows) {
    if (rows.isEmpty) return _empty('Belum ada - pelanggan rutinmu masih aktif.');
    return BKCard(
      child: Column(children: [
        for (final r in rows)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${r['name']}', overflow: TextOverflow.ellipsis, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
                  Text('${r['days_since']} hari lalu · ${r['visits']}× kunjungan · Rp${rupiah(((r['total_spent'] as num?) ?? 0).round())}',
                      style: BKText.hintN),
                ]),
              ),
              if ('${r['phone'] ?? ''}'.trim().isNotEmpty)
                IconButton(
                  tooltip: 'Sapa lewat WhatsApp',
                  icon: const Icon(Icons.chat_outlined, color: BK.live),
                  onPressed: () {
                    var d = '${r['phone']}'.replaceAll(RegExp(r'\D'), '');
                    if (d.startsWith('0')) d = '62${d.substring(1)}';
                    launchUrl(Uri.parse('https://wa.me/$d'), mode: LaunchMode.externalApplication);
                  },
                ),
            ]),
          ),
      ]),
    );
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
        const SizedBox(height: 6),
        for (final r in [
          ('Total pelanggan', '$total', BK.ink),
          ('Kembali lagi', '$back', BK.accent),
          ('Pelanggan baru', '$baru', BK.live),
        ]) ...[
          const Divider(height: 1, color: BK.line),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Row(children: [
              Expanded(child: Text(r.$1, style: BKText.bodyMdN.copyWith(color: BK.ink))),
              Text(r.$2, style: BKText.bodyMd.copyWith(color: r.$3)),
            ]),
          ),
        ],
      ]),
    );
  }
}
