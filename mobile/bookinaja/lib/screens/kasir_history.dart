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

  ({String label, Color color}) _payBadge(PosOrder o) {
    final s = o.paymentStatus.toLowerCase();
    if (s == 'settled' || s == 'paid') return (label: 'Lunas', color: BK.live);
    if (s.contains('await') || s.contains('verif')) return (label: 'Verifikasi', color: BK.pend);
    if (s == 'rejected') return (label: 'Ditolak', color: BK.crit);
    if (s == 'partial_paid') return (label: 'DP', color: BK.accent);
    return (label: o.paymentStatus.isEmpty ? 'Belum bayar' : o.paymentStatus, color: BK.ink3);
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
                return InkWell(
                  borderRadius: BorderRadius.circular(20),
                  onTap: () {
                    Navigator.of(context).push(
                      adaptiveRoute(KasirOrderDetailScreen(orderId: o.id),),
                    );
                  },
                  child: Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: BK.card,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: BK.line),
                      boxShadow: const [
                        BoxShadow(
                          color: Color(0x0A0D1526),
                          blurRadius: 16,
                          offset: Offset(0, 6),
                        ),
                      ],
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 46,
                          height: 46,
                          decoration: BoxDecoration(
                            color: badge.color.withValues(alpha: .12),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Icon(
                            Icons.receipt_long_rounded,
                            color: badge.color,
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
                                        fontSize: 13.8,
                                        color: BK.ink,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  _badge(badge.label, badge.color),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                _time(o.createdAt),
                                style: const TextStyle(
                                  fontSize: 11.8,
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

  Widget _badge(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 10.5,
          fontWeight: FontWeight.w800,
          color: color,
        ),
      ),
    );
  }
}
