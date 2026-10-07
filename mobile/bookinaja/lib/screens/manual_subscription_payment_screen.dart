import 'dart:io';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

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
  bool _savingQr = false;

  Future<void> _downloadQr() async {
    final url = widget.order.qrisImageUrl;
    if (url.isEmpty || _savingQr) return;

    setState(() => _savingQr = true);
    try {
      final response = await http.get(Uri.parse(url));
      if (response.statusCode != 200) {
        throw Exception('HTTP ${response.statusCode}');
      }

      final directory = await getTemporaryDirectory();
      final file = File('${directory.path}/qris-bookinaja.png');
      await file.writeAsBytes(response.bodyBytes, flush: true);
      if (!mounted) return;

      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'image/png')],
          subject: 'QRIS Bookinaja',
          text: 'QRIS pembayaran langganan Bookinaja',
        ),
      );
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal mengunduh QRIS');
    } finally {
      if (mounted) setState(() => _savingQr = false);
    }
  }

  Future<void> _pickProof() async {
    final billing = context.read<BillingRepository>();
    final source = await pickImageSource(
      context,
      title: 'Unggah bukti transfer',
    );
    if (source == null) return;
    setState(() => _uploading = true);
    try {
      final x = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1600,
      );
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
      await context.read<BillingRepository>().submitSubscriptionProof(
        widget.order.orderId,
        _proofUrl,
      );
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
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            children: [
              BKCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${o.plan.toUpperCase()} · ${o.interval == 'annual' ? 'Tahunan' : 'Bulanan'}',
                      style: BKText.bodySm.copyWith(color: BK.ink2),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Rp${rupiah(o.amount)}',
                      style: const TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w900,
                        color: BK.ink,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Scan QRIS di bawah untuk membayar, lalu unggah bukti transfer. '
                      'Langganan aktif setelah diverifikasi tim Bookinaja.',
                      style: BKText.bodySmN.copyWith(
                        color: BK.ink2,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              BKCard(
                child: Column(
                  children: [
                    Text(
                      'QRIS ${o.qrisMerchant.isEmpty ? 'Bookinaja' : o.qrisMerchant}',
                      style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
                    ),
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
                    OutlinedButton.icon(
                      onPressed: _savingQr ? null : _downloadQr,
                      icon: _savingQr
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.download_rounded, size: 18),
                      label: Text(
                        _savingQr ? 'Menyiapkan QRIS…' : 'Unduh QRIS',
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Nominal harus tepat Rp${rupiah(o.amount)}',
                      style: BKText.captionN.copyWith(color: BK.ink3),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              BKCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Bukti transfer',
                      style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: _uploading || _submitting
                            ? null
                            : _pickProof,
                        icon: _uploading
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : Icon(
                                _proofUrl.isEmpty
                                    ? Icons.upload_outlined
                                    : Icons.check_circle_outline,
                              ),
                        label: Text(
                          _uploading
                              ? 'Mengunggah…'
                              : _proofUrl.isEmpty
                              ? 'Unggah bukti transfer'
                              : 'Bukti terunggah — ganti',
                        ),
                      ),
                    ),
                    if (_proofUrl.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(BK.rSm),
                        child: BkImage(
                          _proofUrl,
                          height: 160,
                          fit: BoxFit.cover,
                          cdnWidth: 720,
                        ),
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
                  onPressed: (_submitting || _uploading || _proofUrl.isEmpty)
                      ? null
                      : _submit,
                  child: Text(
                    _submitting ? 'Mengirim…' : 'Kirim & tunggu verifikasi',
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
