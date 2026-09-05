import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/mascot.dart';
import '../../models/app_notification.dart';
import '../../repositories/notifications_repository.dart';
import '../../state/notifications_controller.dart';
import 'customer_booking_detail_screen.dart';
import 'customer_order_detail_screen.dart';

/// Inbox notifikasi in-app customer. Menampilkan riwayat notifikasi, menandai
/// dibaca (satuan / semua), dan membuka booking terkait bila ada.
class CustomerNotificationsScreen extends StatefulWidget {
  const CustomerNotificationsScreen({super.key});

  @override
  State<CustomerNotificationsScreen> createState() => _CustomerNotificationsScreenState();
}

class _CustomerNotificationsScreenState extends State<CustomerNotificationsScreen> {
  late final NotificationsRepository _repo = context.read<NotificationsRepository>();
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
      context.read<NotificationsController>().setUnread(res.unread);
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
    // Order-terkait → detail order customer; selain itu → detail booking.
    if (n.orderId.isNotEmpty) {
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CustomerOrderDetailScreen(orderId: n.orderId),
      ));
    } else if (n.bookingId.isNotEmpty) {
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CustomerBookingDetailScreen(bookingId: n.bookingId),
      ));
    } else {
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasUnread = _items.any((n) => !n.isRead);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Notifikasi', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
        actions: [
          if (hasUnread)
            TextButton(
              onPressed: _markAll,
              child: const Text('Tandai semua', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const LoadingList()
            : _error != null
                ? _refreshable(StateView(
                    mascot: MascotPose.error,
                    icon: Icons.wifi_off_rounded,
                    color: BK.crit,
                    title: 'Gagal memuat notifikasi',
                    hint: _error,
                    action: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent),
                      onPressed: _load,
                      child: const Text('Coba lagi'),
                    ),
                  ))
                : _items.isEmpty
                    ? _refreshable(const StateView(
                        mascot: MascotPose.sleeping,
                        icon: Icons.notifications_none,
                        title: 'Belum ada notifikasi',
                        hint: 'Update booking, pesanan, dan promo akan muncul di sini.',
                      ))
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (_, i) => _tile(_items[i]),
                      ),
      ),
    );
  }

  Widget _refreshable(Widget child) => LayoutBuilder(
        builder: (_, c) => SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: ConstrainedBox(constraints: BoxConstraints(minHeight: c.maxHeight), child: child),
        ),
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
      case 'booking_paid':
      case 'payment_verified':
        return (Icons.payments_outlined, BK.live);
      case 'payment_rejected':
      case 'booking_cancelled':
      case 'booking_expired':
        return (Icons.cancel_outlined, BK.crit);
      case 'booking_completed':
        return (Icons.check_circle_outline, BK.accent);
      case 'booking_confirmed':
      case 'booking_created_for_you':
        return (Icons.event_available_outlined, BK.live);
      case 'booking_rescheduled':
        return (Icons.update_rounded, BK.accent);
      case 'booking_reminder':
        return (Icons.notifications_active_outlined, BK.accent);
      default:
        return (Icons.notifications_outlined, BK.pend);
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
