import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../models/booking.dart';
import '../repositories/booking_repository.dart';
import 'bookings.dart';
import 'booking_detail.dart';
import '../widgets/master_detail.dart';
import '../ui/filter_controls.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import 'kasir_order_detail.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';
import '../utils/biz_time.dart';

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

/// Daftar riwayat transaksi kasir (tanpa Scaffold) - bisa disematkan sebagai tab
/// atau di dalam layar lain.
class KasirHistoryList extends StatefulWidget {
  /// Padding kiri/kanan isi daftar. Default 16 untuk pemakaian berdiri sendiri
  /// (KasirHistoryScreen). Saat di-embed dalam OperationsScreen yang sudah
  /// memberi padding 16, lewati 0 agar tak dobel (kartu jadi terlalu menjorok).
  final double horizontalPadding;
  /// Mode booking_pos: gabungkan booking final (selesai/batal/no-show) ke
  /// riwayat, agar Riwayat memuat jenis transaksi yang sama dgn tab Aktif.
  final bool includeBookings;
  const KasirHistoryList({super.key, this.horizontalPadding = 16, this.includeBookings = false});

  @override
  State<KasirHistoryList> createState() => _KasirHistoryListState();
}

class _KasirHistoryListState extends State<KasirHistoryList> {
  final _searchCtl = TextEditingController();
  Timer? _debounce;
  List<Booking> _bookings = const [];
  String _kind = 'all'; // all | booking | sales
  String _pay = 'all'; // all | paid | unpaid
  String? _bkRange;

