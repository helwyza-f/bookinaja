import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/subscription.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';
import '../ui/bk_image.dart';
import '../ui/image_source_sheet.dart';
import '../ui/toast.dart';

/// Pembayaran langganan jalur manual: scan QRIS Bookinaja, unggah bukti, lalu
/// tunggu verifikasi tim Bookinaja (mirror alur QRIS Bookinaja customer).
class ManualSubscriptionPaymentScreen extends StatefulWidget {
  final ManualSubscriptionRes order;
  const ManualSubscriptionPaymentScreen({super.key, required this.order});

  @override
  State<ManualSubscriptionPaymentScreen> createState() =>
      _ManualSubscriptionPaymentScreenState();
}

class _ManualSubscriptionPaymentScreenState
    extends State<ManualSubscriptionPaymentScreen> {
  final _picker = ImagePicker();
  String _proofUrl = '';
  bool _uploading = false;
  bool _submitting = false;

  Future<void> _pickProof() async {
    final billing = context.read<BillingRepository>();
    final source = await pickImageSource(context, title: 'Unggah bukti transfer');
    if (source == null) return;
    setState(() => _uploading = true);
    try {
      final x = await _picker.pickImage(source: source, imageQuality: 85, maxWidth: 1600);
      if (x == null) {
        setState(() => _uploading = false);
        return;
      }
      final url = await billing.uploadSubscriptionProof(x.path);
      if (!mounted) return;
      if (url.isEmpty) throw Exception('empty');
      setState(() => _proofUrl = url);
      BkToast.success(context, 'Bukti terunggah');
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal mengunggah bukti');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _submit() async {
    if (_proofUrl.isEmpty) {
      BkToast.warning(context, 'Unggah bukti transfer dulu');
      return;
    }
    setState(() => _submitting = true);
    final t = BkToast.loading(context, 'Mengirim…');
    try {
      await context
          .read<BillingRepository>()
          .submitSubscriptionProof(widget.order.orderId, _proofUrl);
      if (!mounted) return;
      t.success('Terkirim — menunggu verifikasi');
      Navigator.of(context).pop(true);
    } catch (e) {
      t.error('Gagal mengirim', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.order;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Bayar Langganan', style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          BKCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${o.plan.toUpperCase()} · ${o.interval == 'annual' ? 'Tahunan' : 'Bulanan'}',
                    style: BKText.bodySm.copyWith(color: BK.ink2)),
                const SizedBox(height: 4),
                Text('Rp${rupiah(o.amount)}',
                    style: const TextStyle(
                        fontSize: 28, fontWeight: FontWeight.w900, color: BK.ink)),
                const SizedBox(height: 6),
                Text(
                  'Scan QRIS di bawah untuk membayar, lalu unggah bukti transfer. '
                  'Langganan aktif setelah diverifikasi tim Bookinaja.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          BKCard(
            child: Column(
              children: [
                Text('QRIS ${o.qrisMerchant.isEmpty ? 'Bookinaja' : o.qrisMerchant}',
                    style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                ClipRRect(
                  borderRadius: BorderRadius.circular(BK.rSm),
                  child: BkImage(
                    o.qrisImageUrl,
                    width: 260,
                    height: 260,
                    fit: BoxFit.contain,
                    cdnWidth: 520,
                  ),
                ),
                const SizedBox(height: 8),
                Text('Nominal harus tepat Rp${rupiah(o.amount)}',
                    style: BKText.captionN.copyWith(color: BK.ink3)),
              ],
            ),
          ),
          const SizedBox(height: 12),
          BKCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Bukti transfer',
                    style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: _uploading || _submitting ? null : _pickProof,
                    icon: _uploading
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2))
                        : Icon(_proofUrl.isEmpty
                            ? Icons.upload_outlined
                            : Icons.check_circle_outline),
                    label: Text(_uploading
                        ? 'Mengunggah…'
                        : _proofUrl.isEmpty
                            ? 'Unggah bukti transfer'
                            : 'Bukti terunggah — ganti'),
                  ),
                ),
                if (_proofUrl.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    child: BkImage(_proofUrl, height: 160, fit: BoxFit.cover, cdnWidth: 720),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: (_submitting || _uploading || _proofUrl.isEmpty) ? null : _submit,
              child: Text(_submitting ? 'Mengirim…' : 'Kirim & tunggu verifikasi'),
            ),
          ),
        ],
      ),
    );
  }
}
