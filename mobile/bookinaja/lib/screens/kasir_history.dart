import 'dart:async';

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

class _KasirHistoryListState extends State<KasirHistoryList> {
  final _searchCtl = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtl.dispose();
    super.dispose();
  }

  void _onSearch(String v) {
    setState(() {});
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (mounted) context.read<PosController>().setHistorySearch(v);
    });
  }

  // Cari Riwayat di server (paritas kotak cari web): no. order, pelanggan, WA, meja.
  Widget _searchBar() {
    OutlineInputBorder b(Color c) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.r16),
          borderSide: BorderSide(color: c),
        );
    return TextField(
      controller: _searchCtl,
      onChanged: _onSearch,
      textInputAction: TextInputAction.search,
      decoration: InputDecoration(
        hintText: 'Cari order, customer, atau WA...',
        prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
        suffixIcon: _searchCtl.text.isEmpty
            ? null
            : IconButton(
                icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                onPressed: () {
                  _searchCtl.clear();
                  _onSearch('');
                },
              ),
        isDense: true,
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(vertical: 14),
        border: b(BK.line),
        enabledBorder: b(BK.line),
        focusedBorder: b(BK.accent),
      ),
    );
  }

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

  String _time(DateTime? d) {
    if (d == null) return '-';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  // Status bayar dalam bahasa Indonesia (tak lagi menampilkan kode mentah
  // seperti "unpaid").
  (String, Color) _payStatus(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    if ((s == 'settled' || s == 'paid') && o.balanceDue <= 0) return ('Lunas', BK.live);
    if (s.contains('await') || s.contains('verif')) return ('Verifikasi', BK.pend);
    if (s == 'rejected') return ('Ditolak', BK.crit);
    if (s == 'partial_paid') return ('Sebagian', BK.pend);
    if (s == 'refunded') return ('Refund', BK.ink3);
    return ('Belum bayar', BK.pend);
  }


  @override
  Widget build(BuildContext context) {
    final c = context.watch<PosController>();
    return Column(children: [
      Padding(
        padding: EdgeInsets.fromLTRB(
            widget.horizontalPadding, widget.horizontalPadding > 0 ? 12 : 0, widget.horizontalPadding, 0),
        child: _searchBar(),
      ),
      SizedBox(
        height: 2,
        child: c.historyRefreshing && c.history.hasData
            ? const LinearProgressIndicator(minHeight: 2, color: BK.accent, backgroundColor: Colors.transparent)
            : null,
      ),
      Expanded(child: _body(c)),
    ]);
  }

  Widget _body(PosController c) {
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
        // Kosong total hanya bila rentang Semua; selain itu chip tetap tampil.
        if (all.isEmpty && c.historyRange == 'all' && c.historySearch.trim().isEmpty) {
          return const StateView(
            mascot: MascotPose.empty,
            icon: Icons.receipt_long_rounded,
            color: BK.ink3,
            title: 'Belum ada transaksi',
            hint: 'Transaksi kasir akan muncul di sini.',
          );
        }
        final orders = all;
        return Column(
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 10, widget.horizontalPadding, 0),
              child: Column(
                children: [
                  _filterChips(c),
                  const SizedBox(height: 10),
                  _summary(c.historyTotal, c.historyAmount),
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
                      hint: 'Tak ada yang cocok dengan rentang waktu atau pencarian ini.',
                    )
                  : RefreshIndicator(
                      onRefresh: () => c.loadHistory(silent: true),
                      child: NotificationListener<ScrollNotification>(
                        // Muat halaman berikut saat mendekati bawah (infinite scroll).
                        onNotification: (n) {
                          if (n.metrics.extentAfter < 400) c.loadMoreHistory();
                          return false;
                        },
                        child: ListView.builder(
                          padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 0, widget.horizontalPadding, 28),
                          itemCount: orders.length + (c.historyHasMore ? 1 : 0),
                          itemBuilder: (_, i) => i >= orders.length
                              ? const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 8),
                                  child: Center(
                                    child: SizedBox(
                                        width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                                  ),
                                )
                              : _row(context, orders[i], first: i == 0, last: i == orders.length - 1),
                        ),
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }

  // Chip rentang waktu (Hari ini / 7 hari / 30 hari / Semua) — data dari server.
  Widget _filterChips(PosController c) {
    const items = <({String r, String label})>[
      (r: 'today', label: 'Hari ini'),
      (r: 'week', label: '7 hari'),
      (r: 'month', label: '30 hari'),
      (r: 'all', label: 'Semua'),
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
          final active = c.historyRange == it.r;
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => c.setHistoryRange(it.r),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: active ? BK.accentSoft : BK.card,
                borderRadius: BorderRadius.circular(BK.rPill),
                border: Border.all(color: active ? BK.accent : BK.line),
              ),
              child: Text(it.label,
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

  // Baris ringkas dalam satu kartu bergaris (pola sama dgn tab Aktif).
  Widget _row(BuildContext context, PosOrder o, {required bool first, required bool last}) {
    final st = _payStatus(o);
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
    final paid = _isPaid(o);
    final radius = BorderRadius.vertical(
      top: first ? const Radius.circular(BK.radius) : Radius.zero,
      bottom: last ? const Radius.circular(BK.radius) : Radius.zero,
    );
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: radius,
        border: Border(
          left: const BorderSide(color: BK.line),
          right: const BorderSide(color: BK.line),
          top: first ? const BorderSide(color: BK.line) : BorderSide.none,
          bottom: const BorderSide(color: BK.line),
        ),
      ),
      child: InkWell(
        borderRadius: radius,
        onTap: () => Navigator.of(context).push(adaptiveRoute(KasirOrderDetailScreen(orderId: o.id))),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 11, 8, 11),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(o.orderNumber, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd)),
                  const SizedBox(width: 10),
                  Text('Rp${rupiah(o.grandTotal)}', style: BKText.bodyMd.copyWith(color: paid ? BK.ink : BK.pend)),
                ]),
                const SizedBox(height: 3),
                Row(children: [
                  Expanded(child: Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN.copyWith(color: BK.ink3))),
                  const SizedBox(width: 10),
                  Container(width: 6, height: 6, decoration: BoxDecoration(color: st.$2, shape: BoxShape.circle)),
                  const SizedBox(width: 5),
                  Text(
                    o.balanceDue > 0 && !paid ? '${st.$1} · sisa Rp${rupiah(o.balanceDue)}' : st.$1,
                    style: BKText.hintN.copyWith(color: st.$2, fontWeight: FontWeight.w600),
                  ),
                ]),
              ]),
            ),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
          ]),
        ),
      ),
    );
  }

}
