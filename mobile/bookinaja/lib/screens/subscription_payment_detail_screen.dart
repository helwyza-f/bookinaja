import 'package:flutter/material.dart';
import '../ui/responsive.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';
import '../ui/bk_image.dart';
import '../ui/center_dialog.dart';
import '../ui/toast.dart';

class SubscriptionPaymentDetailScreen extends StatefulWidget {
  const SubscriptionPaymentDetailScreen({super.key, required this.order});

  final SubscriptionOrder order;

  @override
  State<SubscriptionPaymentDetailScreen> createState() =>
      _SubscriptionPaymentDetailScreenState();
}

class _SubscriptionPaymentDetailScreenState
    extends State<SubscriptionPaymentDetailScreen> {
  bool _cancelling = false;

  Future<void> _cancel() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => BkDialog(
        maxWidth: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Batalkan pembayaran?', style: BKText.t20),
            const SizedBox(height: 8),
            Text(
              'Pengajuan ini akan dibatalkan dan tidak dapat diverifikasi lagi. Bukti tetap tersimpan di riwayat.',
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(
                  onPressed: () => Navigator.pop(dialogContext, false),
                  child: const Text('Kembali'),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.crit),
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: const Text('Batalkan pembayaran'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _cancelling = true);
    try {
      await context.read<BillingRepository>().cancelSubscriptionOrder(
        widget.order.orderId,
      );
      if (!mounted) return;
      BkToast.success(context, 'Pembayaran dibatalkan');
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        BkToast.error(
          context,
          'Gagal membatalkan pembayaran',
          subtitle: '$e'.replaceFirst('Exception: ', ''),
        );
      }
    } finally {
      if (mounted) setState(() => _cancelling = false);
    }
  }

  void _showProof() {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: 0.8),
      builder: (dialogContext) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.all(20),
        child: Stack(
          children: [
            InteractiveViewer(
              minScale: 0.8,
              maxScale: 4,
              child: BkImage(
                widget.order.proofUrl,
                width: double.infinity,
                fit: BoxFit.contain,
              ),
            ),
            Positioned(
              top: 8,
              right: 8,
              child: IconButton.filled(
                tooltip: 'Tutup',
                onPressed: () => Navigator.pop(dialogContext),
                icon: const Icon(Icons.close_rounded),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    final manual = order.paymentMethod.toLowerCase() == 'manual_qris';
    final plan = order.plan.isEmpty
        ? 'Langganan'
        : '${order.plan[0].toUpperCase()}${order.plan.substring(1)}';
    final interval = order.interval.toLowerCase() == 'annual'
        ? 'Tahunan'
        : 'Bulanan';

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Detail Pembayaran', style: BKText.title),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
            children: [
              BKCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text('$plan · $interval', style: BKText.t20),
                        ),
                        _paymentStatus(order.status),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Rp${rupiah(order.amount)}',
                      style: BKText.title.copyWith(fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 14),
                    _DetailRow(
                      label: 'Metode',
                      value: manual ? 'QRIS Bookinaja' : 'Payment gateway',
                    ),
                    _DetailRow(
                      label: 'Tanggal',
                      value: _detailDate(order.createdAt),
                    ),
                    _DetailRow(label: 'ID transaksi', value: order.orderId),
                  ],
                ),
              ),
              if (order.status.toLowerCase() == 'rejected' &&
                  order.reviewNote.trim().isNotEmpty) ...[
                const SizedBox(height: 12),
                BKCard(
                  color: BK.critSoft,
                  border: BK.critSoft,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(
                            Icons.error_outline_rounded,
                            color: BK.crit,
                            size: 19,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            'Alasan penolakan',
                            style: BKText.bodySm.copyWith(
                              color: BK.crit,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        order.reviewNote,
                        style: BKText.bodySmN.copyWith(
                          color: BK.ink2,
                          height: 1.4,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (order.payerNote.trim().isNotEmpty) ...[
                const SizedBox(height: 12),
                BKCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Catatan pembayaran',
                        style: BKText.bodySm.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        order.payerNote,
                        style: BKText.bodySmN.copyWith(color: BK.ink2),
                      ),
                    ],
                  ),
                ),
              ],
              if (order.proofUrl.trim().isNotEmpty) ...[
                const SizedBox(height: 12),
                BKCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Expanded(
                            child: Text('Bukti pembayaran', style: BKText.body),
                          ),
                          TextButton.icon(
                            onPressed: _showProof,
                            icon: const Icon(
                              Icons.fullscreen_rounded,
                              size: 18,
                            ),
                            label: const Text('Lihat penuh'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      InkWell(
                        onTap: _showProof,
                        borderRadius: BorderRadius.circular(BK.rSm),
                        child: BkImage(
                          order.proofUrl,
                          width: double.infinity,
                          height: 240,
                          fit: BoxFit.contain,
                          cdnWidth: 900,
                          radius: BK.rSm,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (order.canCancel) ...[
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: BK.crit,
                    side: const BorderSide(color: BK.crit),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  onPressed: _cancelling ? null : _cancel,
                  icon: _cancelling
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.close_rounded),
                  label: Text(
                    _cancelling ? 'Membatalkan…' : 'Batalkan pembayaran',
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 7),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 92,
            child: Text(label, style: BKText.captionN.copyWith(color: BK.ink3)),
          ),
          Expanded(child: Text(value, style: BKText.caption)),
        ],
      ),
    );
  }
}

Widget _paymentStatus(String raw) {
  switch (raw.toLowerCase()) {
    case 'awaiting_verification':
      return Pill.pend('Menunggu verifikasi');
    case 'paid':
    case 'settlement':
    case 'capture':
    case 'success':
      return Pill.live('Berhasil');
    case 'rejected':
      return Pill.crit('Ditolak');
    case 'cancel':
    case 'cancelled':
      return Pill.mut('Dibatalkan');
    case 'deny':
    case 'expire':
    case 'failure':
      return Pill.crit('Gagal');
    case 'pending':
    case 'created':
      return Pill.mut('Menunggu pembayaran');
    default:
      return Pill.mut(raw.isEmpty ? 'Tidak diketahui' : raw);
  }
}

String _detailDate(DateTime? date) {
  if (date == null) return '-';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  final hour = date.hour.toString().padLeft(2, '0');
  final minute = date.minute.toString().padLeft(2, '0');
  return '${date.day} ${months[date.month - 1]} ${date.year}, $hour.$minute';
}
