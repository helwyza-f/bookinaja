import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../models/customer.dart';
import '../repositories/customers_repository.dart';
import '../state/auth_controller.dart';
import 'customers.dart' show tierPill;

/// Profil pelanggan (CRM). Memperkaya objek ringkas dari list dengan detail
/// (`GET /customers/:id`: poin, member sejak, last visit, sumber) + riwayat.
/// Mode-aware: istilah "Sesi/Booking" (booking) vs "Transaksi/Order" (kasir).
class CustomerDetailScreen extends StatefulWidget {
  final Customer customer;
  const CustomerDetailScreen({super.key, required this.customer});

  @override
  State<CustomerDetailScreen> createState() => _CustomerDetailScreenState();
}

class _CustomerDetailScreenState extends State<CustomerDetailScreen> {
  late Customer _c = widget.customer;
  Future<List<CustomerHistoryItem>>? _history;

  @override
  void initState() {
    super.initState();
    _history = context.read<CustomersRepository>().history(_c.id);
    _loadDetail();
  }

  /// Ambil detail lengkap (best-effort) untuk memperkaya kartu; gagal → pakai
  /// objek ringkas dari list.
  Future<void> _loadDetail() async {
    try {
      final d = await context.read<CustomersRepository>().detail(_c.id);
      if (mounted) setState(() => _c = _c.mergeDetail(d));
    } catch (_) {/* biarkan objek ringkas */}
  }

  void _snack(String m) => BkToast.info(context, m);

