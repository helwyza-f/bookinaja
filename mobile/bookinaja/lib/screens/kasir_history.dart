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
          children: const [
            Text(
              'Riwayat Kasir',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: BK.ink),
            ),
            SizedBox(height: 2),
            Text(
              'Transaksi final yang sudah lewat',
              style: TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w500),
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
  const KasirHistoryList({super.key});

  @override
  State<KasirHistoryList> createState() => _KasirHistoryListState();
}

class _KasirHistoryListState extends State<KasirHistoryList> {
  late Future<List<PosOrder>> _future;

  @override
  void initState() {
    super.initState();
    _future = context.read<PosController>().fetchHistory();
  }

  void _reload() {
    setState(() {
      _future = context.read<PosController>().fetchHistory();
    });
  }

  String _time(DateTime? d) {
    if (d == null) return '-';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
  }

  Pill _payBadge(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    if (s == 'settled' || s == 'paid') return Pill.live('Lunas');
    if (s.contains('await') || s.contains('verif')) return Pill.pend('Verifikasi');
    if (s == 'rejected') return Pill.crit('Ditolak');
    if (s == 'partial_paid') return Pill.acc('DP');
    return Pill.mut(o.paymentStatus.isEmpty ? 'Belum bayar' : o.paymentStatus);
  }

  // Ikon kanal (dine-in / takeaway / kasir) untuk konteks cepat.
  IconData _channelIcon(PosOrder o) {
    if (o.isDineIn) return Icons.restaurant_rounded;
    if (o.isTakeaway) return Icons.takeout_dining_rounded;
    return Icons.storefront_rounded;
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<PosOrder>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingList();
          }
          if (snap.hasError) {
            return StateView(
              mascot: MascotPose.error,
              icon: Icons.wifi_off_rounded,
              color: BK.crit,
              title: 'Gagal memuat riwayat',
              hint: '${snap.error}',
              action: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent),
                onPressed: _reload,
                child: const Text('Coba lagi'),
              ),
            );
          }
          final orders = snap.data ?? const [];
          if (orders.isEmpty) {
            return const StateView(
              mascot: MascotPose.empty,
              icon: Icons.receipt_long_rounded,
              color: BK.ink3,
              title: 'Belum ada transaksi',
              hint: 'Transaksi kasir akan muncul di sini.',
            );
          }

          return RefreshIndicator(
            onRefresh: () async => _reload(),
            child: ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
              itemCount: orders.length,
              separatorBuilder: (_, _) => const SizedBox(height: 12),
              itemBuilder: (_, i) {
                final o = orders[i];
                final badge = _payBadge(o);
                final settled = o.paymentStatus.toLowerCase() == 'settled' ||
                    o.paymentStatus.toLowerCase() == 'paid';
                final iconColor = settled ? BK.live : BK.ink3;
                final table = o.isDineIn && o.tableLabel.trim().isNotEmpty ? 'Meja ${o.tableLabel.trim()}' : null;
                final meta = <String>[
                  ?table,
                  if (o.customerName.trim().isNotEmpty) o.customerName.trim(),
                  if (_time(o.createdAt) != '-') _time(o.createdAt),
                ].join(' · ');
                return InkWell(
                  borderRadius: BorderRadius.circular(BK.radius),
                  onTap: () {
                    Navigator.of(context).push(
                      adaptiveRoute(KasirOrderDetailScreen(orderId: o.id),),
                    );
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
                            color: iconColor.withValues(alpha: .12),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Icon(
                            _channelIcon(o),
                            color: iconColor,
                            size: 22,
                          ),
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
                                      o.orderNumber,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                        fontSize: 14.5,
                                        color: BK.ink,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  badge,
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                meta,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: BK.ink3,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Text(
                                    'Rp${rupiah(o.grandTotal)}',
                                    style: const TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w900,
                                      color: BK.ink,
                                    ),
                                  ),
                                  if (o.balanceDue > 0) ...[
                                    const SizedBox(width: 8),
                                    Text(
                                      'Sisa Rp${rupiah(o.balanceDue)}',
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w700,
                                        color: BK.crit,
                                      ),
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
              },
            ),
          );
        },
      );
  }
}
