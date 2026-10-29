import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import 'kasir_order_detail.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';

/// Layar riwayat kasir standalone (dibuka dari mana pun yang butuh header
/// sendiri). Isi daftarnya = [KasirHistoryList], yang juga dipakai sebagai tab
/// "Riwayat" di hub Pesanan agar tak ada dua implementasi daftar riwayat.
class KasirHistoryScreen extends StatelessWidget {
  const KasirHistoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        titleSpacing: 16,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'Riwayat Kasir',
              style: BKText.h2.copyWith(fontWeight: FontWeight.w900),
            ),
            SizedBox(height: 2),
            Text(
              'Transaksi final yang sudah lewat',
              style: BKText.caption,
            ),
          ],
        ),
      ),
      body: const KasirHistoryList(),
    );
  }
}

/// Daftar riwayat transaksi kasir (tanpa Scaffold) — bisa disematkan sebagai tab
/// atau di dalam layar lain.
class KasirHistoryList extends StatefulWidget {
  /// Padding kiri/kanan isi daftar. Default 16 untuk pemakaian berdiri sendiri
  /// (KasirHistoryScreen). Saat di-embed dalam OperationsScreen yang sudah
  /// memberi padding 16, lewati 0 agar tak dobel (kartu jadi terlalu menjorok).
  final double horizontalPadding;
  const KasirHistoryList({super.key, this.horizontalPadding = 16});

  @override
  State<KasirHistoryList> createState() => _KasirHistoryListState();
}

/// Filter rentang waktu untuk daftar riwayat (transaksi sudah final & lunas,
/// jadi yang relevan adalah "kapan", bukan status bayar).
enum _TimeFilter { today, week, month, all }

class _KasirHistoryListState extends State<KasirHistoryList> {
  _TimeFilter _filter = _TimeFilter.week;

