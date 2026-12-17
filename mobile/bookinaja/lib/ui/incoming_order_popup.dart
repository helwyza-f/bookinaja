import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../repositories/pos_repository.dart';
import '../theme.dart';
import 'deep_link_service.dart';
import 'push_service.dart';
import 'sound.dart';

/// Popup "Pesanan baru masuk" (pesanan pelanggan / booking baru).
///
/// - Muncul di atas layar apa pun (navigator root), bisa ditutup (Nanti, ×,
///   tap di luar, back) → dering berhenti.
/// - Pesanan: memuat ringkasan (meja/nama, item, total, status bayar).
/// - Pesanan berikutnya saat popup terbuka → "+N lagi", tak menumpuk popup.
class IncomingOrderPopup {
  IncomingOrderPopup._();

  static final ValueNotifier<_Info> _info = ValueNotifier(const _Info());
  static bool _open = false;
  static bool get isOpen => _open;

  static void show({required String type, String? entityId, String? title, String? body}) {
    final id = (entityId ?? '').trim();
    final isBooking = type.toLowerCase().startsWith('booking');
    final cur = _info.value;
    if (_open) {
      if (id.isNotEmpty && cur.ids.contains(id)) {
        if ((body ?? '').isNotEmpty && cur.body == null) {
          _info.value = cur.copyWith(title: title, body: body);
        }
        return;
      }
      _info.value = cur.copyWith(ids: [...cur.ids, if (id.isNotEmpty) id], extra: id.isEmpty ? cur.extra + 1 : null);
      return;
    }
    final ctx = PushService.instance.navigatorKey.currentContext;
    if (ctx == null) return;
    _info.value = _Info(
      ids: [if (id.isNotEmpty) id],
      extra: id.isEmpty ? 1 : 0,
      booking: isBooking,
      title: title,
      body: body,
    );
    _open = true;
    PosRepository? repo;
    try {
      repo = ctx.read<PosRepository>();
    } catch (_) {}
    showGeneralDialog<void>(
      context: ctx,
      useRootNavigator: true,
      barrierDismissible: true,
      barrierLabel: 'Tutup',
      barrierColor: Colors.black.withValues(alpha: 0.45),
      transitionDuration: const Duration(milliseconds: 260),
      pageBuilder: (_, _, _) => _IncomingDialog(repo: repo),
      transitionBuilder: (_, anim, _, child) {
        final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutBack);
        return FadeTransition(
          opacity: anim,
          child: ScaleTransition(scale: Tween(begin: 0.92, end: 1.0).animate(curved), child: child),
        );
      },
    ).whenComplete(() {
      _open = false;
      if (BkSound.isAlerting) BkSound.stopAlert();
    });
  }
}

class _Info {
  final List<String> ids;
  final int extra; // event tanpa id
  final bool booking;
  final String? title;
  final String? body;
  const _Info({this.ids = const [], this.extra = 0, this.booking = false, this.title, this.body});

  int get count => ids.length + extra;

  _Info copyWith({List<String>? ids, int? extra, String? title, String? body}) => _Info(
        ids: ids ?? this.ids,
        extra: extra ?? this.extra,
        booking: booking,
        title: title ?? this.title,
        body: body ?? this.body,
      );
}

class _IncomingDialog extends StatefulWidget {
  const _IncomingDialog({required this.repo});
  final PosRepository? repo;

  @override
  State<_IncomingDialog> createState() => _IncomingDialogState();
}

