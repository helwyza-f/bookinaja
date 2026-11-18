import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../repositories/reports_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Rekap Bulanan — kartu 9:16 yang layak di-screenshot / dibagikan ke Story.
/// Paritas web /admin/reports/recap (desain & isi sama). Sumber:
/// GET /reports/monthly-recap?month=YYYY-MM.
class MonthlyRecapScreen extends StatefulWidget {
  const MonthlyRecapScreen({super.key});
  @override
  State<MonthlyRecapScreen> createState() => _MonthlyRecapScreenState();
}

const _months = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

String _rp(num v) {
  final s = v.round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  return 'Rp $b';
}

String _num(num v) => _rp(v).substring(3);

class _MonthlyRecapScreenState extends State<MonthlyRecapScreen> {
  late DateTime _month;
  Future<Map<String, dynamic>>? _future;
  bool _hideRevenue = true;
  bool _sharing = false;
  final _cardKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    // Awal bulan (tgl 1–3) → default bulan lalu yang sudah lengkap.
    _month = now.day <= 3 ? DateTime(now.year, now.month - 1) : DateTime(now.year, now.month);
    _load();
  }

  String get _key => '${_month.year}-${_month.month.toString().padLeft(2, '0')}';
  bool get _isCurrent {
    final n = DateTime.now();
    return _month.year == n.year && _month.month == n.month;
  }

  void _load() {
    _future = context.read<ReportsRepository>().monthlyRecap(_key);
  }

  void _shift(int d) {
    setState(() {
      _month = DateTime(_month.year, _month.month + d);
      _load();
    });
  }

  Future<void> _share() async {
    setState(() => _sharing = true);
    try {
      final boundary = _cardKey.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final img = await boundary.toImage(pixelRatio: 1080 / boundary.size.width);
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/rekap-$_key.png');
      await file.writeAsBytes(data!.buffer.asUint8List(), flush: true);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path, mimeType: 'image/png')]));
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membagikan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Rekap Bulanan', style: BKText.h2),
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
            children: [
              Row(children: [
                IconButton(onPressed: () => _shift(-1), icon: const Icon(Icons.chevron_left_rounded)),
                Expanded(
                  child: Text('${_months[_month.month - 1]} ${_month.year}',
                      textAlign: TextAlign.center, style: BKText.title),
                ),
                IconButton(
                  onPressed: _isCurrent ? null : () => _shift(1),
                  icon: const Icon(Icons.chevron_right_rounded),
                ),
              ]),
              const SizedBox(height: 8),
              Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: AspectRatio(
                    aspectRatio: 9 / 16,
                    child: snap.connectionState != ConnectionState.done
                        ? Container(
                            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
                            child: const Center(child: CircularProgressIndicator()),
                          )
                        : snap.hasError
                            ? Center(child: Text('Gagal memuat: ${snap.error}', style: BKText.bodyMdN))
                            : RepaintBoundary(
                                key: _cardKey,
                                child: RecapCard(
                                  data: snap.data ?? const {},
                                  monthLabel: '${_months[_month.month - 1]} ${_month.year}',
                                  hideRevenue: _hideRevenue,
                                  partial: _isCurrent,
                                ),
                              ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              SwitchListTile.adaptive(
                value: !_hideRevenue,
                onChanged: (v) => setState(() => _hideRevenue = !v),
                contentPadding: EdgeInsets.zero,
                title: Text('Tampilkan omzet', style: BKText.bodyMd),
                subtitle: Text('Matikan bila tak ingin angka omzet ikut dibagikan', style: BKText.hintN),
              ),
              const SizedBox(height: 8),
              FilledButton.icon(
                onPressed: snap.hasData && !_sharing ? _share : null,
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                ),
                icon: _sharing
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: BK.card))
                    : const Icon(Icons.ios_share_rounded),
                label: const Text('Bagikan ke Story / WA'),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Kartu rekap (dirender juga jadi PNG). Desain sama dgn canvas web.
class RecapCard extends StatelessWidget {
  final Map<String, dynamic> data;
  final String monthLabel;
  final bool hideRevenue;
  final bool partial;
  const RecapCard({super.key, required this.data, required this.monthLabel, required this.hideRevenue, this.partial = false});

  num _n(String k) => data[k] is num ? data[k] as num : (num.tryParse('${data[k] ?? ''}') ?? 0);
  String _s(String k) => '${data[k] ?? ''}'.trim();

  @override
  Widget build(BuildContext context) {
    final bookings = _n('bookings');
    final orders = _n('orders');
    final prevMain = bookings > 0 ? _n('prev_bookings') : _n('prev_orders');
    final main = bookings > 0 ? bookings : orders;
    final mainLabel = bookings > 0 ? 'booking' : 'pesanan';
    final growth = prevMain > 0 ? ((main - prevMain) / prevMain * 100).round() : null;
    final hour = _n('busiest_hour').toInt();

    final stats = <(String, String)>[
      ('pelanggan dilayani', _num(_n('customers'))),
      ('pelanggan baru', _num(_n('new_customers'))),
      if (bookings > 0 && _n('hours') > 0) ('jam terpakai', _num(_n('hours'))),
      if (bookings > 0 && orders > 0) ('pesanan kasir', _num(orders)),
      if (!hideRevenue) ('omzet', _rp(_n('revenue'))),
    ].take(4).toList();

    final highlights = <(IconData, String, String)>[
      if (_s('top_resource').isNotEmpty) (Icons.star_rounded, 'Paling diminati', _s('top_resource')),
      if (_s('top_item').isNotEmpty) (Icons.local_fire_department_rounded, 'Terlaris', _s('top_item')),
      if (_s('busiest_day').isNotEmpty)
        (Icons.schedule_rounded, 'Paling ramai', '${_s('busiest_day')}${hour >= 0 ? ', ${hour.toString().padLeft(2, '0')}.00' : ''}'),
      if (_s('top_customer').isNotEmpty && _n('top_customer_visits') > 1)
        (Icons.favorite_rounded, 'Pelanggan setia', '${_s('top_customer')} · ${_n('top_customer_visits')}×'),
    ].take(3).toList();

    const white = BK.card;
    final dim = BK.card.withValues(alpha: 0.7);
    return LayoutBuilder(builder: (context, cons) {
      final u = cons.maxWidth / 360; // skala relatif lebar 360
      return Container(
        padding: EdgeInsets.all(24 * u),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(BK.r20),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [BK.heroTop, BK.heroBottom],
          ),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('REKAP ${monthLabel.toUpperCase()}${partial ? ' · SEJAUH INI' : ''}',
              style: TextStyle(color: dim, fontSize: 11 * u, fontWeight: FontWeight.w800, letterSpacing: 1.4)),
          SizedBox(height: 6 * u),
          Text(_s('tenant_name'),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: white, fontSize: 24 * u, fontWeight: FontWeight.w900, height: 1.1)),
          const Spacer(flex: 2),
          Text(_num(main),
              style: TextStyle(color: white, fontSize: 84 * u, fontWeight: FontWeight.w900, height: 1, letterSpacing: -2)),
          Text('$mainLabel bulan ini',
              style: TextStyle(color: white, fontSize: 18 * u, fontWeight: FontWeight.w700)),
          if (growth != null && growth != 0) ...[
            SizedBox(height: 8 * u),
            Container(
              padding: EdgeInsets.symmetric(horizontal: 10 * u, vertical: 4 * u),
              decoration: BoxDecoration(
                color: (growth > 0 ? BK.live : BK.crit).withValues(alpha: 0.25),
                borderRadius: BorderRadius.circular(BK.r20),
              ),
              child: Text('${growth > 0 ? '▲' : '▼'} ${growth.abs()}% dari bulan lalu',
                  style: TextStyle(color: white, fontSize: 12 * u, fontWeight: FontWeight.w800)),
            ),
          ],
          const Spacer(),
          Wrap(spacing: 10 * u, runSpacing: 10 * u, children: [
            for (final s in stats)
              Container(
                width: (cons.maxWidth - 48 * u - 10 * u) / 2,
                padding: EdgeInsets.all(12 * u),
                decoration: BoxDecoration(
                  color: BK.card.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text(s.$2, style: TextStyle(color: white, fontSize: 22 * u, fontWeight: FontWeight.w900)),
                  ),
                  Text(s.$1, style: TextStyle(color: dim, fontSize: 11 * u, fontWeight: FontWeight.w600)),
                ]),
              ),
          ]),
          SizedBox(height: 16 * u),
          for (final h in highlights)
            Padding(
              padding: EdgeInsets.only(bottom: 8 * u),
              child: Row(children: [
                Icon(h.$1, color: BK.goldSoft, size: 16 * u),
                SizedBox(width: 8 * u),
                Text('${h.$2}  ', style: TextStyle(color: dim, fontSize: 12 * u, fontWeight: FontWeight.w600)),
                Expanded(
                  child: Text(h.$3,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: white, fontSize: 13 * u, fontWeight: FontWeight.w800)),
                ),
              ]),
            ),
          const Spacer(),
          Row(children: [
            Expanded(
              child: Text(
                _s('tenant_slug').isNotEmpty ? '${_s('tenant_slug')}.bookinaja.com' : 'Terima kasih!',
                style: TextStyle(color: dim, fontSize: 11 * u, fontWeight: FontWeight.w600),
              ),
            ),
            Text('dibuat dengan Bookinaja',
                style: TextStyle(color: dim, fontSize: 10 * u, fontWeight: FontWeight.w700)),
          ]),
        ]),
      );
    });
  }
}