  @override
  void initState() {
    super.initState();
    // Lazy muat SEKALI ke cache PosController; buka berikutnya di-serve dari
    // cache (tak loading ulang tiap pindah tab). Reload nyata lewat
    // pull-to-refresh atau event realtime (controller invalidasi cache sendiri).
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<PosController>().ensureHistory();
    });
  }

  bool _isPaid(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    return (s == 'settled' || s == 'paid') && o.balanceDue <= 0;
  }

  // Batas bawah rentang (null = semua waktu). Hari ini = sejak tengah malam.
  DateTime? _from(_TimeFilter f) {
    final now = DateTime.now();
    switch (f) {
      case _TimeFilter.today:
        return DateTime(now.year, now.month, now.day);
      case _TimeFilter.week:
        return now.subtract(const Duration(days: 7));
      case _TimeFilter.month:
        return now.subtract(const Duration(days: 30));
      case _TimeFilter.all:
        return null;
    }
  }

  bool _within(PosOrder o, DateTime? from) {
    if (from == null) return true;
    final d = o.createdAt;
    return d != null && !d.isBefore(from);
  }

  List<PosOrder> _apply(List<PosOrder> all) =>
      all.where((o) => _within(o, _from(_filter))).toList();

  String _time(DateTime? d) {
    if (d == null) return '-';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  Pill _payBadge(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    if (s == 'settled' || s == 'paid') return Pill.live('Lunas');
    if (s.contains('await') || s.contains('verif')) return Pill.pend('Verifikasi');
    if (s == 'rejected') return Pill.crit('Ditolak');
    if (s == 'partial_paid') return Pill.acc('DP');
    return Pill.mut(o.paymentStatus.isEmpty ? 'Belum bayar' : o.paymentStatus);
  }

  // Ikon kanal (dine-in / takeaway / kasir) untuk konteks cepat.
  IconData _channelIcon(PosOrder o) {
    if (o.isDineIn) return Icons.restaurant_rounded;
    if (o.isTakeaway) return Icons.takeout_dining_rounded;
    return Icons.storefront_rounded;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<PosController>();
    return c.history.when(
      loading: () => const LoadingList(),
      error: (e) => StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat riwayat',
        hint: '$e',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: () => c.loadHistory(),
          child: const Text('Coba lagi'),
        ),
      ),
      data: (all) {
        if (all.isEmpty) {
          return const StateView(
            mascot: MascotPose.empty,
            icon: Icons.receipt_long_rounded,
            color: BK.ink3,
            title: 'Belum ada transaksi',
            hint: 'Transaksi kasir akan muncul di sini.',
          );
        }
        final orders = _apply(all);
        final total = orders.fold<int>(0, (s, o) => s + o.grandTotal);
        return Column(
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 14, widget.horizontalPadding, 0),
              child: Column(
                children: [
                  _filterChips(all),
                  const SizedBox(height: 10),
                  _summary(orders.length, total),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: orders.isEmpty
                  ? const StateView(
                      mascot: MascotPose.empty,
                      icon: Icons.filter_alt_off_rounded,
                      color: BK.ink3,
                      title: 'Tidak ada transaksi',
                      hint: 'Tak ada yang cocok dengan filter ini.',
                    )
                  : RefreshIndicator(
                      onRefresh: () => c.loadHistory(silent: true),
                      child: ListView.separated(
                        padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 0, widget.horizontalPadding, 28),
                        itemCount: orders.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 12),
                        itemBuilder: (_, i) => _row(context, orders[i]),
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }

  // Chip filter rentang waktu (Hari ini / 7 hari / 30 hari / Semua) + jumlah.
  Widget _filterChips(List<PosOrder> all) {
    int countIn(_TimeFilter f) {
      final from = _from(f);
      return all.where((o) => _within(o, from)).length;
    }

    final items = <({_TimeFilter f, String label, int count})>[
      (f: _TimeFilter.today, label: 'Hari ini', count: countIn(_TimeFilter.today)),
      (f: _TimeFilter.week, label: '7 hari', count: countIn(_TimeFilter.week)),
      (f: _TimeFilter.month, label: '30 hari', count: countIn(_TimeFilter.month)),
      (f: _TimeFilter.all, label: 'Semua', count: all.length),
    ];
    return SizedBox(
      height: 34,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: EdgeInsets.zero,
        itemCount: items.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (_, i) {
          final it = items[i];
          final active = _filter == it.f;
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => setState(() => _filter = it.f),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: active ? BK.accentSoft : BK.card,
                borderRadius: BorderRadius.circular(BK.rPill),
                border: Border.all(color: active ? BK.accent : BK.line),
              ),
              child: Text('${it.label} · ${it.count}',
                  style: BKText.caption.copyWith(
                      fontWeight: FontWeight.w700, color: active ? BK.accent : BK.ink2)),
            ),
          );
        },
      ),
    );
  }

  // Ringkasan: jumlah transaksi (terfilter) + total nominal — memberi bobot agar
  // daftar tak terasa kosong/polos walau isinya sedikit.
  Widget _summary(int count, int total) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14)),
      child: Row(
        children: [
          const Icon(Icons.receipt_long_rounded, size: 18, color: BK.ink3),
          const SizedBox(width: 8),
          Text('$count transaksi', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
          const Spacer(),
          Text('Total', style: BKText.micro.copyWith(fontWeight: FontWeight.w600)),
          const SizedBox(width: 6),
          Text('Rp${rupiah(total)}', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900)),
        ],
      ),
    );
  }

  Widget _row(BuildContext context, PosOrder o) {
    final badge = _payBadge(o);
    final iconColor = _isPaid(o) ? BK.live : BK.ink3;
    // Kanal selalu tampil → baris tak pernah "polos" walau walk-in tanpa nama.
    final channel = o.isDineIn
        ? (o.tableLabel.trim().isNotEmpty ? 'Meja ${o.tableLabel.trim()}' : 'Pesan di Meja')
        : o.isTakeaway
            ? 'Bawa pulang'
            : 'Kasir';
    final meta = <String>[
      channel,
      if (o.customerName.trim().isNotEmpty) o.customerName.trim(),
      if (_time(o.createdAt) != '-') _time(o.createdAt),
    ].join(' · ');
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () {
        Navigator.of(context).push(
          adaptiveRoute(KasirOrderDetailScreen(orderId: o.id)),
        );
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
                color: iconColor.withValues(alpha: .12),
                borderRadius: BorderRadius.circular(BK.r14),
              ),
              child: Icon(_channelIcon(o), color: iconColor, size: 22),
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
                          o.orderNumber,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t145,
                        ),
                      ),
                      const SizedBox(width: 8),
                      badge,
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Text(
                        'Rp${rupiah(o.grandTotal)}',
                        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900),
                      ),
                      if (o.balanceDue > 0) ...[
                        const SizedBox(width: 8),
                        Text(
                          'Sisa Rp${rupiah(o.balanceDue)}',
                          style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.crit),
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
}
