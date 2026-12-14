import '../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking.dart';
import '../models/pos_action_item.dart';
import '../state/auth_controller.dart';
import '../state/pos_feed_controller.dart';
import '../ui/filter_controls.dart';
import '../theme.dart';
import '../widgets/master_detail.dart';
import 'booking_detail.dart';
import 'kasir_order_detail.dart';
import 'kasir_history.dart';
import 'kasir_scan_screen.dart';
import '../ui/mascot.dart';

/// POS "action desk" - daftar **transaksi** (booking + sales-order) yang perlu
/// ditindak. Beranchor per-transaksi: dua booking berbeda pada resource yang
/// sama muncul sebagai dua kartu terpisah.
class OperationsScreen extends StatefulWidget {
  /// [showBackButton] true saat layar ini DI-PUSH (mis. dari ikon "Pesanan" di
  /// Kasir) - tampilkan AppBar + panah kembali. Sebagai destinasi tab di
  /// app_shell biarkan false (chrome disediakan shell, tanpa back).
  const OperationsScreen({super.key, this.showBackButton = false});
  final bool showBackButton;
  @override
  State<OperationsScreen> createState() => _OperationsScreenState();
}

class _OperationsScreenState extends State<OperationsScreen> {
  String _query = '';
  // Mode kasir-saja (pos_only): tak ada booking, jadi lane Live/Siap (sesi &
  // booking terjadwal) selalu kosong. Tampilkan hanya Prioritas & Transaksi.
  late final bool _posOnly = !context.read<AuthController>().bookingEnabled;
  // Tampilkan sales-order/POS hanya bila tenant memang berjualan (pos_only atau
  // booking_pos). Di booking_only, bon kasir tak berlaku → jangan tampil.
  late final bool _showSales = context.read<AuthController>().hasPosActivity;
  // Hub "Pesanan" (booking_pos): 0 = Aktif (lane chips), 1 = Riwayat (transaksi
  // final, reuse KasirHistoryList yg kini baca cache PosController - tak loading
  // ulang tiap buka). Toggle hanya muncul saat berjualan (_showSales).
  int _section = 0;
  // Filter tab Aktif (lewat sheet ikon filter): lane & jenis transaksi.
  int _lane = 0;
  String _kind = 'all'; // all | booking | sales

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) {
        final ctrl = context.read<PosFeedController>();
        ctrl.setMode(posOnly: _posOnly);
        ctrl.load(posOnly: _posOnly);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PosFeedController>();
    final auth = context.watch<AuthController>();
    final tenantSlug = auth.workspace?.slug ?? '';
    if (tenantSlug.isNotEmpty) ctrl.bindTenant(tenantSlug);

    // Pakai `_posOnly` (di-capture sekali di init, sama dengan panjang
    // TabController) - bukan `auth.bookingEnabled` yang bisa berubah runtime -
    // agar struktur tab & isi lane tak pernah mismatch di tengah sesi.
    final lanes = ctrl.lanes(query: _query, includeBookings: !_posOnly, includeSalesOrders: _showSales);

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: widget.showBackButton
          ? AppBar(
              backgroundColor: BK.bg,
              surfaceTintColor: Colors.transparent,
              scrolledUnderElevation: 0,
              elevation: 0,
              title: Text('Pesanan', style: BKText.title),
            )
          : null,
      body: SafeArea(
        child: ctrl.state.when(
          loading: () => const LoadingList(),
          error: (e) => StateView(
            mascot: MascotPose.error,
            icon: Icons.wifi_off_rounded,
            color: BK.crit,
            title: 'Gagal memuat POS',
            hint: '$e',
            action: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: ctrl.load,
              child: const Text('Coba lagi'),
            ),
          ),
          data: (_) => Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: Column(
              children: [
                // Toggle Aktif | Riwayat - hanya saat berjualan (hub "Pesanan").
                if (_showSales) ...[
                  _sectionToggle(),
                  const SizedBox(height: 12),
                ],
                Expanded(
                  child: (_showSales && _section == 1)
                      // Riwayat: transaksi kasir final (reuse daftar yg sama
                      // dengan tab Riwayat di hub Pesanan pos_only).
                      ? KasirHistoryList(horizontalPadding: 0, includeBookings: !_posOnly)
                      : Column(
                          children: [
                            // Baris atas: pencarian + scan pesanan dalam satu row
                            // (tanpa judul appbar - langsung aksi).
                            Row(
                              children: [
                                // Search tampil di semua mode agar permukaan hub
                                // Pesanan konsisten (pos_only vs booking_pos).
                                Expanded(child: _searchBar()),
                                const SizedBox(width: 8),
                                filterIconButton(
                                  active: _lane != 0 || _kind != 'all',
                                  size: 48,
                                  onTap: () => _openFilter(lanes),
                                ),
                                if (_posOnly || auth.hasPosActivity) ...[
                                  const SizedBox(width: 10),
                                  _scanButton(context),
                                ],
                              ],
                            ),
                            const SizedBox(height: 12),
                            Expanded(
                              child: _LaneTabs(
                                lanes: lanes,
                                posOnly: _posOnly,
                                lane: _lane,
                                kind: _kind,
                                onOpen: (it) => _openItem(context, it),
                                refresh: () => ctrl.load(posOnly: _posOnly),
                              ),
                            ),
                          ],
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  // Toggle Aktif | Riwayat dengan pil meluncur (senada hub lain mis.
  // kasir_open_orders). Pindah ke Riwayat → naikkan reloadToken agar daftar
  // dimuat ulang (KasirHistoryList sering hidup tanpa rebuild saat pindah).
  // Sheet filter tab Aktif: Tampilkan (lane) + Jenis (booking_pos saja).
  Future<void> _openFilter(_Lanes lanes) async {
    String n(int c) => c > 0 ? '  ·  $c' : '';
    final laneOpts = _posOnly
        ? [('0', 'Prioritas'), ('1', 'Transaksi')]
        : [
            ('0', 'Prioritas${n(lanes.prioritas.length)}'),
            ('1', 'Sedang berjalan${n(lanes.live.length)}'),
            ('2', 'Siap / akan datang${n(lanes.siap.length)}'),
            ('3', 'Lainnya${n(lanes.lainnya.length)}'),
          ];
    final res = await showFilterSheet(context, [
      ('Tampilkan', laneOpts, '$_lane'),
      if (!_posOnly && _showSales)
        ('Jenis', const [('all', 'Semua'), ('booking', 'Booking'), ('sales', 'Order kasir')], _kind),
    ]);
    if (res == null || !mounted) return;
    setState(() {
      _lane = int.tryParse(res[0]) ?? 0;
      if (res.length > 1) _kind = res[1];
    });
  }

  Widget _sectionToggle() {
    const items = [
      (label: 'Aktif', icon: Icons.dashboard_customize_outlined),
      (label: 'Riwayat', icon: Icons.history_rounded),
    ];
    return Container(
      height: 40,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rPill)),
      child: LayoutBuilder(
        builder: (context, c) {
          final w = c.maxWidth / items.length;
          return Stack(
            children: [
              AnimatedPositioned(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                left: _section * w,
                top: 0,
                bottom: 0,
                width: w,
                child: Container(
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
                  for (var i = 0; i < items.length; i++)
                    Expanded(
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => setState(() => _section = i),
                        child: Center(
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(items[i].icon,
                                  size: 16, color: _section == i ? BK.accent : BK.ink3),
                              const SizedBox(width: 6),
                              Text(
                                items[i].label,
                                style: TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: _section == i ? FontWeight.w800 : FontWeight.w700,
                                  color: _section == i ? BK.ink : BK.ink3,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }

  // Tombol scan pesanan - disamakan tinggi & gaya dengan search bar agar rapi
  // dalam satu row di paling atas.
  Widget _scanButton(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r16),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const KasirScanScreen()),
      ),
      child: Container(
        width: 52,
        height: 52,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: BK.line),
        ),
        child: const Icon(Icons.qr_code_scanner_rounded, color: BK.ink, size: 22),
      ),
    );
  }

  Widget _searchBar() {
    return TextField(
      onChanged: (v) => setState(() => _query = v),
      decoration: InputDecoration(
        hintText: _posOnly ? 'Cari order, customer, atau WA...' : 'Cari customer, WA, atau unit...',
        prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
        isDense: true,
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.r16),
          borderSide: const BorderSide(color: BK.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.r16),
          borderSide: const BorderSide(color: BK.line),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.r16),
          borderSide: const BorderSide(color: BK.accent),
        ),
      ),
    );
  }

  void _openItem(BuildContext context, PosActionItem item) {
    if (item.isSalesOrder) {
      DetailScope.open(context, KasirOrderDetailScreen(orderId: item.id));
      return;
    }
    final p1 = item.paymentStatus.toLowerCase();
    final paid = (p1 == 'settled' || p1 == 'paid')
        ? item.total
        : (p1 == 'partial_paid' ? item.total - item.balanceDue : 0.0);
    final booking = Booking(
      id: item.id,
      code: item.id.length > 8 ? item.id.substring(0, 8).toUpperCase() : item.id,
      customer: item.customerName.isNotEmpty ? item.customerName : 'Customer',
      resource: item.resourceName,
      time: _windowLabel(item),
      status: bookingStatusFrom(item.status, paymentStatus: item.paymentStatus),
      total: item.total.round(),
      paid: paid > 0 ? paid.round() : 0,
      startAt: item.scheduledAt,
    );
    DetailScope.open(context, BookingDetailScreen(booking: booking));
  }
}

/// "HH:mm - HH:mm" dari scheduled/end.
String _windowLabel(PosActionItem item) {
  final s = item.scheduledAt;
  final e = item.endTime;
  String hhmm(DateTime d) =>
      '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  if (s == null) return '-';
  return e == null ? hhmm(s) : '${hhmm(s)} - ${hhmm(e)}';
}

class _StatusMeta {
  final String label;
  final Color color;
  const _StatusMeta(this.label, this.color);
}

_StatusMeta _statusMeta(PosActionItem it, DateTime now) {
  if (it.isSalesOrder) {
    if (it.requiresVerification) return const _StatusMeta('Verifikasi bukti', BK.pend);
    final s = it.status.toLowerCase();
    if (s == 'pending_payment') return const _StatusMeta('Belum bayar', BK.pend);
    // Lunas tapi bon belum ditutup: QRIS/webhook (paid) atau bayar kasir
    // dengan bon tetap terbuka (open, sisa 0).
    final settledOpen = s == 'paid' || (s == 'open' && it.total > 0 && it.balanceDue <= 0);
    if (settledOpen) {
      return _StatusMeta(
          it.tableLabel.trim().isNotEmpty || s == 'paid' ? 'Lunas · belum diantar' : 'Lunas · terbuka',
          const Color(0xFF1D4ED8)); // design-ok: aksen varian one-off
    } // design-ok: aksen varian one-off
    if (s == 'completed') return const _StatusMeta('Selesai', Color(0xFF0F9D58)); // design-ok: aksen varian one-off
    if (s == 'cancelled') return const _StatusMeta('Dibatalkan', BK.crit);
    return const _StatusMeta('Transaksi', BK.accent);
  }

  if (it.requiresVerification) return const _StatusMeta('Verifikasi bukti', BK.pend);
  // Nada booking = agenda layar Booking (bookingTone): berlangsung biru ·
  // akan datang kuning · lunas hijau · lewat tapi belum lunas merah.
  {
    final p0 = it.paymentStatus.toLowerCase();
    final settled = p0 == 'settled' || p0 == 'paid';
    if (it.isActiveBooking) {
      return it.remainingMinutes(now) <= 0
          ? const _StatusMeta('Overtime', BK.crit)
          : const _StatusMeta('Berlangsung', BK.accent);
    }
    final ended = it.endTime != null && it.endTime!.isBefore(now);
    if (settled) return const _StatusMeta('Lunas', BK.live);
    if (ended || it.status.toLowerCase() == 'completed') return const _StatusMeta('Belum lunas', BK.crit);
    if (it.scheduledAt != null && it.scheduledAt!.isAfter(now)) return const _StatusMeta('Akan datang', BK.pend);
  }
  if (it.needsBookingSettlement) {
    // Belum bayar sama sekali ≠ menunggu pelunasan (yg berarti DP sudah masuk).
    final p0 = it.paymentStatus.toLowerCase();
    return _StatusMeta(p0 == 'partial_paid' ? 'Menunggu pelunasan' : 'Belum bayar', BK.pend);
  }

  final s = it.status.toLowerCase();
  final p = it.paymentStatus.toLowerCase();
  if (const {'pending', 'confirmed'}.contains(s) &&
      const {'pending', 'partial_paid', 'unpaid', 'failed', 'expired'}.contains(p)) {
    return const _StatusMeta('Belum bayar', BK.pend);
  }

  if (it.isActiveBooking) {
    final remaining = it.remainingMinutes(now);
    if (remaining <= 0) return const _StatusMeta('Overtime', BK.crit);
    if (remaining <= 15) return const _StatusMeta('Segera habis', BK.pend);
    return const _StatusMeta('Sedang berjalan', BK.live);
  }

  if (it.isUpcomingBooking(now, PosFeedController.windowMinutes)) {
    return const _StatusMeta('Akan datang', BK.accent);
  }

  return _StatusMeta(it.status.isNotEmpty ? it.status : 'Transaksi', BK.ink3);
}

/// Teks kondisi/urgensi di kartu (countdown relatif).
String _conditionLabel(PosActionItem it, DateTime now) {
  if (it.isSalesOrder) {
    if (it.requiresVerification) return 'Review admin';
    final s = it.status.toLowerCase();
    if (s == 'pending_payment') return 'Tunggu pembayaran';
    if (s == 'paid') return 'Menunggu tutup';
    if (s == 'completed') return 'Sudah selesai';
    if (s == 'cancelled') return 'Transaksi batal';
    return 'Transaksi';
  }
  if (it.isActiveBooking && it.endTime != null) {
    final r = it.remainingMinutes(now);
    if (r <= 0) return 'Waktu habis';
    if (r < 60) return '$r menit lagi';
    return '${r ~/ 60}j ${r % 60}m lagi';
  }
  if (it.scheduledAt != null) {
    final u = it.minutesUntilStart(now);
    if (u <= 0) return 'Siap ditangani';
    if (u < 60) return '$u menit lagi';
    return '${u ~/ 60}j ${u % 60}m lagi';
  }
  return 'Perlu aksi';
}

typedef _Lanes = ({
  List<PosActionItem> prioritas,
  List<PosActionItem> live,
  List<PosActionItem> siap,
  List<PosActionItem> lainnya,
});

bool _isPosOnlyPriority(PosActionItem it) {
  if (!it.isSalesOrder) return false;
  final s = it.status.toLowerCase();
  // 'paid' = lunas tapi belum ditutup (belum diantar/diambil) → masih aktif.
  return it.requiresVerification || s == 'open' || s == 'pending_payment' || s == 'paid';
}

bool _isPosOnlyFinal(PosActionItem it) {
  if (!it.isSalesOrder) return false;
  return const {'completed', 'cancelled'}.contains(it.status.toLowerCase());
}

class _LaneTabs extends StatefulWidget {
  final _Lanes lanes;
  final bool posOnly;
  final int lane;
  final String kind;
  final void Function(PosActionItem) onOpen;
  final Future<void> Function() refresh;

  const _LaneTabs({
    required this.lanes,
    required this.posOnly,
    required this.lane,
    required this.kind,
    required this.onOpen,
    required this.refresh,
  });

  @override
  State<_LaneTabs> createState() => _LaneTabsState();
}

class _LaneTabsState extends State<_LaneTabs> {

  @override
  Widget build(BuildContext context) {
    final lanes = widget.lanes;
    final posOnly = widget.posOnly;
    final onOpen = widget.onOpen;
    final refresh = widget.refresh;
    // Mode kasir-saja: lane Live/Siap (sesi & booking) tak berlaku - sisakan
    // Prioritas (perlu bayar/verifikasi) & Transaksi saja. Urutan harus cocok
    // dengan panjang TabController (2 vs 4).
    final posOnlyPrioritas = posOnly
        ? [...lanes.prioritas.where(_isPosOnlyPriority), ...lanes.lainnya.where(_isPosOnlyPriority)]
        : lanes.prioritas;
    final posOnlyTransaksi = posOnly
        ? [...lanes.prioritas.where(_isPosOnlyFinal), ...lanes.lainnya.where(_isPosOnlyFinal)]
        : lanes.lainnya;
    final tabs = <({String label, List<PosActionItem> items, Color accent, String emptyTitle, String emptyHint})>[
      (
        label: 'Prioritas',
        items: posOnly ? posOnlyPrioritas : lanes.prioritas,
        accent: BK.pend,
        emptyTitle: 'Tidak ada prioritas',
        emptyHint: posOnly ? 'Tak ada order yang perlu dibayar.' : 'Tak ada transaksi mendesak.',
      ),
      if (!posOnly) (
        label: 'Live',
        items: lanes.live,
        accent: BK.live,
        emptyTitle: 'Belum ada sesi aktif',
        emptyHint: 'Sesi berjalan akan muncul di sini.',
      ),
      if (!posOnly) (
        label: 'Siap',
        items: lanes.siap,
        accent: BK.accent,
        emptyTitle: 'Tidak ada booking dekat',
        emptyHint: 'Booking terjadwal muncul otomatis.',
      ),
      (
        label: posOnly ? 'Transaksi' : 'Lainnya',
        items: posOnly ? posOnlyTransaksi : lanes.lainnya,
        accent: BK.ink3,
        emptyTitle: posOnly ? 'Tidak ada transaksi' : 'Kosong',
        emptyHint: posOnly ? 'Belum ada transaksi final yang perlu ditampilkan.' : 'Tidak ada item tambahan.',
      ),
    ];

    final sel = widget.lane.clamp(0, tabs.length - 1);
    final current = tabs[sel];
    final items = [
      for (final it in current.items)
        if (widget.kind == 'all' || (widget.kind == 'sales') == it.isSalesOrder) it,
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Label filter aktif (pilihan diubah lewat ikon filter di samping cari).
        Row(children: [
          Text(current.label.toUpperCase(), style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
            child: Text('${items.length}', style: BKText.small.copyWith(color: BK.ink2)),
          ),
          if (widget.kind != 'all') ...[
            const SizedBox(width: 8),
            Text(widget.kind == 'sales' ? '· Order kasir' : '· Booking', style: BKText.small.copyWith(color: BK.ink3)),
          ],
        ]),
        const SizedBox(height: 10),
        Expanded(
          child: _LanePanel(
            accent: current.accent,
            emptyTitle: current.emptyTitle,
            emptyHint: current.emptyHint,
            items: items,
            onOpen: onOpen,
            refresh: refresh,
          ),
        ),
      ],
    );
  }
}

class _LanePanel extends StatelessWidget {
  final Color accent;
  final String emptyTitle;
  final String emptyHint;
  final List<PosActionItem> items;
  final void Function(PosActionItem) onOpen;
  final Future<void> Function() refresh;

  const _LanePanel({
    required this.accent,
    required this.emptyTitle,
    required this.emptyHint,
    required this.items,
    required this.onOpen,
    required this.refresh,
  });

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) {
      return RefreshIndicator(
        onRefresh: refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 16),
          children: [
            const SizedBox(height: 48),
            StateView(
              mascot: MascotPose.empty,
              icon: Icons.inbox_outlined,
              color: accent,
              title: emptyTitle,
              hint: emptyHint,
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: refresh,
      // Kartu per transaksi bergaya agenda (strip status · jam · nama ·
      // status & nominal) - sama dgn agenda kalender di layar Booking.
      child: ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        padding: EdgeInsets.only(bottom: FloatingNavScope.reserveOf(context)),
        itemCount: items.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (_, i) => _PosActionCard(item: items[i], onTap: () => onOpen(items[i])),
      ),
    );
  }
}

class _PosActionCard extends StatelessWidget {
  final PosActionItem item;
  final VoidCallback onTap;
  const _PosActionCard({required this.item, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final meta = _statusMeta(item, now);
    final isSales = item.isSalesOrder;
    // Selaras dgn C1 (detail): "belum dibayar" pakai kebenaran pembayaran, bukan
    // balanceDue (yang di mode full = 0 walau belum bayar). partial → "Sisa
    // tagihan"; belum bayar sama sekali → "Belum dibayar" (nilai penuh).
    final pay = item.paymentStatus.toLowerCase();
    final settled = pay == 'settled' || pay == 'paid';
    final partial = pay == 'partial_paid';
    // balance_due backend = total - max(dibayar, DP) → saat DP belum dibayar ia
    // kurang dari utang riil. Hanya pakai bila sudah bayar sebagian.
    final owed = settled ? 0.0 : (partial && item.balanceDue > 0 ? item.balanceDue : item.total);
    final showOwed = !settled && owed > 0;
    final amount = showOwed ? owed : item.total;
    final unit = item.resourceName.isNotEmpty ? item.resourceName : 'Unit';
    // Judul kartu - identitas yang mudah diingat & bisa dicari. Nama customer
    // bila ada; walk-in kasir pakai kode bon pendek (segmen akhir orderNumber,
    // yang juga tercetak di struk) alih-alih "Walk-in" generik yang bikin semua
    // bon terlihat sama.
    final tail = item.orderNumber.contains('-')
        ? item.orderNumber.split('-').last
        : item.orderNumber;
    final titleText = item.customerName.trim().isNotEmpty
        ? item.customerName.trim()
        : (isSales
            ? (tail.isNotEmpty ? 'Bon #$tail' : 'Walk-in')
            : 'Customer');
    String hhmm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    final start = isSales ? item.createdAt : item.scheduledAt;
    final end = isSales ? null : item.endTime;
    final where = isSales
        ? (item.isDineIn
            ? (item.tableLabel.isNotEmpty ? 'Meja ${item.tableLabel}' : 'Pesan di Meja')
            : item.isTakeaway
                ? 'Bawa pulang'
                : 'Kasir')
        : [
            unit,
            if (start != null && !DateUtils.isSameDay(start, now))
              '${start.day}/${start.month.toString().padLeft(2, '0')}',
          ].join(' · ');
    final subtitle = [
      where,
      if (item.fulfillmentBadge.isNotEmpty) item.fulfillmentBadge,
      if (!isSales && item.isActiveBooking) _conditionLabel(item, now),
    ].join(' · ');
    final amountColor = settled ? BK.live : (showOwed ? BK.pend : BK.ink2);
    final soft = meta.color == BK.live
        ? BK.liveSoft
        : meta.color == BK.pend
            ? BK.pendSoft
            : meta.color == BK.crit
                ? BK.critSoft
                : meta.color == BK.accent
                    ? BK.accentSoft
                    : BK.card2;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: onTap,
      child: BKCard(
        child: Row(children: [
          // Strip warna status - pindai cepat (sama dgn agenda Booking).
          Container(
            width: 4, height: 40,
            margin: const EdgeInsets.only(right: 12),
            decoration: BoxDecoration(color: meta.color, borderRadius: BorderRadius.circular(BK.rPill)),
          ),
          SizedBox(
            width: 48,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(start != null ? hhmm(start) : '--:--', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              if (end != null) Text(hhmm(end), style: BKText.smallN),
            ]),
          ),
          Container(width: 1, height: 38, color: BK.line, margin: const EdgeInsets.symmetric(horizontal: 12)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(titleText, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.hintN.copyWith(color: item.isSelfOrder ? BK.accent : null)),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
            Pill(meta.label, fg: meta.color, bg: soft),
            const SizedBox(height: 4),
            Text('Rp${rupiah(amount.round())}', style: BKText.small.copyWith(color: amountColor)),
          ]),
        ]),
      ),
    );
  }
}