class _IncomingDialogState extends State<_IncomingDialog> with SingleTickerProviderStateMixin {
  late final AnimationController _pulse =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))..repeat();
  PosOrder? _order;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    final info = IncomingOrderPopup._info.value;
    final repo = widget.repo;
    if (!info.booking && info.ids.isNotEmpty && repo != null) {
      _loading = true;
      repo.getOrder(info.ids.first).then((o) {
        if (mounted) setState(() => _order = o);
      }).catchError((_) {}).whenComplete(() {
        if (mounted) setState(() => _loading = false);
      });
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  void _openDetail(_Info info) {
    Navigator.of(context).pop();
    if (info.ids.isEmpty) return;
    DeepLinkService.instance.handleFcmData({info.booking ? 'booking_id' : 'order_id': info.ids.first});
  }

  static String _short(String n) => n.length > 6 ? n.substring(n.length - 6) : n;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<_Info>(
      valueListenable: IncomingOrderPopup._info,
      builder: (context, info, _) {
        final o = _order;
        final more = info.count - 1;
        final where = o == null
            ? (info.booking ? 'Booking baru' : 'Pesanan baru')
            : (o.tableLabel.isNotEmpty ? 'Meja ${o.tableLabel}' : 'Bawa pulang');
        final who = o?.customerName.trim() ?? '';
        final sub = [if (who.isNotEmpty) who, if (o != null && o.orderNumber.isNotEmpty) '#${_short(o.orderNumber)}'];
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Material(
              color: BK.card,
              borderRadius: BorderRadius.circular(22),
              clipBehavior: Clip.antiAlias,
              elevation: 12,
              shadowColor: Colors.black26,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  // Header biru: lonceng berdenyut + label + tujuan pesanan.
                  Container(
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [Color(0xFF1D4ED8), Color(0xFF3B82F6)], // design-ok: header brand
                      ),
                    ),
                    child: Row(children: [
                      _Bell(pulse: _pulse),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(info.booking ? 'BOOKING MASUK' : 'PESANAN MASUK',
                              style: BKText.captionN.copyWith(
                                  color: Colors.white.withValues(alpha: 0.8),
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.2)),
                          const SizedBox(height: 2),
                          Text(where,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: BKText.title.copyWith(color: Colors.white, fontWeight: FontWeight.w900)),
                          if (sub.isNotEmpty)
                            Text(sub.join(' · '),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: BKText.bodyMdN.copyWith(color: Colors.white.withValues(alpha: 0.88))),
                        ]),
                      ),
                      if (more > 0)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(99)),
                          child: Text('+$more lagi',
                              style: BKText.captionN.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                        ),
                    ]),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 4),
                    child: _loading
                        ? const Padding(
                            padding: EdgeInsets.symmetric(vertical: 18),
                            child: Center(
                                child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4))),
                          )
                        : o == null
                            ? Text(
                                (info.body ?? '').trim().isNotEmpty
                                    ? info.body!.trim()
                                    : 'Ada ${info.booking ? 'booking' : 'pesanan'} baru dari pelanggan.',
                                style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.4))
                            : _Summary(order: o),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 18),
                    child: Row(children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => Navigator.of(context).pop(),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: BK.ink2,
                            side: const BorderSide(color: BK.line),
                            minimumSize: const Size.fromHeight(48),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          child: const Text('Nanti'),
                        ),
                      ),
                      if (info.ids.isNotEmpty) ...[
                        const SizedBox(width: 10),
                        Expanded(
                          flex: 2,
                          child: FilledButton.icon(
                            onPressed: () => _openDetail(info),
                            style: FilledButton.styleFrom(
                              backgroundColor: BK.accent,
                              minimumSize: const Size.fromHeight(48),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                            ),
                            icon: const Icon(Icons.receipt_long_rounded, size: 18),
                            label: Text(info.booking ? 'Lihat booking' : 'Lihat pesanan'),
                          ),
                        ),
                      ],
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Item (maks 3) + catatan + status bayar + total.
class _Summary extends StatelessWidget {
  const _Summary({required this.order});
  final PosOrder order;

  @override
  Widget build(BuildContext context) {
    final items = order.items;
    final shown = items.take(3).toList();
    final rest = items.length - shown.length;
    final paid = order.paymentStatus.toLowerCase() == 'paid' || (order.balanceDue <= 0 && order.paidAmount > 0);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final it in shown)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(children: [
            Container(
              constraints: const BoxConstraints(minWidth: 30),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(8)),
              child: Text('${it.quantity}×',
                  textAlign: TextAlign.center,
                  style: BKText.captionN.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(it.name,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMdN.copyWith(color: BK.ink)),
            ),
          ]),
        ),
      if (rest > 0)
        Padding(
          padding: const EdgeInsets.only(top: 2, left: 40),
          child: Text('+$rest item lainnya', style: BKText.captionN.copyWith(color: BK.ink3)),
        ),
      if (order.notes.trim().isNotEmpty) ...[
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: BK.pend.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(10)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.sticky_note_2_outlined, size: 16, color: BK.pend),
            const SizedBox(width: 8),
            Expanded(child: Text(order.notes.trim(), style: BKText.captionN.copyWith(color: BK.ink, height: 1.35))),
          ]),
        ),
      ],
      const Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Divider(height: 1, color: BK.line)),
      Row(children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: (paid ? BK.live : BK.pend).withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(99),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(paid ? Icons.check_circle_rounded : Icons.schedule_rounded,
                size: 14, color: paid ? BK.live : BK.pend),
            const SizedBox(width: 5),
            Text(paid ? 'Lunas' : 'Belum dibayar',
                style: BKText.captionN.copyWith(color: paid ? BK.live : BK.pend, fontWeight: FontWeight.w800)),
          ]),
        ),
        const Spacer(),
        Text('Rp${rupiah(order.grandTotal)}', style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: BK.ink)),
      ]),
    ]);
  }
}

/// Lonceng dalam lingkaran putih dengan denyut halus.
class _Bell extends StatelessWidget {
  const _Bell({required this.pulse});
  final Animation<double> pulse;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 48,
      height: 48,
      child: AnimatedBuilder(
        animation: pulse,
        builder: (_, child) {
          final t = pulse.value;
          return Stack(alignment: Alignment.center, children: [
            Container(
              width: 36 + 12 * t,
              height: 36 + 12 * t,
              decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.3 * (1 - t))),
            ),
            child!,
          ]);
        },
        child: Container(
          width: 36,
          height: 36,
          decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
          child: const Icon(Icons.notifications_active_rounded, color: BK.accent, size: 20),
        ),
      ),
    );
  }
}