  static String _ymd(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  // Muat booking final utk rentang chip (Hari ini / 7 / 30 hari / Semua=1 thn).
  Future<void> _loadBookings(String range, {bool force = false}) async {
    if (!widget.includeBookings || (!force && range == _bkRange)) return;
    _bkRange = range;
    final today = DateUtils.dateOnly(bizNow());
    final days = switch (range) { 'today' => 0, 'week' => 6, 'month' => 29, _ => 364 };
    try {
      final list = await context.read<BookingRepository>().listAll(
            from: _ymd(today.subtract(Duration(days: days))),
            to: _ymd(today),
          );
      if (!mounted || range != _bkRange) return;
      setState(() => _bookings = [
            for (final b in list)
              if (const {BookingStatus.paid, BookingStatus.done, BookingStatus.cancelled, BookingStatus.noShow}
                  .contains(b.status))
                b,
          ]);
    } catch (_) {/* riwayat kasir tetap tampil walau booking gagal dimuat */}
  }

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

  // Status bayar dalam bahasa Indonesia (tak lagi menampilkan kode mentah
  // seperti "unpaid").
  (String, Color) _payStatus(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    if (o.status.toLowerCase() == 'cancelled') return ('Dibatalkan', BK.crit);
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
        child: Row(children: [
          Expanded(child: _searchBar()),
          const SizedBox(width: 8),
          filterIconButton(
            active: c.historyRange != 'week' || _kind != 'all' || _pay != 'all',
            size: 48,
            onTap: () => _openFilter(c),
          ),
        ]),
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
        if (widget.includeBookings && _bkRange != c.historyRange) {
          WidgetsBinding.instance.addPostFrameCallback((_) => _loadBookings(c.historyRange));
        }
        final q = c.historySearch.trim().toLowerCase();
        final bks = [
          for (final b in _bookings)
            if (q.isEmpty || '${b.customer} ${b.resource}'.toLowerCase().contains(q)) b,
        ];
        // Gabung & urut waktu menurun (booking: jam mulai; order: dibuat).
        bool bkPaid(Booking b) => b.total - b.paid <= 0 || b.status == BookingStatus.paid;
        final rows = <(DateTime, Object)>[
          if (_kind != 'booking')
            for (final o in orders)
              if (_pay == 'all' || (_pay == 'paid') == _isPaid(o)) (o.createdAt ?? DateTime(0), o),
          if (_kind != 'sales')
            for (final b in bks)
              if (_pay == 'all' || (_pay == 'paid') == bkPaid(b)) (b.startAt ?? DateTime(0), b),
        ]..sort((a, b) => b.$1.compareTo(a.$1));
        final bkAmount = bks
            .where((b) => b.status != BookingStatus.cancelled && b.status != BookingStatus.noShow)
            .fold<int>(0, (a, b) => a + b.total);
        return Column(
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 10, widget.horizontalPadding, 0),
              child: Column(
                children: [
                  (_kind == 'all' && _pay == 'all')
                      ? _summary(c.historyTotal + bks.length, c.historyAmount + bkAmount)
                      // Pesanan/booking batal tetap dihitung jumlahnya, tapi tak ikut total nominal.
                      : _summary(rows.length, rows.fold<int>(0, (a, r) {
                          final x = r.$2;
                          if (x is PosOrder) return x.status.toLowerCase() == 'cancelled' ? a : a + x.grandTotal;
                          final b = x as Booking;
                          return (b.status == BookingStatus.cancelled || b.status == BookingStatus.noShow) ? a : a + b.total;
                        })),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: rows.isEmpty
                  ? const StateView(
                      mascot: MascotPose.empty,
                      icon: Icons.filter_alt_off_rounded,
                      color: BK.ink3,
                      title: 'Tidak ada transaksi',
                      hint: 'Tak ada yang cocok dengan rentang waktu atau pencarian ini.',
                    )
                  : RefreshIndicator(
                      onRefresh: () async {
                        await c.loadHistory(silent: true);
                        await _loadBookings(c.historyRange, force: true);
                      },
                      child: NotificationListener<ScrollNotification>(
                        // Muat halaman berikut saat mendekati bawah (infinite scroll).
                        onNotification: (n) {
                          if (n.metrics.extentAfter < 400) c.loadMoreHistory();
                          return false;
                        },
                        child: ListView.separated(
                          padding: EdgeInsets.fromLTRB(widget.horizontalPadding, 0, widget.horizontalPadding, 28),
                          itemCount: rows.length + (c.historyHasMore ? 1 : 0),
                          separatorBuilder: (_, _) => const SizedBox(height: 10),
                          itemBuilder: (_, i) => i >= rows.length
                              ? const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 8),
                                  child: Center(
                                    child: SizedBox(
                                        width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                                  ),
                                )
                              : rows[i].$2 is PosOrder
                                  ? _row(context, rows[i].$2 as PosOrder)
                                  : _bookingRow(context, rows[i].$2 as Booking),
                        ),
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }

  // Sheet filter: Rentang (server) + Jenis + Status bayar (lokal).
  Future<void> _openFilter(PosController c) async {
    final res = await showFilterSheet(context, [
      ('Rentang', const [('today', 'Hari ini'), ('week', '7 hari'), ('month', '30 hari'), ('all', 'Semua')], c.historyRange),
      if (widget.includeBookings)
        ('Jenis', const [('all', 'Semua'), ('booking', 'Booking'), ('sales', 'Order kasir')], _kind),
      ('Status bayar', const [('all', 'Semua'), ('paid', 'Lunas'), ('unpaid', 'Belum lunas')], _pay),
    ]);
    if (res == null || !mounted) return;
    c.setHistoryRange(res[0]);
    setState(() {
      if (widget.includeBookings) {
        _kind = res[1];
        _pay = res[2];
      } else {
        _pay = res[1];
      }
    });
  }

  // Ringkasan: jumlah transaksi (terfilter) + total nominal - memberi bobot agar
  // daftar tak terasa kosong/polos walau isinya sedikit.
  Widget _summary(int count, int total) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14)),
      child: Row(
        children: [
          const Icon(Icons.receipt_long_rounded, size: 18, color: BK.ink3),
          const SizedBox(width: 8),
          Text(
            '$count transaksi · ${const {'today': 'Hari ini', 'week': '7 hari', 'month': '30 hari', 'all': 'Semua'}[context.read<PosController>().historyRange] ?? ''}',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
          ),
          const Spacer(),
          Text('Total', style: BKText.micro.copyWith(fontWeight: FontWeight.w600)),
          const SizedBox(width: 6),
          Text('Rp${rupiah(total)}', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900)),
        ],
      ),
    );
  }

  // Kartu bergaya agenda (strip status · jam · nomor & kanal · status &
  // nominal) - sama dgn tab Aktif & agenda Booking.
  Widget _row(BuildContext context, PosOrder o) {
    final st = _payStatus(o);
    final paid = _isPaid(o);
    final cancelled = o.status.toLowerCase() == 'cancelled';
    final channel = o.isDineIn
        ? (o.tableLabel.trim().isNotEmpty ? 'Meja ${o.tableLabel.trim()}' : 'Pesan di Meja')
        : o.isTakeaway
            ? 'Bawa pulang'
            : 'Kasir';
    final sub = [channel, if (o.customerName.trim().isNotEmpty) o.customerName.trim()].join(' · ');
    final d = o.createdAt;
    String two(int n) => n.toString().padLeft(2, '0');
    final soft = st.$2 == BK.live ? BK.liveSoft : st.$2 == BK.crit ? BK.critSoft : st.$2 == BK.pend ? BK.pendSoft : BK.card2;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(adaptiveRoute(KasirOrderDetailScreen(orderId: o.id))),
      child: BKCard(
        child: Row(children: [
          Container(
            width: 4, height: 40,
            margin: const EdgeInsets.only(right: 12),
            decoration: BoxDecoration(color: st.$2, borderRadius: BorderRadius.circular(BK.rPill)),
          ),
          SizedBox(
            width: 48,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(d != null ? '${two(d.hour)}:${two(d.minute)}' : '--:--', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              if (d != null) Text('${two(d.day)}/${two(d.month)}', style: BKText.smallN),
            ]),
          ),
          Container(width: 1, height: 38, color: BK.line, margin: const EdgeInsets.symmetric(horizontal: 12)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(o.orderNumber, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
            Pill(st.$1, fg: st.$2, bg: soft),
            const SizedBox(height: 4),
            Text(
              !paid && !cancelled && o.balanceDue > 0 ? 'sisa Rp${rupiah(o.balanceDue)}' : 'Rp${rupiah(o.grandTotal)}',
              style: BKText.small.copyWith(
                color: cancelled ? BK.ink3 : (paid ? BK.ink2 : BK.pend),
                decoration: cancelled ? TextDecoration.lineThrough : null,
              ),
            ),
          ]),
        ]),
      ),
    );
  }


  // Booking final - gaya & warna sama dgn agenda layar Booking (bookingTone).
  Widget _bookingRow(BuildContext context, Booking b) {
    final (soft, color) = bookingToneColors(bookingTone(b));
    String two(int n) => n.toString().padLeft(2, '0');
    final s0 = b.startAt;
    final remaining = (b.status == BookingStatus.cancelled || b.status == BookingStatus.noShow) ? 0 : b.total - b.paid;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => DetailScope.open(context, BookingDetailScreen(booking: b)),
      child: BKCard(
        child: Row(children: [
          Container(
            width: 4, height: 40,
            margin: const EdgeInsets.only(right: 12),
            decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(BK.rPill)),
          ),
          SizedBox(
            width: 48,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(s0 != null ? '${two(s0.hour)}:${two(s0.minute)}' : '--:--', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              if (s0 != null) Text('${two(s0.day)}/${two(s0.month)}', style: BKText.smallN),
            ]),
          ),
          Container(width: 1, height: 38, color: BK.line, margin: const EdgeInsets.symmetric(horizontal: 12)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b.customer, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(['Booking', if (b.resource.trim().isNotEmpty) b.resource].join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
            statusPill(b.status),
            const SizedBox(height: 4),
            Text(remaining > 0 ? 'sisa Rp${rupiah(remaining)}' : 'Rp${rupiah(b.total)}',
                style: BKText.small.copyWith(color: remaining > 0 ? color : BK.ink2)),
          ]),
        ]),
      ),
    );
  }

}
