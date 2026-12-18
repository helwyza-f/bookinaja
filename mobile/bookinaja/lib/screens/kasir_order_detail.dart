import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';

import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../ui/stat_list_card.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/center_dialog.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/qty_input_sheet.dart';
import '../ui/option_picker_sheet.dart';
import '../ui/delete_txn_dialog.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../ui/receipt_actions.dart';
import '../ui/responsive.dart';
import '../widgets/pos_promo_picker.dart';
import '../widgets/order_refund_sheet.dart';
import '../ui/detail_kit.dart';
import 'pos_payment_sheet.dart';
import '../ui/mascot.dart';
import '../widgets/catalog_tile.dart';
import '../widgets/qris_claim_sheet.dart';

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
  bool _verifyBusy = false;
  bool _acting = false;
  // Mode Ubah daftar item bon terbuka (kontrol −/+ & opsi tampil).
  bool _editingItems = false;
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
      final o = await context.read<PosController>().fetchOrderDetail(
        widget.orderId,
      );
      if (mounted)
        setState(() {
          _order = o;
          _error = null;
        });
    } catch (_) {
      // Abaikan error saat silent reload, biarkan pengguna melihat state terakhir
    }
  }

  // Pelanggan lapor sudah bayar QRIS tapi belum terdeteksi → kasir cek bukti /
  // mutasi lalu catat klaim (pesanan belum lunas sebelum itu).
  Widget _qrisReportBanner(PosOrder order, PosPaymentAttempt a) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7E6),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFFCD9A0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Pelanggan lapor sudah bayar QRIS',
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 4),
          Text(
            'Belum terdeteksi otomatis. Tagihan Rp${rupiah(a.amount)}'
            '${a.payAmount > 0 && a.payAmount != a.amount ? ' · di HP pelanggan Rp${rupiah(a.payAmount)} (termasuk kode unik)' : ''}'
            '. Cek bukti di HP pelanggan, lalu catat bila benar berhasil.',
            style: const TextStyle(fontSize: 12.5, height: 1.4),
          ),
          const SizedBox(height: 10),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFF59E0B)),
            onPressed: () async {
              final ok = await showQrisClaimSheet(context,
                  payAmount: a.payAmount > 0 ? a.payAmount : a.amount,
                  billAmount: a.amount,
                  submit: (path, note) => context
                      .read<PosController>()
                      .claimQris(order.id, path, note));
              if (ok && mounted) await _load();
            },
            child: const Text('Catat sudah bayar'),
          ),
        ],
      ),
    );
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final o = await context.read<PosController>().fetchOrderDetail(
        widget.orderId,
      );
      if (mounted)
        setState(() {
          _order = o;
          _loading = false;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          _error = e;
          _loading = false;
        });
    }
  }

  /// Order masih terbuka (bon berjalan) → boleh tambah item / bayar-tutup.
  /// 'paid' = lunas lewat QRIS/webhook tapi belum ditutup (belum diantar).
  bool get _isOpen {
    final s = _order?.status.toLowerCase() ?? '';
    return s == 'open' || s == 'pending_payment' || s == 'paid';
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
        // Selaras dgn detail booking: judul = kode transaksi, gaya titleSm.
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text(
          order?.orderNumber ?? 'Detail transaksi',
          style: BKText.titleSm,
        ),
        actions: [
          // Bon terbuka: cetak / kirim TAGIHAN (status "Belum dibayar"/"Belum
          // lunas") - mis. diminta pelanggan sebelum bayar.
          if (order != null && _isOpen) ...[
            IconButton(
              tooltip: 'Cetak tagihan',
              onPressed: _acting ? null : () => _reprint(order),
              icon: const Icon(Icons.print_outlined),
            ),
            IconButton(
              tooltip: 'Kirim tagihan via WA',
              onPressed: _acting ? null : () => _shareWa(order),
              icon: const Icon(Icons.chat_outlined),
            ),
          ],
          // Aksi destruktif (hapus dari laporan) disembunyikan di menu titik-3 -
          // jarang dipakai & tak perlu dominan. Hanya order terminal + izin.
          if (order != null && (_canDeleteOrder(order) || _canRefund(order)))
            PopupMenuButton<String>(
              icon: const Icon(Icons.more_vert_rounded),
              onSelected: (v) {
                if (v == 'delete') _confirmDeleteOrder(order);
                if (v == 'refund') {
                  _refund(
                    order,
                    amount: order.cancelledWithFunds ? order.paidAmount : null,
                    reason: order.cancelledWithFunds
                        ? 'Dibayar setelah pesanan dibatalkan'
                        : null,
                  );
                }
                if (v == 'refund_cancel') _refund(order, cancel: true);
              },
              itemBuilder: (_) => [
                if (_canRefund(order)) ...[
                  PopupMenuItem(
                    value: 'refund',
                    enabled: !_acting,
                    child: Row(
                      children: [
                        const Icon(
                          Icons.undo_rounded,
                          size: 18,
                          color: BK.ink2,
                        ),
                        const SizedBox(width: 10),
                        Text(
                          order.cancelledWithFunds
                              ? 'Kembalikan dana'
                              : order.overpaid > 0
                              ? 'Kembalikan kelebihan bayar'
                              : 'Refund sebagian',
                        ),
                      ],
                    ),
                  ),
                  if (!order.cancelledWithFunds)
                    PopupMenuItem(
                      value: 'refund_cancel',
                      enabled: !_acting,
                      child: Row(
                        children: const [
                          Icon(Icons.block_rounded, size: 18, color: BK.crit),
                          SizedBox(width: 10),
                          Text(
                            'Batalkan & refund',
                            style: TextStyle(color: BK.crit),
                          ),
                        ],
                      ),
                    ),
                ],
                if (_canDeleteOrder(order))
                  PopupMenuItem(
                    value: 'delete',
                    enabled: !_acting,
                    child: Row(
                      children: const [
                        Icon(Icons.delete_outline, size: 18, color: BK.crit),
                        SizedBox(width: 10),
                        Text(
                          'Hapus dari laporan',
                          style: TextStyle(color: BK.crit),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
        ],
      ),
      body: _tabletCenter(
        context,
        _loading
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
      ),
      bottomNavigationBar: order == null
          ? null
          : _isOpen
          ? _tabletBottomCenter(context, _actionsBar(order))
          : _tabletBottomCenter(context, _printCta(order)),
    );
  }

  /// CTA cetak nota di bawah untuk order yang sudah ditutup/terminal - reprint
  /// bila auto-print gagal. Order terbuka memakai _actionsBar (bayar/tambah).
  Widget _printCta(PosOrder order) => SafeArea(
    top: false,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      // Dua tombol Expanded berbagi lebar rata + label satu baris (ellipsis)
      // & padding dalam kecil → tak meluber di HP sempit (dulu Row(center)
      // dgn lebar intrinsik + padding 28/22 overflow ~9px). Tablet di-cap
      // 720 oleh _tabletBottomCenter di pemanggil.
      child: Row(
        children: [
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.accent,
                backgroundColor: BK.card,
                side: const BorderSide(color: BK.accent, width: 1.3),
                minimumSize: const Size(0, 48),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
              ),
              onPressed: _acting ? null : () => _reprint(order),
              icon: const Icon(Icons.print_outlined, size: 18),
              label: Text(
                'Cetak nota',
                maxLines: 1,
                softWrap: false,
                overflow: TextOverflow.ellipsis,
                style: BKText.titleSm.copyWith(color: BK.accent),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: BK.live,
                foregroundColor: Colors.white,
                elevation: 0,
                minimumSize: const Size(0, 48),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
              ),
              onPressed: _acting ? null : () => _shareWa(order),
              icon: const Icon(
                Icons.chat_rounded,
                size: 18,
                color: Colors.white,
              ),
              label: Text(
                'Kirim WA',
                maxLines: 1,
                softWrap: false,
                overflow: TextOverflow.ellipsis,
                style: BKText.titleSm.copyWith(color: Colors.white),
              ),
            ),
          ),
        ],
      ),
    ),
  );

  bool _canDeleteOrder(PosOrder order) {
    final s = order.status.toLowerCase();
    final terminal = s == 'completed' || s == 'closed' || s == 'cancelled';
    return terminal && context.read<AuthController>().can(Perm.ordersDelete);
  }

  // Pusatkan & batasi lebar KONTEN body di tablet (720) - konsisten dgn detail
  // booking. crossStretch membatasi tinggi ListView agar bisa di-scroll.
  Widget _tabletCenter(BuildContext context, Widget child) {
    if (!context.isTablet) return child;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Spacer(),
        SizedBox(width: 720, child: child),
        const Spacer(),
      ],
    );
  }

  // Pusatkan bottom bar di tablet tanpa Expanded/stretch - di slot
  // bottomNavigationBar, Row+Spacer bikin tinggi bar melar & menghimpit body.
  // Center(heightFactor: 1) menyusut ke tinggi bar, hanya batasi lebar 720.
  Widget _tabletBottomCenter(BuildContext context, Widget child) {
    if (!context.isTablet) return child;
    return Center(heightFactor: 1, child: SizedBox(width: 720, child: child));
  }

  Widget _content(PosOrder order) {
    final items = _mergedItems(order.items);
    final hasBalance = order.balanceDue > 0;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        // Hero seragam (kit) - chip status berkode-warna, judul = no. order.
        DetailHero(
          title: order.orderNumber,
          subtitle: _time(order.createdAt),
          chips: [
            DetailHeroChip(
              _statusLabel(order.status),
              dot: _statusColor(order.status),
            ),
            // Pesanan batal tak punya tagihan → chip bayar & metode disembunyikan.
            if (order.status.toLowerCase() != 'cancelled') ...[
              // Status order "paid" berlabel sama dgn status bayar → jangan tampil dobel.
              if (_payLabel(order.paymentStatus) != _statusLabel(order.status))
                DetailHeroChip(
                  _payLabel(order.paymentStatus),
                  dot: _paymentColor(order.paymentStatus),
                ),
              DetailHeroChip(
                _methodLabel(order.paymentMethod, order.paymentMethodLabel),
                icon: Icons.payments_rounded,
              ),
            ],
          ],
        ),
        const SizedBox(height: 14),
        StatListCard([
          StatRow('Total', 'Rp${rupiah(order.grandTotal)}'),
          StatRow(
            'Dibayar',
            'Rp${rupiah(order.paidAmount)}',
            valueColor: order.paidAmount > 0 ? BK.live : null,
          ),
          if (order.refundedAmount > 0)
            StatRow(
              'Dikembalikan',
              'Rp${rupiah(order.refundedAmount)}',
              valueColor: BK.pend,
            ),
          if (order.overpaid > 0 && order.status.toLowerCase() != 'cancelled')
            StatRow(
              'Kelebihan bayar',
              'Rp${rupiah(order.overpaid)}',
              valueColor: BK.crit,
            ),
          order.status.toLowerCase() == 'cancelled'
              ? StatRow(
                  'Status',
                  order.paidAmount > 0
                      ? 'Dibatalkan · perlu refund'
                      : 'Dibatalkan',
                  valueColor: BK.crit,
                )
              : hasBalance
              ? StatRow(
                  'Sisa',
                  'Rp${rupiah(order.balanceDue)}',
                  valueColor: BK.pend,
                )
              : const StatRow('Status', 'Lunas', valueColor: BK.live),
        ]),
        // Subtotal sebelum potongan - tanpa baris ini Total tampak tak cocok
        // dengan jumlah harga item saat ada promo/aturan harga.
        if (order.items.isNotEmpty &&
            (order.discountAmount > 0 ||
                order.ruleDiscount != 0 ||
                order.loyaltyPointsUsed > 0)) ...[
          const SizedBox(height: 10),
          BKCard(
            child: Row(
              children: [
                const Expanded(child: Text('Subtotal', style: BKText.bodyMdN)),
                Text(
                  'Rp${rupiah(order.items.fold<int>(0, (a, l) => a + l.subtotal))}',
                  style: BKText.bodyMd,
                ),
              ],
            ),
          ),
        ],
        if (order.ruleDiscount != 0 && order.ruleNames.isNotEmpty) ...[
          const SizedBox(height: 10),
          BKCard(
            child: Row(
              children: [
                Expanded(child: Text(order.ruleNames, style: BKText.bodyMdN)),
                Text(
                  '${order.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(order.ruleDiscount.abs())}',
                  style: BKText.bodyMd.copyWith(
                    color: order.ruleDiscount < 0 ? BK.live : BK.ink,
                  ),
                ),
              ],
            ),
          ),
        ],
        ..._promoSection(order),
        const SizedBox(height: 14),
        ..._orderContext(order),
        if (order.isPrepaidSettled && _isOpen) ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: BK.liveSoft,
              borderRadius: BorderRadius.circular(BK.radius),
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
                    style: TextStyle(
                      fontSize: 12.8,
                      fontWeight: FontWeight.w700,
                      color: BK.ink2,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (order.paymentStatus != 'paid' &&
            order.attempts.any((a) => a.needsReportCheck)) ...[
          _qrisReportBanner(order,
              order.attempts.firstWhere((a) => a.needsReportCheck)),
          const SizedBox(height: 10),
        ],
        if (order.attempts.any((a) => a.hasProof || a.isPending)) ...[
          ..._proofSection(order),
          const SizedBox(height: 10),
        ],
        _sectionHeader(
          'Item transaksi',
          subtitle: items.isEmpty
              ? 'Belum ada item yang bisa ditampilkan'
              : '${items.length} item unik',
          trailing: items.any(_canEditItem)
              ? TextButton.icon(
                  onPressed: () =>
                      setState(() => _editingItems = !_editingItems),
                  icon: Icon(
                    _editingItems ? Icons.check_rounded : Icons.edit_outlined,
                    size: 16,
                  ),
                  label: Text(_editingItems ? 'Selesai' : 'Ubah'),
                )
              : null,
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
              borderRadius: BorderRadius.circular(BK.r20),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              children: [
                for (int i = 0; i < items.length; i++) ...[
                  _itemRow(items[i], last: i == items.length - 1, order: order),
                ],
              ],
            ),
          ),
        const SizedBox(height: 18),
        ..._timelineSection(order),
      ],
    );
  }

  /// Bagian promo: bila terpasang → tampil kode + potongan + tombol lepas;
  /// bila order masih bisa dibayar → tombol "Pakai promo".
  List<Widget> _promoSection(PosOrder order) {
    final settled = order.paymentStatus.toLowerCase() == 'settled';
    if (order.promoCode.isNotEmpty) {
      return [
        const SizedBox(height: 10),
        BKCard(
          child: Row(
            children: [
              const Icon(Icons.local_offer_rounded, size: 18, color: BK.live),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  order.promoName.isNotEmpty
                      ? order.promoName
                      : 'Promo ${order.promoCode}',
                  style: BKText.bodyMd,
                ),
              ),
              Text(
                '− Rp${rupiah(order.discountAmount)}',
                style: BKText.bodyMd.copyWith(color: BK.live),
              ),
              if (_isOpen && !settled) ...[
                const SizedBox(width: 6),
                InkWell(
                  onTap: _acting ? null : () => _removePromo(order),
                  child: const Padding(
                    padding: EdgeInsets.all(4),
                    child: Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                  ),
                ),
              ],
            ],
          ),
        ),
      ];
    }
    if (_isOpen && !settled) {
      return [
        const SizedBox(height: 10),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: BK.accent,
            side: const BorderSide(color: BK.line),
            padding: const EdgeInsets.symmetric(vertical: 12),
          ),
          onPressed: _acting ? null : () => _openPromoSheet(order),
          icon: const Icon(Icons.local_offer_outlined, size: 17),
          label: const Text(
            'Pakai promo',
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
        ),
      ];
    }
    return const [];
  }

  Future<void> _openPromoSheet(PosOrder order) async {
    final pos = context.read<PosController>();
    final blocked = order.loyaltyPointsUsed > 0
        ? 'Tukar poin sedang dipakai, lepas poin dulu untuk memakai promo.'
        : null;
    final applied = await showAdaptiveSheet<bool>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (sheetCtx) => PosPromoPicker(
        blockedReason: blocked,
        // Belum ada promo terpasang di sini → total tagihan ≈ subtotal efektif.
        load: () =>
            pos.availablePromos(order.grandTotal + order.discountAmount),
        onApply: (code) async {
          try {
            await pos.applyPromo(order.id, code);
            return null;
          } catch (e) {
            return '$e'.replaceFirst('Exception: ', '');
          }
        },
      ),
    );
    if (applied != true || !mounted) return;
    BkToast.success(context, 'Promo diterapkan');
    await _load();
  }

  Future<void> _removePromo(PosOrder order) async {
    setState(() => _acting = true);
    try {
      await context.read<PosController>().removePromo(order.id);
      if (mounted) BkToast.info(context, 'Promo dilepas');
      await _load();
    } catch (e) {
      if (mounted)
        BkToast.error(context, 'Gagal melepas promo', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _confirmDeleteOrder(PosOrder order) async {
    final reason = await showDeleteTxnDialog(context, label: 'order');
    if (reason == null || !mounted) return;
    setState(() => _acting = true);
    // Order dihapus dianggap TAK PERNAH masuk kas: "penjualan tunai" / "kas
    // seharusnya" kini dihitung server dari order HIDUP saja (deleted_at IS
    // NULL), jadi menghapus otomatis mengeluarkannya dari rekonsiliasi laci -
    // tanpa perlu ledger pembalik (yang justru akan dobel-kurang). Lihat
    // backend cash.SessionCashReceipts.
    try {
      await context.read<PosController>().deleteOrder(order.id, reason: reason);
      if (!mounted) return;
      BkToast.success(context, 'Order dihapus dari laporan');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() => _acting = false);
        BkToast.error(context, 'Gagal menghapus', subtitle: '$e');
      }
    }
  }

  // ---------------- Riwayat / timeline ----------------

  /// Gabungkan item identik (nama + harga satuan) jadi satu kartu - mencegah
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
          options: ex.options,
          ids: [...ex.ids, ...it.ids],
          rowQtys: [...ex.rowQtys, ...it.rowQtys],
          fnbItemId: ex.fnbItemId,
          choiceIds: ex.choiceIds,
        );
      }
    }
    return [for (final k in order) map[k]!];
  }

  List<Widget> _timelineSection(PosOrder order) {
    final events = _buildTimeline(order); // urut lama → baru
    if (events.isEmpty) return const [];
    return [
      const SizedBox(height: 18),
      _sectionHeader(
        'Riwayat',
        subtitle: 'Jejak status dan aktivitas pesanan',
        trailing: _timelineCount(order),
      ),
      const SizedBox(height: 12),
      DetailTimeline(
        collapseAfter: _timelineCollapseAfter,
        entries: [
          for (final e in events)
            DetailTimelineEntry(
              icon: e.icon,
              color: e.color,
              title: e.title,
              subtitle: e.subtitle,
              time: _clock(e.time),
            ),
        ],
      ),
    ];
  }

  /// Timeline utama: pakai event-log dari backend bila tersedia (akurat -
  /// mencatat tiap bayar termasuk tunai & pembayaran kedua). Untuk order lama
  /// (sebelum fitur event) jatuh ke [_inferTimeline] berbasis timestamp.
  List<_TlEvent> _buildTimeline(PosOrder o) {
    if (o.events.isNotEmpty) {
      final ev = <_TlEvent>[];
      for (final e in o.events) {
        if (e.createdAt == null) continue;
        ev.add(_eventToTl(e, o));
      }
      ev.sort((a, b) => a.time.compareTo(b.time));
      return ev;
    }
    return _inferTimeline(o);
  }

  /// Event + pelaku ("oleh nama staf/customer") di subjudul.
  _TlEvent _eventToTl(PosOrderEvent e, PosOrder o) {
    final base = _eventToTlBase(e);
    var who = e.actorName.trim().isNotEmpty
        ? e.actorName.trim()
        : e.actorType == 'customer'
        ? (o.customerName.trim().isNotEmpty
              ? o.customerName.trim()
              : 'Customer')
        : '';
    // Event "dibuat" sering tanpa pelaku (pesan sendiri / data lama) →
    // turunkan dari pesanan: staf pembuat (kasir) atau nama pemesan.
    if (who.isEmpty && e.type == 'created') {
      if (o.channel == 'kasir' && o.createdByName.trim().isNotEmpty) {
        who = o.createdByName.trim();
      } else if (o.customerName.trim().isNotEmpty) {
        who = o.customerName.trim();
      } else if (o.channel != 'kasir') {
        who = 'Customer';
      }
    }
    if (who.isEmpty) return base;
    final sub = [
      base.subtitle,
      'oleh $who',
    ].where((x) => x != null && x.isNotEmpty).join(' · ');
    return _TlEvent(base.time, base.icon, base.color, base.title, sub);
  }

  _TlEvent _eventToTlBase(PosOrderEvent e) {
    final amount = e.amount > 0 ? 'Rp${rupiah(e.amount)}' : null;
    final method = _methodLabel(e.methodCode);
    switch (e.type) {
      case 'created':
        return _TlEvent(
          e.createdAt!,
          Icons.receipt_long_rounded,
          BK.ink3,
          'Pesanan dibuat',
          null,
        );
      case 'item_added':
        return _TlEvent(
          e.createdAt!,
          Icons.add_shopping_cart_rounded,
          BK.accent,
          'Item ditambahkan',
          e.description.isEmpty ? null : e.description,
        );
      case 'item_updated':
        return _TlEvent(
          e.createdAt!,
          Icons.edit_note_rounded,
          BK.pend,
          'Item diubah',
          e.description.isEmpty ? null : e.description,
        );
      case 'item_removed':
        return _TlEvent(
          e.createdAt!,
          Icons.remove_shopping_cart_rounded,
          BK.crit,
          'Item dihapus',
          e.description.isEmpty ? null : e.description,
        );
      case 'payment':
        final sub = [
          amount,
          method == '-' ? null : method,
        ].where((x) => x != null).join(' · ');
        return _TlEvent(
          e.createdAt!,
          Icons.account_balance_wallet_rounded,
          BK.live,
          e.description.isEmpty ? 'Pembayaran diterima' : e.description,
          sub.isEmpty ? null : sub,
        );
      case 'payment_submitted':
        final sub = [
          amount,
          method == '-' ? null : method,
        ].where((x) => x != null).join(' · ');
        return _TlEvent(
          e.createdAt!,
          Icons.hourglass_bottom_rounded,
          BK.pend,
          'Pembayaran diajukan',
          sub.isEmpty ? null : sub,
        );
      case 'payment_rejected':
        return _TlEvent(
          e.createdAt!,
          Icons.cancel_rounded,
          BK.crit,
          'Pembayaran ditolak',
          amount,
        );
      case 'closed':
        return _TlEvent(
          e.createdAt!,
          Icons.check_circle_rounded,
          BK.live,
          'Bon ditutup',
          null,
        );
      case 'cancelled':
        return _TlEvent(
          e.createdAt!,
          Icons.block_rounded,
          BK.crit,
          'Pesanan dibatalkan',
          null,
        );
      case 'refunded':
        return _TlEvent(
          e.createdAt!,
          Icons.undo_rounded,
          BK.pend,
          'Refund ${amount ?? ''}'.trim(),
          e.description.isEmpty
              ? null
              : e.description.replaceFirst(RegExp(r'^Refund Rp[\d.]+ '), ''),
        );
      default:
        return _TlEvent(
          e.createdAt!,
          Icons.circle,
          BK.ink3,
          e.description.isEmpty ? e.type : e.description,
          amount,
        );
    }
  }

  /// Fallback berbasis timestamp untuk order lama tanpa event-log.
  List<_TlEvent> _inferTimeline(PosOrder o) {
    final ev = <_TlEvent>[];
    final created = o.createdAt;
    if (created != null) {
      ev.add(
        _TlEvent(
          created,
          Icons.receipt_long_rounded,
          BK.ink3,
          'Pesanan dibuat',
          o.orderNumber,
        ),
      );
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
        final label = list
            .map((e) => e.quantity > 1 ? '${e.name} ×${e.quantity}' : e.name)
            .join(', ');
        ev.add(
          _TlEvent(
            t,
            Icons.add_shopping_cart_rounded,
            BK.accent,
            'Item ditambahkan',
            label,
          ),
        );
      }
    }
    for (final a in o.attempts) {
      final t = a.createdAt;
      if (t == null) continue;
      ev.add(
        _TlEvent(
          t,
          Icons.account_balance_wallet_rounded,
          _attemptColor(a.status),
          'Pembayaran ${a.methodLabel}',
          'Rp${rupiah(a.amount)} · ${_attemptText(a.status)}',
        ),
      );
    }
    if (o.completedAt != null) {
      final method = _methodLabel(o.paymentMethod, o.paymentMethodLabel);
      ev.add(
        _TlEvent(
          o.completedAt!,
          Icons.check_circle_rounded,
          BK.live,
          'Bon ditutup',
          method == '-' ? null : 'Pembayaran $method',
        ),
      );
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
    // menutup bon (/close), bukan membayar lagi - settle manual akan ditolak
    // karena balance sudah 0.
    final prepaid = order.isPrepaidSettled;
    // Sudah ada pembayaran → batal wajib lewat refund (uang dikembalikan tercatat).
    final paidCancel =
        !order.canCancel && _canRefund(order) && !order.cancelledWithFunds;
    final canCancel = order.canCancel || paidCancel;
    return StickyActionBar(
      children: [
        if (canCancel) ...[
          _SquareAction(
            icon: Icons.delete_outline_rounded,
            tooltip: paidCancel ? 'Batalkan & refund' : 'Batalkan',
            danger: true,
            onTap: _acting
                ? null
                : () => paidCancel
                      ? _refund(order, cancel: true)
                      : _cancelOrder(order),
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
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(BK.r16),
                  ),
                ),
                onPressed: _acting ? null : () => _addItems(order),
                icon: const Icon(Icons.add_rounded, size: 20),
                label: Text(
                  'Tambah item',
                  maxLines: 1,
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800),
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
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(BK.r16),
                      ),
                    ),
                    onPressed: _acting ? null : () => _closeBon(order),
                    icon: const Icon(Icons.check_circle_rounded, size: 20),
                    label: Text(
                      // Self-order lunas: tutup bon = pesanan diserahkan.
                      order.isSelfOrder
                          ? (order.tableLabel.trim().isNotEmpty
                                ? 'Sudah diantar'
                                : 'Sudah diambil')
                          : 'Tutup bon',
                      maxLines: 1,
                      style: BKText.titleSm.copyWith(
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                  )
                : FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(BK.r16),
                      ),
                    ),
                    onPressed: _acting ? null : () => _payAndClose(order),
                    icon: const Icon(Icons.point_of_sale_rounded, size: 20),
                    label: Text(
                      'Bayar & tutup',
                      maxLines: 1,
                      style: BKText.titleSm.copyWith(
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                  ),
          ),
        ),
      ],
    );
  }

  /// Cetak ulang nota dari detail transaksi. Bangun PosResult dari order yang
  /// sudah termuat (pola sama dgn _closeBon) lalu pakai jalur cetak manual yang
  /// memberi umpan balik jelas bila printer belum terhubung.
  Future<void> _reprint(PosOrder order) async {
    final r = PosResult.fromOrder(
      order,
      paymentMethod: order.paymentMethodDisplay,
    );
    await printReceiptManual(context, r);
  }

  /// Bagikan nota transaksi via WhatsApp (pilih kontak sendiri; teks/gambar).
  Future<void> _shareWa(PosOrder order) async {
    final r = PosResult.fromOrder(
      order,
      paymentMethod: order.paymentMethodDisplay,
    );
    await sharePosReceiptWa(context, r);
  }

  Future<void> _closeBon(PosOrder order) async {
    setState(() => _acting = true);
    try {
      await context.read<PosController>().closeOpenOrder(order.id);
      if (!mounted) return;
      // Bon prabayar (sudah lunas) ditutup → tawarkan cetak struk final.
      final r = PosResult.fromOrder(
        order,
        paymentMethod: order.paymentMethodDisplay,
      );
      presentPosSuccess(
        context,
        r,
        onDone: () {
          if (mounted) Navigator.of(context).pop();
        },
      );
    } catch (e) {
      if (mounted) {
        setState(() => _acting = false);
        BkToast.error(context, 'Gagal menutup bon', subtitle: '$e');
      }
    }
  }

  Future<void> _addItems(PosOrder order) async {
    final lines = await showAdaptiveSheet<List<CartLine>>(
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
      if (mounted)
        BkToast.error(context, 'Gagal menambah item', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _payAndClose(PosOrder order) async {
    final ctrl = context.read<PosController>();
    // Detail Transaksi bisa dibuka tanpa melewati layar kasir (mis. dari
    // Aktivitas) → metode bayar mungkin belum termuat. Muat dulu agar metode
    // manual (QRIS/transfer) ikut tampil, bukan hanya Tunai.
    await ctrl.ensurePaymentMethods();
    if (!mounted) return;
    // Pakai sheet pembayaran yang sama dengan kasir (metode terfilter + uang
    // diterima + unggah bukti). orderId diisi → settle order yang sudah ada.
    final billed = order.balanceDue > 0 ? order.balanceDue : order.grandTotal;
    final outcome = await showAdaptiveSheet<PosPaymentOutcome>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (_) => ChangeNotifierProvider<PosController>.value(
        value: ctrl,
        child: PosPaymentSheet(
          total: billed,
          methods: ctrl.paymentMethods,
          orderId: order.id,
          hasTable: order.tableLabel.trim().isNotEmpty,
        ),
      ),
    );
    if (outcome == null || !mounted) return;
    if (outcome.keptOpen) {
      // Prabayar: bon tetap terbuka → tetap di layar, segarkan status.
      BkToast.success(
        context,
        'Pembayaran tercatat',
        subtitle: 'Bon tetap terbuka, item bisa ditambah.',
      );
      await _load();
    } else {
      // Bayar & tutup → momen menang + opsi cetak nota (sama seperti kasir).
      // Muat ulang order: `order` masih snapshot SEBELUM bayar → nota akan
      // tercetak "Belum dibayar". Fallback snapshot bila gagal.
      final fresh = await ctrl.fetchOrder(order.id).catchError((_) => order);
      if (!mounted) return;
      final r = PosResult.fromOrder(
        fresh,
        cashReceived: outcome.cashReceived,
        paymentMethod: outcome.methodLabel.isEmpty
            ? order.paymentMethodDisplay
            : outcome.methodLabel,
      );
      presentPosSuccess(
        context,
        r,
        onDone: () {
          if (mounted) Navigator.of(context).pop();
        },
      );
    }
  }

  bool _canRefund(PosOrder order) =>
      order.canRefund && context.read<AuthController>().can(Perm.ordersCancel);

  Future<void> _refund(
    PosOrder order, {
    bool cancel = false,
    int? amount,
    String? reason,
  }) async {
    final ok = await showOrderRefundSheet(
      context,
      order,
      cancel: cancel,
      amount: amount,
      reason: reason,
    );
    if (!ok || !mounted) return;
    if (cancel) {
      Navigator.of(context).pop();
    } else {
      await _load();
    }
  }

  Future<void> _cancelOrder(PosOrder order) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Batalkan pesanan?', style: BKText.title),
        content: const Text(
          'Pesanan terbuka ini akan dibatalkan.',
          style: BKText.bodyN,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx, false),
            child: const Text('Tidak'),
          ),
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

  /// Section pembayaran yang perlu ditinjau: attempt menunggu verifikasi (dengan
  /// ATAU tanpa bukti - mis. cash / metode tanpa upload) + attempt berbukti.
  List<Widget> _proofSection(PosOrder order) {
    // Pending = perlu ditindak → kartu penuh (gambar besar + Terima/Tolak).
    // Lama & berbukti = riwayat → baris ringkas (thumbnail kecil) agar tak makan
    // banyak ruang saat siklus kirim–tolak berulang.
    final pending = order.attempts.where((a) => a.isPending).toList();
    final resolved = order.attempts
        .where((a) => !a.isPending && a.hasProof)
        .toList();
    if (pending.isEmpty && resolved.isEmpty) return const [];
    final anyPending = pending.isNotEmpty;
    return [
      _sectionHeader(
        anyPending ? 'Perlu verifikasi pembayaran' : 'Bukti pembayaran',
        subtitle: anyPending
            ? 'Tinjau lalu Terima atau Tolak pembayaran yang diajukan customer'
            : 'Lampiran bukti transaksi',
      ),
      const SizedBox(height: 10),
      for (final a in pending)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: _proofCard(a),
        ),
      if (resolved.isNotEmpty) ...[
        if (anyPending) const SizedBox(height: 4),
        Padding(
          padding: const EdgeInsets.only(bottom: 8, top: 2),
          child: Text(
            'Bukti sebelumnya (${resolved.length})',
            style: BKText.small.copyWith(
              fontWeight: FontWeight.w800,
              color: BK.ink3,
              letterSpacing: 0.3,
            ),
          ),
        ),
        Container(
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: BK.line),
          ),
          child: Column(
            children: [
              for (int i = 0; i < resolved.length; i++)
                _proofRowCompact(resolved[i], last: i == resolved.length - 1),
            ],
          ),
        ),
      ],
    ];
  }

  /// Baris riwayat bukti ringkas: thumbnail kecil + metode + status + waktu.
  /// Ketuk → perbesar. Hemat ruang dibanding kartu penuh.
  Widget _proofRowCompact(PosPaymentAttempt a, {required bool last}) {
    return InkWell(
      onTap: a.hasProof ? () => _viewProof(a.proofUrl) : null,
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          border: last
              ? null
              : const Border(bottom: BorderSide(color: BK.line)),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.r8),
              child: SizedBox(
                width: 44,
                height: 44,
                child: Image.network(
                  a.proofUrl,
                  fit: BoxFit.cover,
                  loadingBuilder: (ctx, child, p) => p == null
                      ? child
                      : const BKSkeleton(width: 44, height: 44, radius: 8),
                  errorBuilder: (ctx, _, _) => Container(
                    color: BK.card2,
                    alignment: Alignment.center,
                    child: const Icon(
                      Icons.broken_image_outlined,
                      color: BK.ink3,
                      size: 18,
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    a.methodLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.captionN.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${a.amount > 0 ? 'Rp${rupiah(a.amount)} · ' : ''}${_time(a.createdAt)}',
                    style: BKText.hintN,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            _statusPill(a.status),
          ],
        ),
      ),
    );
  }

  Widget _proofCard(PosPaymentAttempt a) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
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
                  style: BKText.bodyStrong.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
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
                Text('Rp${rupiah(a.amount)}', style: BKText.captionN),
              const Spacer(),
              Text(_time(a.createdAt), style: BKText.hintN),
            ],
          ),
          const SizedBox(height: 10),
          if (a.hasProof) ...[
            GestureDetector(
              onTap: () => _viewProof(a.proofUrl),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(BK.rSm),
                child: SizedBox(
                  height: 170,
                  width: double.infinity,
                  child: Image.network(
                    a.proofUrl,
                    fit: BoxFit.cover,
                    loadingBuilder: (ctx, child, progress) => progress == null
                        ? child
                        : const BKSkeleton(
                            width: double.infinity,
                            height: 170,
                            radius: 12,
                          ),
                    errorBuilder: (ctx, _, _) => Container(
                      color: BK.card2,
                      alignment: Alignment.center,
                      child: const Icon(
                        Icons.broken_image_outlined,
                        color: BK.ink3,
                        size: 28,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.zoom_in_rounded, size: 15, color: BK.ink3),
                const SizedBox(width: 5),
                const Text('Ketuk untuk perbesar', style: BKText.hintN),
              ],
            ),
          ] else ...[
            // Metode tanpa lampiran (cash / transfer tanpa upload) - tetap bisa
            // diverifikasi manual oleh kasir.
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.info_outline_rounded,
                    size: 16,
                    color: BK.ink3,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Diajukan tanpa lampiran bukti. Konfirmasi pembayaran diterima sebelum menerima.',
                      style: BKText.captionN.copyWith(color: BK.ink2),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (a.payerNote.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Catatan: ${a.payerNote}',
              style: BKText.captionN.copyWith(color: BK.ink2),
            ),
          ],
          // QRIS Bookinaja diverifikasi tim Bookinaja - tenant tak bisa verifikasi manual.
          if (a.isPending && a.isBookinajaManaged) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Text(
                'Diverifikasi oleh tim Bookinaja, verifikasi manual tidak tersedia untuk QRIS Bookinaja.',
                style: BKText.captionN.copyWith(color: BK.ink2, height: 1.4),
              ),
            ),
          ]
          // CTA verifikasi - muncul untuk attempt yang masih menunggu keputusan.
          else if (a.isPending && a.id.isNotEmpty) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: BK.crit,
                      side: const BorderSide(color: BK.crit),
                      padding: const EdgeInsets.symmetric(vertical: 11),
                    ),
                    onPressed: _verifyBusy
                        ? null
                        : () => _decidePayment(a, approve: false),
                    icon: const Icon(Icons.close_rounded, size: 17),
                    label: const Text(
                      'Tolak',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.live,
                      padding: const EdgeInsets.symmetric(vertical: 11),
                    ),
                    onPressed: _verifyBusy
                        ? null
                        : () => _decidePayment(a, approve: true),
                    icon: const Icon(Icons.verified_rounded, size: 18),
                    label: const Text(
                      'Terima pembayaran',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  /// Verifikasi (approve) atau tolak (reject) pembayaran manual customer.
  Future<void> _decidePayment(
    PosPaymentAttempt a, {
    required bool approve,
  }) async {
    if (_verifyBusy) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(approve ? 'Terima pembayaran?' : 'Tolak pembayaran?'),
        content: Text(
          approve
              ? 'Bukti dianggap valid. Order akan ditandai lunas sesuai nominal Rp${rupiah(a.amount)}.'
              : 'Bukti dianggap tidak valid. Customer bisa mengajukan ulang atau bayar di kasir.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: approve ? BK.live : BK.crit,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(approve ? 'Ya, terima' : 'Ya, tolak'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _verifyBusy = true);
    try {
      final ctrl = context.read<PosController>();
      if (approve) {
        await ctrl.verifyPaymentAttempt(a.id);
      } else {
        await ctrl.rejectPaymentAttempt(a.id);
      }
      if (!mounted) return;
      BkToast.success(
        context,
        approve ? 'Pembayaran diverifikasi' : 'Pembayaran ditolak',
      );
      await _silentReload();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memproses', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _verifyBusy = false);
    }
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
                child: Image.network(
                  url,
                  fit: BoxFit.contain,
                  errorBuilder: (ctx, _, _) => const Icon(
                    Icons.broken_image_outlined,
                    color: Colors.white70,
                    size: 40,
                  ),
                ),
              ),
            ),
            Positioned(
              top: 40,
              right: 16,
              child: IconButton(
                icon: const Icon(
                  Icons.close_rounded,
                  color: Colors.white,
                  size: 28,
                ),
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
  String _methodLabel(String m, [String label = '']) {
    final k = m.toLowerCase().trim();
    if (k.isEmpty) return '-';
    if (k == 'cash') return 'Tunai';
    if (k.contains('qris') || k.contains('qr')) return 'QRIS';
    if (k.contains('transfer') || k.contains('bank') || k.contains('va'))
      return 'Transfer bank';
    // Metode custom tenant: pakai display_name (mis. "custom_xxxx" → "QRIS Toko").
    final l = label.trim();
    if (l.isNotEmpty && l.toLowerCase() != k) return l;
    return m;
  }

  Widget _sectionHeader(String title, {String? subtitle, Widget? trailing}) =>
      DetailSectionHeader(title, subtitle: subtitle, trailing: trailing);

  /// Konteks order untuk kasir: dari mana (dine-in/takeaway/kasir), siapa
  /// pemesan + kontak, di mana (meja), dan catatan pemesan. Disembunyikan bila
  /// order kasir biasa tanpa konteks tambahan (hindari noise).
  List<Widget> _orderContext(PosOrder order) {
    final name = order.customerName.trim();
    final phone = order.customerPhone.trim();
    final hasCustomer = name.isNotEmpty || phone.isNotEmpty;
    final hasNotes = order.notes.trim().isNotEmpty;
    final hasTable = order.tableLabel.trim().isNotEmpty;
    final createdBy = order.createdByName.trim();
    if (!order.isSelfOrder &&
        !order.byStaff &&
        !hasCustomer &&
        !hasNotes &&
        !hasTable)
      return const [];

    // Meja: label bisa "Table 6"/"Meja 6"/"6" → tampilkan "Meja 6".
    final tableNo = order.tableLabel.trim().replaceFirst(
      RegExp(r'^(meja|table)\s*', caseSensitive: false),
      '',
    );
    final String source = order.byStaff
        ? (createdBy.isNotEmpty ? 'Kasir · $createdBy' : 'Kasir')
        : order.isDineIn
        ? 'Pesan sendiri di meja'
        : order.isTakeaway
        ? 'Pesan sendiri · bawa pulang'
        : (createdBy.isNotEmpty ? 'Kasir · $createdBy' : 'Kasir');
    final IconData sourceIcon = order.byStaff
        ? Icons.point_of_sale_rounded
        : order.isTakeaway
        ? Icons.shopping_bag_outlined
        : Icons.qr_code_2_rounded;

    final displayName = name.isNotEmpty ? name : 'Pelanggan umum';
    final initials = name.isEmpty
        ? ''
        : name
              .split(RegExp(r'\s+'))
              .where((w) => w.isNotEmpty)
              .take(2)
              .map((w) => w[0].toUpperCase())
              .join();

    return [
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Row(
          children: [
            CircleAvatar(
              radius: 22,
              backgroundColor: hasCustomer
                  ? BK.accent.withValues(alpha: 0.12)
                  : BK.bg,
              child: initials.isNotEmpty
                  ? Text(
                      initials,
                      style: BKText.bodyMd.copyWith(
                        color: BK.accent,
                        fontWeight: FontWeight.w800,
                      ),
                    )
                  : const Icon(
                      Icons.person_outline_rounded,
                      size: 22,
                      color: BK.ink3,
                    ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    displayName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyMd.copyWith(
                      fontWeight: FontWeight.w700,
                      color: BK.ink,
                    ),
                  ),
                  if (phone.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(phone, style: BKText.small.copyWith(color: BK.ink3)),
                  ],
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      Icon(sourceIcon, size: 14, color: BK.ink3),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          source,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.small.copyWith(
                            color: BK.ink3,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (hasTable) ...[
              const SizedBox(width: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: BK.accent.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(BK.r16),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'MEJA',
                      style: BKText.small.copyWith(
                        color: BK.accent,
                        fontWeight: FontWeight.w700,
                        fontSize: 10,
                        letterSpacing: .6,
                      ),
                    ),
                    Text(
                      tableNo,
                      style: BKText.titleSm.copyWith(
                        color: BK.accent,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
      if (hasNotes) ...[
        const SizedBox(height: 10),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: BK.pendSoft,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: BK.pend.withValues(alpha: 0.35)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.sticky_note_2_outlined,
                size: 17,
                color: BK.pend,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Catatan pemesan',
                      style: BKText.small.copyWith(
                        fontWeight: FontWeight.w800,
                        color: BK.pend,
                        letterSpacing: 0.3,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      order.notes.trim(),
                      style: BKText.bodyMdN.copyWith(
                        color: BK.ink,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
      const SizedBox(height: 14),
    ];
  }

  Widget _timelineCount(PosOrder order) =>
      DetailCountBadge(_buildTimeline(order).length);

  bool _canEditItem(PosOrderLine item) =>
      _isOpen &&
      item.ids.isNotEmpty &&
      context.read<AuthController>().can(Perm.ordersEdit);

  MenuItem? _menuParent(PosOrderLine item) {
    final menu = context.read<PosController>().menu.data ?? const <MenuItem>[];
    for (final m in menu) {
      if (m.id == item.fnbItemId ||
          m.variants.any((v) => v.id == item.fnbItemId))
        return m;
    }
    return null;
  }

  Future<void> _applyEdit(
    PosOrder order,
    PosOrderLine item, {
    required int qty,
    List<String>? choiceIds,
    String? variantId,
  }) async {
    if (_acting) return;
    setState(() => _acting = true);
    try {
      await context.read<PosController>().editOrderLine(
        order.id,
        item,
        qty: qty,
        choiceIds: choiceIds,
        fnbItemId: variantId,
      );
      if (!mounted) return;
      if (qty == 0) BkToast.success(context, '${item.name} dihapus');
      await _load();
    } catch (e) {
      final msg = e.toString().replaceFirst('Exception: ', '');
      if (mounted &&
          msg.contains('kurangi lewat refund') &&
          _canRefund(order)) {
        // Mengurangi item pesanan yg sudah dibayar → kembalikan selisihnya
        // dulu, lalu ulangi perubahan item.
        setState(() => _acting = false);
        final unit = item.quantity > 0
            ? (item.subtotal / item.quantity).round()
            : item.unitPrice;
        final newTotal = order.grandTotal - unit * (item.quantity - qty);
        final diff = order.paidAmount - newTotal;
        final ok =
            diff > 0 &&
            await showOrderRefundSheet(
              context,
              order,
              amount: diff,
              reason: 'Item dikurangi: ${item.name}',
            );
        if (ok && mounted)
          return _applyEdit(
            order,
            item,
            qty: qty,
            choiceIds: choiceIds,
            variantId: variantId,
          );
        if (mounted) await _load();
        return;
      }
      if (mounted) {
        BkToast.error(context, 'Gagal mengubah item', subtitle: msg);
        await _load();
      }
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _confirmRemove(PosOrder order, PosOrderLine item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => BkDialog(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              width: 44,
              height: 44,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                color: BK.critSoft,
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.delete_outline_rounded, color: BK.crit),
            ),
            const SizedBox(height: 12),
            Text('Hapus ${item.name}?', style: BKText.bodyStrong),
            const SizedBox(height: 4),
            Text(
              '${item.quantity} item · Rp${rupiah(item.subtotal)} dikeluarkan dari pesanan ini.',
              style: BKText.captionN,
            ),
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: const Text('Batal'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.crit),
                    onPressed: () => Navigator.pop(ctx, true),
                    child: const Text('Hapus'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    if (ok == true && mounted) await _applyEdit(order, item, qty: 0);
  }

  Future<void> _editItemQty(PosOrder order, PosOrderLine item) async {
    final qty = await showQtyInput(
      context,
      name: item.name,
      current: item.quantity,
    );
    if (qty == null || qty == item.quantity || !mounted) return;
    if (qty == 0) return _confirmRemove(order, item);
    await _applyEdit(order, item, qty: qty);
  }

  Future<void> _editItemOptions(PosOrder order, PosOrderLine item) async {
    final ctrl = context.read<PosController>();
    if (!ctrl.menu.hasData) {
      try {
        await ctrl.load(silent: true);
      } catch (_) {}
    }
    if (!mounted) return;
    final parent = _menuParent(item);
    if (parent == null || (!parent.hasOptions && !parent.hasVariants)) {
      BkToast.error(context, 'Menu ini tak punya opsi / varian');
      return;
    }
    final pick = await showOptionPicker(
      context,
      parent,
      initialChoiceIds: item.choiceIds,
      initialQty: item.quantity,
      initialVariantId: item.fnbItemId,
    );
    if (pick == null || !mounted) return;
    await _applyEdit(
      order,
      item,
      qty: pick.qty,
      choiceIds: pick.choiceIds,
      variantId: pick.variantId ?? parent.id,
    );
  }

  Widget _itemRow(
    PosOrderLine item, {
    required bool last,
    required PosOrder order,
  }) {
    final editing = _editingItems && _canEditItem(item);
    final sp = splitOptionLabels(item.options);
    final hasOptions = item.options.isNotEmpty || item.choiceIds.isNotEmpty;
    // Opsi ringkas 1 baris: gratis + "+ Whipped Cream 5.000".
    final optLine = [
      ...sp.free,
      for (final p in sp.paid) '+ ${p.name} ${rupiah(p.delta)}',
    ].join(' · ');
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (!editing) ...[
                    SizedBox(
                      width: 28,
                      child: Text(
                        '${item.quantity}×',
                        style: BKText.bodyStrong.copyWith(
                          color: BK.accent,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                  ],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(item.name, style: BKText.bodyStrong),
                        if (optLine.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(optLine, style: BKText.captionN),
                        ],
                        if (item.quantity > 1 && !editing) ...[
                          const SizedBox(height: 2),
                          Text(
                            '@ Rp${rupiah(item.unitPrice)}',
                            style: BKText.captionN,
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  Text(
                    'Rp${rupiah(item.subtotal)}',
                    style: BKText.bodyStrong.copyWith(
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ],
              ),
              if (editing) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    if (hasOptions)
                      _pillButton(
                        Icons.tune_rounded,
                        'Opsi',
                        () => _editItemOptions(order, item),
                      ),
                    const Spacer(),
                    _stepBtn(
                      item.quantity <= 1
                          ? Icons.delete_outline_rounded
                          : Icons.remove_rounded,
                      item.quantity <= 1 ? BK.crit : BK.ink,
                      () => item.quantity <= 1
                          ? _confirmRemove(order, item)
                          : _applyEdit(order, item, qty: item.quantity - 1),
                    ),
                    InkWell(
                      onTap: _acting ? null : () => _editItemQty(order, item),
                      borderRadius: BorderRadius.circular(BK.rSm),
                      child: SizedBox(
                        width: 40,
                        height: 36,
                        child: Center(
                          child: Text(
                            '${item.quantity}',
                            style: BKText.bodyStrong,
                          ),
                        ),
                      ),
                    ),
                    _stepBtn(
                      Icons.add_rounded,
                      BK.ink,
                      () => _applyEdit(order, item, qty: item.quantity + 1),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        if (!last) const Divider(height: 1, thickness: 1, color: BK.line),
      ],
    );
  }

  Widget _stepBtn(IconData icon, Color color, VoidCallback onTap) => Material(
    color: BK.card2,
    borderRadius: BorderRadius.circular(BK.rSm),
    child: InkWell(
      onTap: _acting ? null : onTap,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: SizedBox(
        width: 36,
        height: 36,
        child: Icon(icon, size: 18, color: color),
      ),
    ),
  );

  Widget _pillButton(IconData icon, String label, VoidCallback onTap) =>
      InkWell(
        onTap: _acting ? null : onTap,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 15, color: BK.accent),
              const SizedBox(width: 5),
              Text(
                label,
                style: BKText.captionN.copyWith(
                  color: BK.accent,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      );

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
}

/// Tombol aksi sekunder berbentuk kotak (ikon-only) untuk action bar detail.
class _SquareAction extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool danger;
  final bool accent;
  const _SquareAction({
    required this.icon,
    required this.tooltip,
    this.onTap,
    this.danger = false,
    this.accent = false,
  });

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
        borderRadius: BorderRadius.circular(BK.r16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(BK.r16),
          child: Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.r16),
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
    _picked.update(m.id, (l) {
      l.qty++;
      return l;
    }, ifAbsent: () => CartLine(m));
  });

  // Menu ber-opsi: pilih opsi dulu; tiap kombinasi jadi baris sendiri.
  Future<void> _addWithOptions(MenuItem m) async {
    final pick = await showOptionPicker(context, m);
    if (pick == null || !mounted) return;
    final line = CartLine.withOptions(
      m.asVariant(pick.variantId ?? m.id),
      pick.choiceIds,
      pick.qty,
    );
    setState(() {
      _picked.update(line.key, (l) {
        l.qty += line.qty;
        return l;
      }, ifAbsent: () => line);
    });
  }

  int _qtyOfItem(String id) => _picked.values.fold(
    0,
    (a, l) => (l.item.id == id || l.item.parentId == id) ? a + l.qty : a,
  );

  void _dec(MenuItem m) => setState(() {
    final l = _picked[m.id];
    if (l == null) return;
    if (l.qty <= 1) {
      _picked.remove(m.id);
    } else {
      l.qty--;
    }
  });

  // Set kuantitas absolut dari dialog input qty (0 = hapus pilihan).
  void _setQty(MenuItem m, int qty) => setState(() {
    if (qty <= 0) {
      _picked.remove(m.id);
      return;
    }
    _picked.update(m.id, (l) {
      l.qty = qty;
      return l;
    }, ifAbsent: () => CartLine(m, qty));
  });

  Future<void> _editQty(MenuItem m, int current) async {
    final qty = await showQtyInput(context, name: m.name, current: current);
    if (qty != null && mounted) _setQty(m, qty);
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PosController>();
    final q = _query.trim().toLowerCase();
    final menu = (ctrl.menu.data ?? const <MenuItem>[])
        .where(
          (m) =>
              q.isEmpty ||
              m.name.toLowerCase().contains(q) ||
              m.category.toLowerCase().contains(q),
        )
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
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
        ),
        child: Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: BK.line,
                borderRadius: BorderRadius.circular(BK.r2),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(16, 12, 16, 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Tambah item',
                  style: BKText.title.copyWith(fontWeight: FontWeight.w900),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v),
                decoration: InputDecoration(
                  hintText: 'Cari menu…',
                  prefixIcon: const Icon(
                    Icons.search_rounded,
                    color: BK.ink3,
                    size: 20,
                  ),
                  filled: true,
                  fillColor: BK.card2,
                  contentPadding: const EdgeInsets.symmetric(vertical: 4),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.r14),
                    borderSide: BorderSide.none,
                  ),
                ),
              ),
            ),
            Expanded(
              child: _loadingMenu
                  ? const LoadingList()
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
                  : GridView.builder(
                      controller: scrollCtrl,
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                      // Grid & kartu sama dgn katalog kasir (konsisten).
                      gridDelegate: catalogGridDelegate(
                        context.isTablet,
                        sheet: true,
                      ),
                      itemCount: menu.length,
                      itemBuilder: (_, i) => _tile(menu[i]),
                    ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: EdgeInsets.fromLTRB(16, 6, 16, 12 + viewInsets),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    onPressed: _count == 0
                        ? null
                        : () => Navigator.of(
                            context,
                          ).pop(_picked.values.toList()),
                    child: Text(
                      _count == 0
                          ? 'Pilih item'
                          : 'Tambahkan $_count item · Rp${rupiah(_total)}',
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

  Widget _tile(MenuItem m) {
    final ber = m.hasOptions || m.hasVariants;
    final qty = ber ? _qtyOfItem(m.id) : (_picked[m.id]?.qty ?? 0);
    return CatalogTile(
      m: m,
      qty: qty,
      onAdd: () => ber ? _addWithOptions(m) : _inc(m),
      onRemove: ber ? null : () => _dec(m),
      onEditQty: () => _editQty(m, qty),
    );
  }
}
