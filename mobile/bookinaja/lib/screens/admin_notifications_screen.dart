import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../models/app_notification.dart';
import '../models/booking.dart';
import '../repositories/admin_notifications_repository.dart';
import '../state/admin_notifications_controller.dart';
import 'booking_detail.dart';
import 'kasir_order_detail.dart';

/// Inbox notifikasi tenant (admin/staff). Feed bersama: booking baru, perlu
/// verifikasi, pesanan masuk, ulasan, dll. Tap → detail terkait (admin).
class AdminNotificationsScreen extends StatefulWidget {
  const AdminNotificationsScreen({super.key});

  @override
  State<AdminNotificationsScreen> createState() => _AdminNotificationsScreenState();
}

class _AdminNotificationsScreenState extends State<AdminNotificationsScreen> {
  late final AdminNotificationsRepository _repo = context.read<AdminNotificationsRepository>();
  List<AppNotification> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _repo.list();
      if (!mounted) return;
      setState(() {
        _items = res.items;
        _loading = false;
      });
      context.read<AdminNotificationsController>().setUnread(res.unread);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Gagal memuat notifikasi.';
        _loading = false;
      });
    }
  }

  Future<void> _markAll() async {
    try {
      await _repo.markAllRead();
      await _load();
    } catch (_) {}
  }

  Future<void> _open(AppNotification n) async {
    if (!n.isRead) {
      try {
        await _repo.markRead(n.id);
      } catch (_) {}
    }
    if (!mounted) return;
    final orderId = '${n.data['order_id'] ?? ''}'.trim();
    if (orderId.isNotEmpty) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => KasirOrderDetailScreen(orderId: orderId)));
      return;
    }
    final bookingId = n.bookingId.trim();
    if (bookingId.isNotEmpty) {
      // Detail booking admin memuat penuh via id; Booking placeholder cukup.
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => BookingDetailScreen(
          booking: Booking(
            id: bookingId,
            code: bookingId.length >= 8 ? bookingId.substring(0, 8).toUpperCase() : bookingId,
            customer: '',
            resource: '',
            time: '',
            status: BookingStatus.pending,
            total: 0,
            paid: 0,
          ),
        ),
      ));
      return;
    }
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final hasUnread = _items.any((n) => !n.isRead);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Notifikasi', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
        actions: [
          if (hasUnread)
            TextButton(
              onPressed: _markAll,
              child: const Text('Tandai semua', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
        ],
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? _center(_error!)
                : _items.isEmpty
                    ? _center('Belum ada notifikasi.')
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (_, i) => _tile(_items[i]),
                      ),
      ),
    );
  }

  Widget _center(String msg) => ListView(
        children: [
          const SizedBox(height: 120),
          const Icon(Icons.notifications_none, size: 46, color: BK.ink3),
          const SizedBox(height: 12),
          Center(child: Text(msg, style: const TextStyle(color: BK.ink3))),
        ],
      );

  Widget _tile(AppNotification n) {
    final (icon, color) = _visual(n.type);
    return Material(
      color: n.isRead ? BK.card : BK.accentSoft,
      borderRadius: BorderRadius.circular(BK.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => _open(n),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: n.isRead ? BK.line : BK.accent.withValues(alpha: 0.3)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(11)),
                child: Icon(icon, size: 19, color: color),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(n.title,
                              style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: n.isRead ? FontWeight.w700 : FontWeight.w800,
                                  color: BK.ink)),
                        ),
                        if (!n.isRead)
                          Container(width: 8, height: 8, decoration: const BoxDecoration(color: BK.accent, shape: BoxShape.circle)),
                      ],
                    ),
                    if (n.body.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(n.body, style: const TextStyle(fontSize: 12.5, height: 1.4, color: BK.ink2)),
                    ],
                    const SizedBox(height: 6),
                    Text(_ago(n.createdAt), style: const TextStyle(fontSize: 11, color: BK.ink3)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  (IconData, Color) _visual(String type) {
    switch (type) {
      case 'payment.awaiting_verification':
      case 'order.awaiting_verification':
        return (Icons.verified_outlined, BK.pend);
      case 'booking.created':
        return (Icons.event_available_outlined, BK.accent);
      case 'booking.cancelled':
      case 'booking.expired':
        return (Icons.cancel_outlined, BK.crit);
      case 'review.created':
        return (Icons.star_outline_rounded, const Color(0xFFEAB308));
      case 'session.overtime':
        return (Icons.timelapse_rounded, BK.crit);
      case 'daily_close_reminder':
        return (Icons.point_of_sale_outlined, BK.pend);
      default:
        // Pesanan masuk / lainnya.
        if (type.endsWith('.created')) return (Icons.shopping_bag_outlined, BK.live);
        return (Icons.notifications_outlined, BK.ink3);
    }
  }

  String _ago(DateTime t) {
    final d = DateTime.now().difference(t);
    if (d.inMinutes < 1) return 'Baru saja';
    if (d.inMinutes < 60) return '${d.inMinutes} menit lalu';
    if (d.inHours < 24) return '${d.inHours} jam lalu';
    if (d.inDays < 7) return '${d.inDays} hari lalu';
    return '${t.day}/${t.month}/${t.year}';
  }
}
