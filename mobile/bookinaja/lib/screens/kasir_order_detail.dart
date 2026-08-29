import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';

import '../models/menu_item.dart';
import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/receipt_actions.dart';
import '../ui/responsive.dart';
import 'pos_payment_sheet.dart';
import '../ui/mascot.dart';

/// Satu entri pada timeline riwayat transaksi.
class _TlEvent {
  final DateTime time;
  final IconData icon;
  final Color color;
  final String title;
  final String? subtitle;
  const _TlEvent(this.time, this.icon, this.color, this.title, this.subtitle);
}

class KasirOrderDetailScreen extends StatefulWidget {
  final String orderId;
  const KasirOrderDetailScreen({super.key, required this.orderId});

  @override
  State<KasirOrderDetailScreen> createState() => _KasirOrderDetailScreenState();
}

class _KasirOrderDetailScreenState extends State<KasirOrderDetailScreen> {
  PosOrder? _order;
  Object? _error;
  bool _loading = true;
  bool _acting = false;
  bool _timelineExpanded = false;
  StreamSubscription<RealtimeEvent>? _realtimeSub;

  /// Batas jumlah event sebelum timeline diciutkan secara default.
  static const int _timelineCollapseAfter = 4;

  @override
  void initState() {
    super.initState();
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
    _load();
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!(type.startsWith('order.') || type.startsWith('payment.'))) return;
    final id = '${event.refs['order_id'] ?? event.entityId ?? ''}'.trim();
    if (id.isNotEmpty && id == widget.orderId) {
      // Refresh secara silent agar UI tidak berkedip ke skeleton loading
      _silentReload();
    }
  }

  Future<void> _silentReload() async {
    try {
      final o = await context.read<PosController>().fetchOrderDetail(widget.orderId);
      if (mounted) setState(() { _order = o; _error = null; });
    } catch (_) {
      // Abaikan error saat silent reload, biarkan pengguna melihat state terakhir
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final o = await context.read<PosController>().fetchOrderDetail(widget.orderId);
      if (mounted) setState(() { _order = o; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _error = e; _loading = false; });
    }
  }

  /// Order masih terbuka (bon berjalan) → boleh tambah item / bayar-tutup.
  bool get _isOpen {
    final s = _order?.status.toLowerCase() ?? '';
    return s == 'open' || s == 'pending_payment';
  }

  @override
  void dispose() {
    _realtimeSub?.cancel();
    super.dispose();
  }

  String _time(DateTime? d) {
    if (d == null) return '-';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final order = _order;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text(
          'Detail Transaksi',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: BK.ink),
        ),
      ),
      body: _loading
          ? const LoadingList(count: 3)
          : _error != null
              ? StateView(
                  mascot: MascotPose.error,
                  icon: Icons.wifi_off_rounded,
                  color: BK.crit,
                  title: 'Gagal memuat detail',
                  hint: '$_error',
                  action: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: _load,
                    child: const Text('Coba lagi'),
                  ),
                )
              : order == null
                  ? const StateView(
                      mascot: MascotPose.noResult,
                      icon: Icons.receipt_long_rounded,
                      color: BK.ink3,
                      title: 'Data tidak ditemukan',
                    )
                  : _content(order),
      bottomNavigationBar: (order != null && _isOpen) ? _actionsBar(order) : null,
    );
  }

  Widget _content(PosOrder order) {
    final items = _mergedItems(order.items);
    final hasBalance = order.balanceDue > 0;
    final payChip = _smallChip(
      label: _payLabel(order.paymentStatus),
      color: _paymentColor(order.paymentStatus),
      icon: _paymentIcon(order.paymentStatus),
    );
    final statusChip = _smallChip(
      label: _statusLabel(order.status),
      color: _statusColor(order.status),
      icon: _statusIcon(order.status),
    );

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [
                const Color(0xFFD9E4FF),
                const Color(0xFFF7FAFF),
              ],
            ),
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: const Color(0xFFB8CBFF)),
            boxShadow: [
              BoxShadow(
                color: BK.accent.withValues(alpha: .08),
                blurRadius: 24,
                offset: const Offset(0, 10),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Detail transaksi',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: BK.ink3),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          order.orderNumber,
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: BK.ink),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          _time(order.createdAt),
                          style: const TextStyle(fontSize: 12.5, color: BK.ink3),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: BK.accent.withValues(alpha: .18),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: const Icon(Icons.receipt_long_rounded, color: BK.accent, size: 26),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [statusChip, payChip, _smallChip(
                  label: _methodLabel(order.paymentMethod),
                  color: BK.ink3,
                  icon: Icons.payments_rounded,
                )],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: _summaryStat(
                      label: 'Total',
                      value: 'Rp${rupiah(order.grandTotal)}',
                      accent: BK.ink,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _summaryStat(
                      label: 'Dibayar',
                      value: 'Rp${rupiah(order.paidAmount)}',
                      accent: BK.live,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _summaryStat(
                      label: hasBalance ? 'Sisa tagihan' : 'Selesai',
                      value: hasBalance ? 'Rp${rupiah(order.balanceDue)}' : 'Lunas',
                      accent: hasBalance ? BK.crit : BK.live,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        if (order.isPrepaidSettled && _isOpen) ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: BK.liveSoft,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: BK.live.withValues(alpha: .25)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.only(top: 1),
                  child: Icon(Icons.verified_rounded, color: BK.live, size: 20),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Pembayaran sudah masuk, tapi bon masih terbuka untuk tambah item. Tutup bon setelah selesai.',
                    style: TextStyle(fontSize: 12.8, fontWeight: FontWeight.w700, color: BK.ink2),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (order.attempts.any((a) => a.hasProof)) ...[
          ..._proofSection(order),
          const SizedBox(height: 10),
        ],
        _sectionHeader(
          'Item transaksi',
          subtitle: items.isEmpty ? 'Belum ada item yang bisa ditampilkan' : '${items.length} item unik',
        ),
        const SizedBox(height: 10),
        if (items.isEmpty)
          const StateView(
            mascot: MascotPose.empty,
            icon: Icons.shopping_bag_outlined,
            color: BK.ink3,
            title: 'Item belum tersedia',
            hint: 'Detail item belum dikirim dari server.',
          )
        else
          Container(
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              children: [
                for (int i = 0; i < items.length; i++) ...[
                  _itemRow(items[i], last: i == items.length - 1),
                ],
              ],
            ),
          ),
        const SizedBox(height: 18),
        ..._timelineSection(order),
      ],
    );
  }

  // ---------------- Riwayat / timeline ----------------

  /// Gabungkan item identik (nama + harga satuan) jadi satu kartu — mencegah
  /// dua kartu untuk item sama yang ditambah pada waktu berbeda. Kuantitas dan
  /// subtotal dijumlahkan; waktu paling awal dipertahankan.
  List<PosOrderLine> _mergedItems(List<PosOrderLine> raw) {
    final map = <String, PosOrderLine>{};
    final order = <String>[];
    for (final it in raw) {
      final k = it.mergeKey;
      final ex = map[k];
      if (ex == null) {
        map[k] = it;
        order.add(k);
      } else {
        map[k] = PosOrderLine(
          name: ex.name,
          quantity: ex.quantity + it.quantity,
          unitPrice: ex.unitPrice,
          subtotal: ex.subtotal + it.subtotal,
          category: ex.category,
          createdAt: ex.createdAt,
        );
      }
    }
    return [for (final k in order) map[k]!];
  }

  List<Widget> _timelineSection(PosOrder order) {
    final events = _buildTimeline(order); // urut lama → baru
    if (events.isEmpty) return const [];
    final collapsed = !_timelineExpanded && events.length > _timelineCollapseAfter;
    // Saat diciutkan, tampilkan kejadian terbaru (paling relevan) + tombol untuk
    // membuka kejadian sebelumnya.
    final shown = collapsed ? events.sublist(events.length - _timelineCollapseAfter) : events;
    final hiddenCount = events.length - shown.length;
    return [
      const SizedBox(height: 18),
      _sectionHeader(
        'Riwayat',
        subtitle: 'Jejak status dan aktivitas pesanan',
        trailing: _timelineCount(order),
      ),
      const SizedBox(height: 12),
      if (collapsed)
        _timelineToggle('Lihat $hiddenCount kejadian sebelumnya', Icons.expand_more_rounded,
            () => setState(() => _timelineExpanded = true)),
      for (int i = 0; i < shown.length; i++) _timelineRow(shown[i], last: i == shown.length - 1),
      if (_timelineExpanded && events.length > _timelineCollapseAfter)
        _timelineToggle('Sembunyikan', Icons.expand_less_rounded,
            () => setState(() => _timelineExpanded = false)),
    ];
  }

  Widget _timelineToggle(String label, IconData icon, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
          child: Row(children: [
            Icon(icon, size: 18, color: BK.accent),
            const SizedBox(width: 6),
            Text(label, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: BK.accent)),
          ]),
        ),
      ),
    );
  }

  Widget _timelineRow(_TlEvent e, {required bool last}) {
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Column(children: [
          Container(
            width: 30, height: 30,
            decoration: BoxDecoration(color: e.color.withValues(alpha: .12), shape: BoxShape.circle),
            child: Icon(e.icon, size: 16, color: e.color),
          ),
          if (!last) Expanded(child: Container(width: 2, color: BK.line, margin: const EdgeInsets.symmetric(vertical: 2))),
        ]),
        const SizedBox(width: 12),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: last ? 0 : 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(e.title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
                ),
                Text(_clock(e.time), style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
              ]),
              if (e.subtitle != null) ...[
                const SizedBox(height: 2),
                Text(e.subtitle!, style: const TextStyle(fontSize: 12, color: BK.ink3)),
              ],
            ]),
          ),
        ),
      ]),
    );
  }

  /// Timeline utama: pakai event-log dari backend bila tersedia (akurat —
  /// mencatat tiap bayar termasuk tunai & pembayaran kedua). Untuk order lama
  /// (sebelum fitur event) jatuh ke [_inferTimeline] berbasis timestamp.
  List<_TlEvent> _buildTimeline(PosOrder o) {
    if (o.events.isNotEmpty) {
      final ev = <_TlEvent>[];
      for (final e in o.events) {
        if (e.createdAt == null) continue;
        ev.add(_eventToTl(e));
      }
      ev.sort((a, b) => a.time.compareTo(b.time));
      return ev;
    }
    return _inferTimeline(o);
  }

  _TlEvent _eventToTl(PosOrderEvent e) {
    final amount = e.amount > 0 ? 'Rp${rupiah(e.amount)}' : null;
    final method = _methodLabel(e.methodCode);
    switch (e.type) {
      case 'created':
        return _TlEvent(e.createdAt!, Icons.receipt_long_rounded, BK.ink3, 'Pesanan dibuat', null);
      case 'item_added':
        return _TlEvent(e.createdAt!, Icons.add_shopping_cart_rounded, BK.accent, 'Item ditambahkan',
            e.description.isEmpty ? null : e.description);
      case 'payment':
        final sub = [amount, method == '-' ? null : method].where((x) => x != null).join(' · ');
        return _TlEvent(e.createdAt!, Icons.account_balance_wallet_rounded, BK.live,
            e.description.isEmpty ? 'Pembayaran diterima' : e.description, sub.isEmpty ? null : sub);
      case 'payment_submitted':
        final sub = [amount, method == '-' ? null : method].where((x) => x != null).join(' · ');
        return _TlEvent(e.createdAt!, Icons.hourglass_bottom_rounded, BK.pend,
            'Pembayaran diajukan', sub.isEmpty ? null : sub);
      case 'payment_rejected':
        return _TlEvent(e.createdAt!, Icons.cancel_rounded, BK.crit, 'Pembayaran ditolak', amount);
      case 'closed':
        return _TlEvent(e.createdAt!, Icons.check_circle_rounded, BK.live, 'Bon ditutup', null);
      case 'cancelled':
        return _TlEvent(e.createdAt!, Icons.block_rounded, BK.crit, 'Pesanan dibatalkan', null);
      default:
        return _TlEvent(e.createdAt!, Icons.circle, BK.ink3,
            e.description.isEmpty ? e.type : e.description, amount);
    }
  }

  /// Fallback berbasis timestamp untuk order lama tanpa event-log.
  List<_TlEvent> _inferTimeline(PosOrder o) {
    final ev = <_TlEvent>[];
    final created = o.createdAt;
    if (created != null) {
      ev.add(_TlEvent(created, Icons.receipt_long_rounded, BK.ink3, 'Pesanan dibuat', o.orderNumber));
      // Item yang ditambahkan setelah pesanan dibuat, dikelompokkan per menit.
      final groups = <String, List<PosOrderLine>>{};
      for (final it in o.items) {
        final t = it.createdAt;
        if (t == null || t.difference(created).inSeconds <= 30) continue;
        final key = '${t.year}${t.month}${t.day}${t.hour}${t.minute}';
        (groups[key] ??= []).add(it);
      }
      for (final list in groups.values) {
        final t = list.first.createdAt!;
        final label = list.map((e) => e.quantity > 1 ? '${e.name} ×${e.quantity}' : e.name).join(', ');
        ev.add(_TlEvent(t, Icons.add_shopping_cart_rounded, BK.accent, 'Item ditambahkan', label));
      }
    }
    for (final a in o.attempts) {
      final t = a.createdAt;
      if (t == null) continue;
      ev.add(_TlEvent(t, Icons.account_balance_wallet_rounded, _attemptColor(a.status),
          'Pembayaran ${a.methodLabel}', 'Rp${rupiah(a.amount)} · ${_attemptText(a.status)}'));
    }
    if (o.completedAt != null) {
      final method = _methodLabel(o.paymentMethod);
      ev.add(_TlEvent(o.completedAt!, Icons.check_circle_rounded, BK.live, 'Bon ditutup',
          method == '-' ? null : 'Pembayaran $method'));
    }
    ev.sort((a, b) => a.time.compareTo(b.time));
    return ev;
  }

  Color _attemptColor(String s) {
    switch (s.toLowerCase()) {
      case 'verified':
      case 'approved':
        return BK.live;
      case 'rejected':
        return BK.crit;
      default:
        return BK.pend;
    }
  }

  String _attemptText(String s) {
    switch (s.toLowerCase()) {
      case 'verified':
      case 'approved':
        return 'Terverifikasi';
      case 'rejected':
        return 'Ditolak';
      case 'submitted':
      case 'awaiting_verification':
        return 'Menunggu verifikasi';
      default:
        return s.isEmpty ? '-' : s;
    }
  }

  String _clock(DateTime d) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  // ---------------- Aksi pesanan terbuka ----------------

  Widget _actionsBar(PosOrder order) {
    // Bon prabayar (tagihan sudah lunas tapi masih terbuka): aksi utama adalah
    // menutup bon (/close), bukan membayar lagi — settle manual akan ditolak
    // karena balance sudah 0.
    final prepaid = order.isPrepaidSettled;
    final canCancel = order.canCancel;
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
        decoration: const BoxDecoration(
          color: BK.bg,
          border: Border(top: BorderSide(color: BK.line)),
        ),
        child: Row(children: [
          if (canCancel) ...[
            _SquareAction(
              icon: Icons.delete_outline_rounded,
              tooltip: 'Batalkan',
              danger: true,
              onTap: _acting ? null : () => _cancelOrder(order),
            ),
            const SizedBox(width: 10),
          ],
          // Tablet: tombol lebar berlabel (banyak ruang). HP: ikon saja agar
          // "Bayar & tutup" tak terpotong.
          if (context.isTablet)
            Expanded(
              child: SizedBox(
                height: 52,
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: BK.accent,
                    side: BorderSide(color: BK.accent.withValues(alpha: .35)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  onPressed: _acting ? null : () => _addItems(order),
                  icon: const Icon(Icons.add_rounded, size: 20),
                  label: const Text(
                    'Tambah item',
                    maxLines: 1,
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                  ),
                ),
              ),
            )
          else
            _SquareAction(
              icon: Icons.add_rounded,
              tooltip: 'Tambah item',
              accent: true,
              onTap: _acting ? null : () => _addItems(order),
            ),
          const SizedBox(width: 10),
          Expanded(
            child: SizedBox(
              height: 52,
              child: prepaid
                  ? FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.live,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: _acting ? null : () => _closeBon(order),
                      icon: const Icon(Icons.check_circle_rounded, size: 20),
                      label: const Text('Tutup bon',
                          maxLines: 1, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                    )
                  : FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: _acting ? null : () => _payAndClose(order),
                      icon: const Icon(Icons.point_of_sale_rounded, size: 20),
                      label: const Text('Bayar & tutup',
                          maxLines: 1, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                    ),
            ),
          ),
        ]),
      ),
    );
  }

  Future<void> _closeBon(PosOrder order) async {
    setState(() => _acting = true);
    try {
      await context.read<PosController>().closeOpenOrder(order.id);
      if (!mounted) return;
      // Bon prabayar (sudah lunas) ditutup → tawarkan cetak struk final.
      final r = PosResult(
        orderNumber: order.orderNumber,
        total: order.grandTotal,
        items: order.items,
        paymentMethod: order.paymentMethod,
        createdAt: order.createdAt,
      );
      presentPosSuccess(context, r, onDone: () {
        if (mounted) Navigator.of(context).pop();
      });
    } catch (e) {
      if (mounted) {
        setState(() => _acting = false);
        BkToast.error(context, 'Gagal menutup bon', subtitle: '$e');
      }
    }
  }

  Future<void> _addItems(PosOrder order) async {
    final lines = await showModalBottomSheet<List<CartLine>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => ChangeNotifierProvider<PosController>.value(
        value: context.read<PosController>(),
        child: const _AddItemsSheet(),
      ),
    );
    if (lines == null || lines.isEmpty || !mounted) return;
    setState(() => _acting = true);
    try {
      await context.read<PosController>().addItemsToOrder(order.id, lines);
      if (!mounted) return;
      BkToast.success(context, 'Item ditambahkan');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menambah item', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _payAndClose(PosOrder order) async {
    final ctrl = context.read<PosController>();
    // Pakai sheet pembayaran yang sama dengan kasir (metode terfilter + uang
    // diterima + unggah bukti). orderId diisi → settle order yang sudah ada.
    final billed = order.balanceDue > 0 ? order.balanceDue : order.grandTotal;
    final outcome = await showModalBottomSheet<PosPaymentOutcome>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => ChangeNotifierProvider<PosController>.value(
        value: ctrl,
        child: PosPaymentSheet(total: billed, methods: ctrl.paymentMethods, orderId: order.id),
      ),
    );
    if (outcome == null || !mounted) return;
    if (outcome.keptOpen) {
      // Prabayar: bon tetap terbuka → tetap di layar, segarkan status.
      BkToast.success(context, 'Pembayaran tercatat', subtitle: 'Bon tetap terbuka, item bisa ditambah.');
      await _load();
    } else {
      // Bayar & tutup → momen menang + opsi cetak nota (sama seperti kasir).
      final r = PosResult(
        orderNumber: order.orderNumber,
        total: order.grandTotal,
        cashReceived: outcome.cashReceived,
        items: order.items,
        paymentMethod: outcome.methodLabel.isEmpty ? order.paymentMethod : outcome.methodLabel,
        createdAt: order.createdAt,
      );
      presentPosSuccess(context, r, onDone: () {
        if (mounted) Navigator.of(context).pop();
      });
    }
  }

  Future<void> _cancelOrder(PosOrder order) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Batalkan pesanan?', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        content: const Text('Pesanan terbuka ini akan dibatalkan.', style: TextStyle(fontSize: 13.5, color: BK.ink2)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Tidak')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Batalkan'),
          ),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    setState(() => _acting = true);
    try {
      await context.read<PosController>().cancelOrder(order.id);
      if (!mounted) return;
      BkToast.info(context, 'Pesanan dibatalkan');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() => _acting = false);
        BkToast.error(context, 'Gagal membatalkan', subtitle: '$e');
      }
    }
  }

  /// Section bukti pembayaran — hanya muncul bila ada attempt yang berbukti.
  List<Widget> _proofSection(PosOrder order) {
    final proofs = order.attempts.where((a) => a.hasProof).toList();
    if (proofs.isEmpty) return const [];
    return [
      _sectionHeader('Bukti pembayaran', subtitle: 'Tampilan hanya untuk transaksi yang punya lampiran'),
      const SizedBox(height: 10),
      for (final a in proofs) Padding(padding: const EdgeInsets.only(bottom: 10), child: _proofCard(a)),
    ];
  }

  Widget _proofCard(PosPaymentAttempt a) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  a.methodLabel,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink),
                ),
              ),
              const SizedBox(width: 8),
              _statusPill(a.status),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            children: [
              if (a.amount > 0)
                Text('Rp${rupiah(a.amount)}', style: const TextStyle(fontSize: 12, color: BK.ink3)),
              const Spacer(),
              Text(_time(a.createdAt), style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
            ],
          ),
          const SizedBox(height: 10),
          GestureDetector(
            onTap: () => _viewProof(a.proofUrl),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                height: 170,
                width: double.infinity,
                child: Image.network(
                  a.proofUrl,
                  fit: BoxFit.cover,
                  loadingBuilder: (ctx, child, progress) =>
                      progress == null ? child : const BKSkeleton(width: double.infinity, height: 170, radius: 12),
                  errorBuilder: (ctx, _, _) => Container(
                    color: BK.card2,
                    alignment: Alignment.center,
                    child: const Icon(Icons.broken_image_outlined, color: BK.ink3, size: 28),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Row(children: [
            const Icon(Icons.zoom_in_rounded, size: 15, color: BK.ink3),
            const SizedBox(width: 5),
            const Text('Ketuk untuk perbesar', style: TextStyle(fontSize: 11.5, color: BK.ink3)),
          ]),
          if (a.payerNote.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text('Catatan: ${a.payerNote}', style: const TextStyle(fontSize: 12, color: BK.ink2)),
          ],
        ],
      ),
    );
  }

  Pill _statusPill(String status) {
    switch (status.toLowerCase()) {
      case 'verified':
      case 'approved':
        return Pill.live('Terverifikasi');
      case 'rejected':
        return Pill.crit('Ditolak');
      case 'submitted':
      case 'awaiting_verification':
        return Pill.pend('Menunggu verifikasi');
      default:
        return Pill.mut(status.isEmpty ? '-' : status);
    }
  }

  void _viewProof(String url) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: .9),
      builder: (dctx) => GestureDetector(
        onTap: () => Navigator.of(dctx).pop(),
        child: Stack(
          children: [
            InteractiveViewer(
              minScale: 0.8,
              maxScale: 4,
              child: Center(
                child: Image.network(url, fit: BoxFit.contain,
                    errorBuilder: (ctx, _, _) => const Icon(Icons.broken_image_outlined, color: Colors.white70, size: 40)),
              ),
            ),
            Positioned(
              top: 40, right: 16,
              child: IconButton(
                icon: const Icon(Icons.close_rounded, color: Colors.white, size: 28),
                onPressed: () => Navigator.of(dctx).pop(),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Label status order dalam Bahasa Indonesia (bukan enum backend).
  String _statusLabel(String s) {
    switch (s.toLowerCase()) {
      case 'open':
        return 'Terbuka';
      case 'pending_payment':
        return 'Menunggu pembayaran';
      case 'paid':
        return 'Lunas';
      case 'completed':
        return 'Selesai';
      case 'cancelled':
        return 'Dibatalkan';
      default:
        return s.isEmpty ? '-' : s;
    }
  }

  /// Label status pembayaran dalam Bahasa Indonesia.
  String _payLabel(String s) {
    switch (s.toLowerCase()) {
      case 'settled':
      case 'paid':
        return 'Lunas';
      case 'unpaid':
      case 'pending':
        return 'Belum dibayar';
      case 'partial_paid':
        return 'Dibayar sebagian';
      case 'awaiting_verification':
      case 'submitted':
        return 'Menunggu verifikasi';
      case 'cancelled':
        return 'Dibatalkan';
      case 'failed':
        return 'Gagal';
      case 'expired':
        return 'Kedaluwarsa';
      default:
        return s.isEmpty ? '-' : s;
    }
  }

  /// Label metode bayar yang ramah dibaca.
  String _methodLabel(String m) {
    final k = m.toLowerCase().trim();
    if (k.isEmpty) return '-';
    if (k == 'cash') return 'Tunai';
    if (k.contains('qris') || k.contains('qr')) return 'QRIS';
    if (k.contains('transfer') || k.contains('bank') || k.contains('va')) return 'Transfer bank';
    return m;
  }

  Widget _sectionHeader(String title, {String? subtitle, Widget? trailing}) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: BK.ink)),
              ..._subtitleWidgets(subtitle),
            ],
          ),
        ),
        ..._trailingWidgets(trailing),
      ],
    );
  }

  List<Widget> _subtitleWidgets(String? subtitle) {
    if (subtitle == null) return const [];
    return [
      const SizedBox(height: 2),
      Text(subtitle, style: const TextStyle(fontSize: 12, color: BK.ink3)),
    ];
  }

  List<Widget> _trailingWidgets(Widget? trailing) {
    if (trailing == null) return const [];
    return [trailing];
  }

  Widget _timelineCount(PosOrder order) {
    final count = _buildTimeline(order).length;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(999)),
      child: Text('$count', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: BK.ink3)),
    );
  }

  Widget _smallChip({required String label, required Color color, required IconData icon}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: .24)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color),
          const SizedBox(width: 6),
          Text(label, style: TextStyle(fontSize: 11.8, fontWeight: FontWeight.w800, color: color)),
        ],
      ),
    );
  }

  Widget _summaryStat({required String label, required String value, required Color accent}) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: .08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: accent.withValues(alpha: .22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 11.2, fontWeight: FontWeight.w800, color: BK.ink3)),
          const SizedBox(height: 4),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 13.2, fontWeight: FontWeight.w900, color: accent),
          ),
        ],
      ),
    );
  }

  Widget _itemRow(PosOrderLine item, {required bool last}) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(Icons.local_mall_rounded, size: 18, color: BK.ink3),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      style: const TextStyle(fontSize: 13.8, fontWeight: FontWeight.w800, color: BK.ink),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${item.quantity} × Rp${rupiah(item.unitPrice)}',
                      style: const TextStyle(fontSize: 12, color: BK.ink3),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Text(
                'Rp${rupiah(item.subtotal)}',
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: BK.ink),
              ),
            ],
          ),
        ),
        if (!last) const Divider(height: 1, thickness: 1, color: BK.line),
      ],
    );
  }

  Color _statusColor(String s) {
    switch (s.toLowerCase()) {
      case 'open':
      case 'pending_payment':
        return BK.pend;
      case 'paid':
      case 'completed':
        return BK.live;
      case 'cancelled':
        return BK.crit;
      default:
        return BK.ink3;
    }
  }

  IconData _statusIcon(String s) {
    switch (s.toLowerCase()) {
      case 'open':
        return Icons.schedule_rounded;
      case 'pending_payment':
        return Icons.hourglass_bottom_rounded;
      case 'paid':
      case 'completed':
        return Icons.verified_rounded;
      case 'cancelled':
        return Icons.block_rounded;
      default:
        return Icons.info_outline_rounded;
    }
  }

  Color _paymentColor(String s) {
    switch (s.toLowerCase()) {
      case 'settled':
      case 'paid':
        return BK.live;
      case 'partial_paid':
        return BK.pend;
      case 'failed':
      case 'cancelled':
        return BK.crit;
      default:
        return BK.ink3;
    }
  }

  IconData _paymentIcon(String s) {
    switch (s.toLowerCase()) {
      case 'settled':
      case 'paid':
        return Icons.payments_rounded;
      case 'partial_paid':
        return Icons.price_change_rounded;
      case 'failed':
      case 'cancelled':
        return Icons.error_outline_rounded;
      default:
        return Icons.receipt_long_rounded;
    }
  }
}