  String _waNumber(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('0')) return '62${d.substring(1)}';
    if (d.startsWith('62')) return d;
    if (d.isNotEmpty) return '62$d';
    return d;
  }

  Future<void> _openWhatsApp(String phone) async {
    final num = _waNumber(phone);
    if (num.isEmpty) return _snack('Nomor tidak tersedia');
    final uri = Uri.parse('https://wa.me/$num');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      _snack('Tak bisa membuka WhatsApp');
    }
  }

  Future<void> _call(String phone) async {
    final d = phone.replaceAll(RegExp(r'[^0-9+]'), '');
    if (d.isEmpty) return _snack('Nomor tidak tersedia');
    final uri = Uri.parse('tel:$d');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      _snack('Tak bisa memulai panggilan');
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    final booking = context.watch<AuthController>().bookingEnabled;
    final visitLabel = booking ? 'Sesi' : 'Transaksi';
    final historyLabel = booking ? 'Booking terakhir' : 'Transaksi terakhir';
    final hasPhone = c.phone.trim().isNotEmpty && c.phone.trim() != '-';

    return Scaffold(
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Profil', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: BK.ink)),
      ),
      backgroundColor: BK.bg,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
        children: [
          _headerCard(c),
          const SizedBox(height: 11),
          // KPI 2×2 — kunjungan, belanja, rata-rata, poin.
          Row(children: [
            Expanded(child: _stat(visitLabel, '${c.sessions}')),
            const SizedBox(width: 10),
            Expanded(child: _stat('Total belanja', 'Rp${_short(c.spend)}')),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: _stat('Rata-rata', c.avgSpend == null ? '—' : 'Rp${_short(c.avgSpend!)}')),
            const SizedBox(width: 10),
            Expanded(child: _stat('Poin loyalti', '${c.loyaltyPoints}')),
          ]),
          const SizedBox(height: 14),
          if (hasPhone) ...[
            Row(children: [
              Expanded(child: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.live, padding: const EdgeInsets.symmetric(vertical: 13)),
                onPressed: () => _openWhatsApp(c.phone),
                icon: const Icon(Icons.chat_bubble_outline, size: 18), label: const Text('WhatsApp'),
              )),
              const SizedBox(width: 9),
              Expanded(child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(foregroundColor: BK.ink, backgroundColor: BK.card2, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(vertical: 13)),
                onPressed: () => _call(c.phone),
                icon: const Icon(Icons.call_outlined, size: 18), label: const Text('Telepon'),
              )),
            ]),
            const SizedBox(height: 16),
          ],
          _infoCard(c, booking),
          const SizedBox(height: 16),
          _sectionHeader(historyLabel),
          const SizedBox(height: 4),
          _historySection(booking),
        ],
      ),
    );
  }

  Widget _headerCard(Customer c) => BKCard(
        padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 14),
        child: Column(children: [
          Container(
            width: 60, height: 60,
            decoration: BoxDecoration(gradient: const LinearGradient(colors: [BK.accent, Color(0xFF7AA2FF)]), borderRadius: BorderRadius.circular(18)),
            child: Center(child: Text(c.name.isNotEmpty ? c.name[0].toUpperCase() : '?', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 22))),
          ),
          const SizedBox(height: 10),
          Text(c.name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: BK.ink)),
          const SizedBox(height: 2),
          Text(c.phone, style: const TextStyle(color: BK.ink3, fontSize: 13)),
          const SizedBox(height: 8),
          Wrap(alignment: WrapAlignment.center, spacing: 6, runSpacing: 6, children: [
            tierPill(c.tier),
            if (c.loyaltyPoints > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(999)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.star_rounded, size: 13, color: BK.accent),
                  const SizedBox(width: 4),
                  Text('${c.loyaltyPoints} poin', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: BK.accent)),
                ]),
              ),
          ]),
        ]),
      );

  /// Kartu info tambahan — hanya baris yang punya data (member sejak, terakhir,
  /// sumber, kota, email). Disembunyikan seluruhnya bila tak ada satupun.
  Widget _infoCard(Customer c, bool booking) {
    final rows = <Widget>[
      if (c.createdAt != null) _infoRow(Icons.event_available_outlined, 'Member sejak', _monthYear(c.createdAt!)),
      if (c.lastVisit != null)
        _infoRow(Icons.history_rounded, booking ? 'Kunjungan terakhir' : 'Transaksi terakhir', _relative(c.lastVisit!)),
      if (c.source.isNotEmpty) _infoRow(Icons.input_rounded, 'Sumber', _humanSource(c.source)),
      if (c.city.isNotEmpty) _infoRow(Icons.place_outlined, 'Kota', c.city),
      if (c.email.isNotEmpty) _infoRow(Icons.mail_outline_rounded, 'Email', c.email),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(children: [
        for (int i = 0; i < rows.length; i++) ...[
          rows[i],
          if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
        ],
      ]),
    );
  }

  Widget _infoRow(IconData icon, String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Icon(icon, size: 17, color: BK.ink3),
          const SizedBox(width: 10),
          Text(k, style: const TextStyle(fontSize: 12.5, color: BK.ink3, fontWeight: FontWeight.w600)),
          const Spacer(),
          Flexible(
            child: Text(v, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right,
                style: const TextStyle(fontSize: 13, color: BK.ink, fontWeight: FontWeight.w700)),
          ),
        ]),
      );

  Widget _sectionHeader(String label) => Row(children: [
        Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: BK.ink3)),
        const SizedBox(width: 9),
        const Expanded(child: Divider(color: BK.line)),
      ]);

  Widget _historySection(bool booking) {
    return FutureBuilder<List<CustomerHistoryItem>>(
      future: _history,
      builder: (_, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Column(children: [
              for (int i = 0; i < 2; i++) ...[
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Row(children: [
                    BKSkeleton(width: 40, height: 40, radius: 11),
                    SizedBox(width: 11),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      BKSkeleton(width: 130, height: 12),
                      SizedBox(height: 7),
                      BKSkeleton(width: 90, height: 10),
                    ])),
                    SizedBox(width: 8),
                    BKSkeleton(width: 60, height: 14),
                  ]),
                ),
                if (i == 0) const Divider(height: 1, color: BK.line),
              ],
            ]),
          );
        }
        final items = snap.data ?? const [];
        if (items.isEmpty) {
          return BKCard(child: Text(booking ? 'Belum ada booking.' : 'Belum ada transaksi.',
              style: const TextStyle(fontSize: 12.5, color: BK.ink3)));
        }
        return BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(children: [
            for (int i = 0; i < items.length; i++) ...[
              _HistoryRow(
                title: items[i].resource.trim().isEmpty || items[i].resource.trim() == '-'
                    ? (items[i].kind == 'order' ? 'Order kasir' : 'Booking')
                    : items[i].resource,
                sub: [_clock(items[i].date), _humanStatus(items[i].status)].where((s) => s.isNotEmpty).join(' · '),
                amount: 'Rp${_short(items[i].total)}',
                // Ikon per-baris ikut jenisnya (riwayat bisa campur di booking_pos).
                icon: items[i].kind == 'order' ? Icons.shopping_bag_outlined : Icons.event_note_outlined,
              ),
              if (i < items.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        );
      },
    );
  }

  Widget _stat(String k, String v) => BKCard(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k, style: const TextStyle(fontSize: 11.5, color: BK.ink3, fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          Text(v, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: BK.ink)),
        ]),
      );

  // ---- Format helper ----
  static const _months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  static String _clock(String iso) {
    final d = DateTime.tryParse(iso);
    if (d == null) return '';
    final l = d.toLocal();
    return '${l.day}/${l.month}';
  }

  static String _monthYear(DateTime d) => '${_months[d.month]} ${d.year}';

  /// Waktu relatif ramah: hari ini / kemarin / N hari lalu / tanggal.
  static String _relative(DateTime d) {
    final now = DateTime.now();
    final days = DateTime(now.year, now.month, now.day)
        .difference(DateTime(d.year, d.month, d.day))
        .inDays;
    if (days <= 0) return 'Hari ini';
    if (days == 1) return 'Kemarin';
    if (days < 30) return '$days hari lalu';
    return '${d.day} ${_months[d.month]} ${d.year}';
  }

  static String _humanSource(String s) {
    switch (s.toLowerCase()) {
      case 'pos':
      case 'kasir':
        return 'Kasir';
      case 'booking':
      case 'reservation':
        return 'Booking';
      case 'app':
      case 'customer_app':
        return 'Aplikasi';
      case 'dinein':
      case 'self_order':
        return 'Pesan di Meja';
      case 'manual':
        return 'Input manual';
      default:
        return s;
    }
  }

  static String _short(int v) {
    if (v >= 1000000) return '${(v / 1000000).toStringAsFixed(1)}jt';
    if (v >= 1000) return '${(v / 1000).round()}rb';
    return '$v';
  }

  static String _humanStatus(String s) {
    switch (s.toLowerCase()) {
      case 'settled':
      case 'paid':
      case 'completed':
        return 'Lunas';
      case 'partial_paid':
        return 'DP';
      case 'pending':
      case 'unpaid':
        return 'Belum bayar';
      case 'awaiting_verification':
      case 'submitted':
        return 'Menunggu verifikasi';
      case 'cancelled':
        return 'Dibatalkan';
      default:
        return s.isEmpty ? '' : s;
    }
  }
}

class _HistoryRow extends StatelessWidget {
  final String title, sub, amount;
  final IconData icon;
  const _HistoryRow({required this.title, required this.sub, required this.amount, required this.icon});
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        Container(
          width: 40, height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(11)),
          child: Icon(icon, size: 19, color: BK.accent),
        ),
        const SizedBox(width: 11),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: BK.ink)),
          if (sub.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(sub, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
          ],
        ])),
        const SizedBox(width: 8),
        Text(amount, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: BK.ink)),
      ]),
    );
  }
}
