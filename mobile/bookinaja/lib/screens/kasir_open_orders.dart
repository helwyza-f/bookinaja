import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import 'kasir_order_detail.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';

/// Hub Pesanan kasir — satu tempat untuk bon **Terbuka** (berjalan, belum
/// ditutup) dan **Riwayat** (transaksi final). Menggantikan dua destinasi lama
/// (papan aksi "Kasir" + daftar "Order") yang isinya tumpang tindih.
// FullWidthPage: hub bon = board/daftar, minta lebar penuh di tablet (seperti
// Kasir) supaya saat di-push (mis. ikon "Pesanan" di layar Kasir) tampil sama
// dengan destinasi tab "Pesanan" — bukan di-cap 820px oleh AdaptivePage.
class KasirOpenOrdersScreen extends StatefulWidget with FullWidthPage {
  const KasirOpenOrdersScreen({super.key});

  @override
  State<KasirOpenOrdersScreen> createState() => _KasirOpenOrdersScreenState();
}

class _KasirOpenOrdersScreenState extends State<KasirOpenOrdersScreen> {
  int _tab = 0; // 0 = Terbuka, 1 = Riwayat

  @override
  void initState() {
    super.initState();
    // Muat SEKALI; buka layar berikutnya di-serve dari cache PosController.
    // Reload nyata terjadi via event realtime order (controller listen bus →
    // notifyListeners) → screen ini watch controller & rebuild. Tak lagi fetch
    // tiap layar dibuka/terlihat.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<PosController>().ensureOpenOrders();
    });
  }

  String _time(DateTime? d) {
    if (d == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<PosController>();
    final openCount = c.openOrders.data?.length;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        titleSpacing: 16,
        title: Text('Pesanan',
            style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
      ),
      body: Column(
        children: [
          // Segmen meluncur (Terbuka / Riwayat) — satu nada dengan hub lain.
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
            child: _SegTabs(
              index: _tab,
              openCount: openCount,
              onSelect: (i) => setState(() {
                _tab = i;
                // Riwayat dimuat lazy sekali saat pertama dibuka; setelah itu
                // dari cache (reload via event realtime).
                if (i == 1) c.ensureHistory();
              }),
            ),
          ),
          Expanded(
            child: IndexedStack(
              index: _tab,
              children: [
                _openBody(c),
                _historyBody(c),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _openBody(PosController c) {
    final v = c.openOrders;
    if (v.isLoading && !v.hasData) return const LoadingList(count: 4);
    if (v.hasError && !v.hasData) {
      return StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat',
        hint: '${v.error}',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: () => c.loadOpenOrders(),
          child: const Text('Coba lagi'),
        ),
      );
    }
    final orders = v.data ?? const [];
    if (orders.isEmpty) {
      return RefreshIndicator(
        color: BK.accent,
        onRefresh: () => c.loadOpenOrders(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: const [
            SizedBox(height: 72),
            StateView(
              mascot: MascotPose.empty,
              icon: Icons.table_restaurant_outlined,
              color: BK.ink3,
              title: 'Tidak ada pesanan terbuka',
              hint: 'Buka pesanan dari keranjang kasir untuk memulai bon berjalan.',
            ),
          ],
        ),
      );
    }
    final outstanding = orders.fold<int>(0, (a, o) => a + (o.balanceDue > 0 ? o.balanceDue : 0));
    return RefreshIndicator(
      color: BK.accent,
      onRefresh: () => c.loadOpenOrders(),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 2, 16, 28),
        itemCount: orders.length + 1,
        separatorBuilder: (_, i) => SizedBox(height: i == 0 ? 14 : 12),
        itemBuilder: (_, i) {
          if (i == 0) return _SummaryStrip(count: orders.length, outstanding: outstanding);
          final o = orders[i - 1];
          // Perubahan (bayar/tutup) mem-publish event → controller reload sendiri.
          return _OpenOrderCard(order: o, time: _time, onChanged: () => c.loadOpenOrders(silent: true));
        },
      ),
    );
  }

  Widget _historyBody(PosController c) {
    final v = c.history;
    if (v.isLoading && !v.hasData) return const LoadingList(count: 4);
    if (v.hasError && !v.hasData) {
      return StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat',
        hint: '${v.error}',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: () => c.loadHistory(),
          child: const Text('Coba lagi'),
        ),
      );
    }
    final orders = v.data ?? const [];
    if (orders.isEmpty) {
      return RefreshIndicator(
        color: BK.accent,
        onRefresh: () => c.loadHistory(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: const [
            SizedBox(height: 72),
            StateView(
              mascot: MascotPose.empty,
              icon: Icons.receipt_long_outlined,
              color: BK.ink3,
              title: 'Belum ada riwayat',
              hint: 'Transaksi yang sudah selesai akan muncul di sini.',
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      color: BK.accent,
      onRefresh: () => c.loadHistory(),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 2, 16, 28),
        itemCount: orders.length,
        separatorBuilder: (_, _) => const SizedBox(height: 12),
        itemBuilder: (_, i) => _OpenOrderCard(
          order: orders[i],
          time: _time,
          onChanged: () => c.loadHistory(silent: true),
        ),
      ),
    );
  }
}

/// Kontrol segmen dengan pil meluncur (AnimatedAlign) — konsisten dg hub lain.
class _SegTabs extends StatelessWidget {
  final int index;
  final int? openCount;
  final ValueChanged<int> onSelect;
  const _SegTabs({required this.index, required this.onSelect, this.openCount});

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 40,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.rPill),
        border: Border.all(color: BK.line),
      ),
      child: LayoutBuilder(
        builder: (context, c) {
          final tabW = c.maxWidth / 2;
          return Stack(
            children: [
              AnimatedAlign(
                alignment: index == 0 ? Alignment.centerLeft : Alignment.centerRight,
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                child: Container(
                  width: tabW,
                  height: double.infinity,
                  decoration: BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.circular(BK.rPill),
                    boxShadow: const [
                      BoxShadow(color: Color(0x140D1526), blurRadius: 10, offset: Offset(0, 3)), // design-ok: shadow ink custom
                    ],
                  ),
                ),
              ),
              Row(
                children: [
                  Expanded(child: _tab('Terbuka', 0, badge: openCount)),
                  Expanded(child: _tab('Riwayat', 1)),
                ],
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _tab(String label, int i, {int? badge}) {
    final active = index == i;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => onSelect(i),
      child: Center(
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: active ? FontWeight.w800 : FontWeight.w700,
                color: active ? BK.ink : BK.ink3,
              ),
            ),
            if (badge != null && badge > 0) ...[
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(
                  color: active ? BK.pendSoft : BK.card2,
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
                child: Text(
                  '$badge',
                  style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: active ? BK.pend : BK.ink3),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Ringkasan bon berjalan: jumlah bon + total belum tertagih. Memberi bobot
/// pada layar (mengisi ruang kosong) & konteks langsung, senada KPI Laporan.
class _SummaryStrip extends StatelessWidget {
  final int count;
  final int outstanding;
  const _SummaryStrip({required this.count, required this.outstanding});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: _stat(
            icon: Icons.receipt_long_rounded,
            color: BK.accent,
            label: 'Bon terbuka',
            value: '$count',
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _stat(
            icon: Icons.account_balance_wallet_outlined,
            color: BK.accent,
            label: 'Belum tertagih',
            value: 'Rp${rupiah(outstanding)}',
          ),
        ),
      ],
    );
  }

  Widget _stat({required IconData icon, required Color color, required String label, required String value}) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(BK.rSm)),
            child: Icon(icon, color: color, size: 18),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(label.toUpperCase(),
                    style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: .5, color: BK.ink3)),
                const SizedBox(height: 2),
                Text(value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.h3.copyWith(fontWeight: FontWeight.w900)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _OpenOrderCard extends StatelessWidget {
  final PosOrder order;
  final String Function(DateTime?) time;
  final VoidCallback onChanged;
  const _OpenOrderCard({required this.order, required this.time, required this.onChanged});

  // Ikon + label kanal (dine-in / takeaway / kasir) untuk konteks cepat.
  ({IconData icon, String? tag}) get _channel {
    if (order.isDineIn) {
      final t = order.tableLabel.trim();
      return (icon: Icons.restaurant_rounded, tag: t.isEmpty ? 'Dine-in' : 'Meja $t');
    }
    if (order.isTakeaway) return (icon: Icons.takeout_dining_rounded, tag: 'Takeaway');
    // Order kasir (walk-in) yang diikat ke meja secara opsional: tampilkan
    // labelnya agar staf tahu tujuan antar, tanpa mengubah kanal ke dine-in.
    final t = order.tableLabel.trim();
    if (t.isNotEmpty) return (icon: Icons.table_restaurant_rounded, tag: 'Meja $t');
    return (icon: Icons.storefront_rounded, tag: null);
  }

  @override
  Widget build(BuildContext context) {
    final itemCount = order.items.fold<int>(0, (a, l) => a + l.quantity);
    final settled = order.isPrepaidSettled;
    final ch = _channel;

    // Baris meta: kanal/meja · pelanggan · item · waktu.
    final meta = <String>[
      if (ch.tag != null) ch.tag!,
      if (order.customerName.trim().isNotEmpty) order.customerName.trim(),
      if (itemCount > 0) '$itemCount item',
      if (time(order.createdAt).isNotEmpty) time(order.createdAt),
    ].join(' · ');

    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () async {
        await Navigator.of(context).push(
          adaptiveRoute(KasirOrderDetailScreen(orderId: order.id)),
        );
        onChanged(); // segarkan daftar setelah aksi di detail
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
                // Avatar netral biru brand — status disampaikan lewat pill, bukan
                // warna ikon (hindari "lampu lalu-lintas" hijau/oranye per kartu).
                color: BK.accent.withValues(alpha: .10),
                borderRadius: BorderRadius.circular(BK.r14),
              ),
              child: Icon(ch.icon, color: BK.accent, size: 22),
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
                          order.orderNumber,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t145,
                        ),
                      ),
                      const SizedBox(width: 8),
                      settled ? Pill.live('Lunas') : Pill.pend('Terbuka'),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    meta,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.hintN,
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Text(
                        'Rp${rupiah(order.grandTotal)}',
                        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900),
                      ),
                      if (order.balanceDue > 0) ...[
                        const SizedBox(width: 8),
                        Text(
                          'Sisa Rp${rupiah(order.balanceDue)}',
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