/// Tombol aksi sekunder berbentuk kotak (ikon-only) untuk action bar detail.
class _SquareAction extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool danger;
  final bool accent;
  const _SquareAction({required this.icon, required this.tooltip, this.onTap, this.danger = false, this.accent = false});

  @override
  Widget build(BuildContext context) {
    final color = danger
        ? BK.crit
        : accent
            ? BK.accent
            : BK.ink;
    final borderColor = danger
        ? BK.crit.withValues(alpha: .4)
        : accent
            ? BK.accent.withValues(alpha: .35)
            : BK.line;
    return Tooltip(
      message: tooltip,
      child: Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: borderColor),
            ),
            child: Icon(icon, color: onTap == null ? BK.ink3 : color, size: 24),
          ),
        ),
      ),
    );
  }
}

/// Sheet pemilih menu untuk menambah item ke pesanan terbuka. Memakai keranjang
/// lokal sendiri (tidak menyentuh cart kasir utama) lalu mengembalikan pilihan
/// sebagai `List<CartLine>` saat kasir menekan "Tambahkan".
class _AddItemsSheet extends StatefulWidget {
  const _AddItemsSheet();

  @override
  State<_AddItemsSheet> createState() => _AddItemsSheetState();
}

class _AddItemsSheetState extends State<_AddItemsSheet> {
  final Map<String, CartLine> _picked = {};
  String _query = '';
  bool _loadingMenu = true;
  Object? _menuError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _ensureMenu());
  }

  int get _count => _picked.values.fold(0, (a, l) => a + l.qty);
  int get _total => _picked.values.fold(0, (a, l) => a + l.subtotal);

  Future<void> _ensureMenu() async {
    final ctrl = context.read<PosController>();
    if (ctrl.menu.hasData) {
      if (mounted) setState(() => _loadingMenu = false);
      return;
    }
    try {
      await ctrl.load(silent: false);
      if (mounted) {
        setState(() {
          _loadingMenu = false;
          _menuError = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadingMenu = false;
          _menuError = e;
        });
      }
    }
  }

  void _inc(MenuItem m) => setState(() {
        _picked.update(m.id, (l) { l.qty++; return l; }, ifAbsent: () => CartLine(m));
      });

  void _dec(MenuItem m) => setState(() {
        final l = _picked[m.id];
        if (l == null) return;
        if (l.qty <= 1) {
          _picked.remove(m.id);
        } else {
          l.qty--;
        }
      });

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PosController>();
    final q = _query.trim().toLowerCase();
    final menu = (ctrl.menu.data ?? const <MenuItem>[])
        .where((m) => q.isEmpty || m.name.toLowerCase().contains(q) || m.category.toLowerCase().contains(q))
        .toList();
    final viewInsets = MediaQuery.of(context).viewInsets.bottom;

    return DraggableScrollableSheet(
      initialChildSize: 0.85,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (context, scrollCtrl) => Container(
        decoration: const BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40, height: 4,
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
            ),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 12, 16, 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text('Tambah item', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: BK.ink)),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v),
                decoration: InputDecoration(
                  hintText: 'Cari menu…',
                  prefixIcon: const Icon(Icons.search_rounded, color: BK.ink3, size: 20),
                  filled: true,
                  fillColor: BK.card2,
                  contentPadding: const EdgeInsets.symmetric(vertical: 4),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                ),
              ),
            ),
            Expanded(
              child: _loadingMenu
                  ? const Center(child: CircularProgressIndicator())
                  : _menuError != null
                      ? StateView(
                          mascot: MascotPose.error,
                          icon: Icons.wifi_off_rounded,
                          color: BK.crit,
                          title: 'Gagal memuat menu',
                          hint: '$_menuError',
                        )
                      : menu.isEmpty
                          ? const StateView(
                              mascot: MascotPose.noResult,
                              icon: Icons.restaurant_menu_rounded,
                              color: BK.ink3,
                              title: 'Tidak ada menu',
                              hint: 'Coba kata kunci lain.',
                            )
                          : ListView.separated(
                              controller: scrollCtrl,
                              padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                              itemCount: menu.length,
                              separatorBuilder: (_, _) => const SizedBox(height: 8),
                              itemBuilder: (_, i) => _row(menu[i]),
                            ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: EdgeInsets.fromLTRB(16, 6, 16, 12 + viewInsets),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                    onPressed: _count == 0 ? null : () => Navigator.of(context).pop(_picked.values.toList()),
                    child: Text(
                      _count == 0 ? 'Pilih item' : 'Tambahkan $_count item · Rp${rupiah(_total)}',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(MenuItem m) {
    final qty = _picked[m.id]?.qty ?? 0;
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(m.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
            const SizedBox(height: 3),
            Text('Rp${rupiah(m.price)}', style: const TextStyle(fontSize: 12, color: BK.ink3)),
          ]),
        ),
        const SizedBox(width: 8),
        if (qty == 0)
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accentSoft,
              foregroundColor: BK.accent,
              elevation: 0,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            ),
            onPressed: () => _inc(m),
            child: const Text('Tambah', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
          )
        else
          Row(children: [
            _qtyBtn(Icons.remove, () => _dec(m)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Text('$qty', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14, color: BK.ink)),
            ),
            _qtyBtn(Icons.add, () => _inc(m)),
          ]),
      ]),
    );
  }

  Widget _qtyBtn(IconData i, VoidCallback onTap) => Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(9),
          child: Container(
            width: 30, height: 30,
            decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(9)),
            child: Icon(i, color: Colors.white, size: 16),
          ),
        ),
      );
}
