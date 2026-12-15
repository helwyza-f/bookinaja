import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../theme.dart';
import '../ui/image_source_sheet.dart';
import '../ui/toast.dart';
import 'ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;

/// Sheet "Pelanggan sudah bayar, tapi belum terdeteksi" (QRIS Bookinaja Pay).
/// Kasir lampirkan foto bukti → pesanan dianggap terbayar; saldo Bookinaja Pay
/// baru bertambah setelah tim Bookinaja mencocokkan mutasi. [submit] menerima
/// path foto & catatan. true = klaim tercatat.
Future<bool> showQrisClaimSheet(
  BuildContext context, {
  required int payAmount,
  required Future<void> Function(String proofPath, String note) submit,
  bool customer = false,
}) async {
  final ok = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
    ),
    builder: (_) => _QrisClaimSheet(
      payAmount: payAmount,
      submit: submit,
      customer: customer,
    ),
  );
  return ok == true;
}

class _QrisClaimSheet extends StatefulWidget {
  const _QrisClaimSheet({
    required this.payAmount,
    required this.submit,
    this.customer = false,
  });
  final int payAmount;
  final bool customer;
  final Future<void> Function(String proofPath, String note) submit;

  @override
  State<_QrisClaimSheet> createState() => _QrisClaimSheetState();
}

class _QrisClaimSheetState extends State<_QrisClaimSheet> {
  final _note = TextEditingController();
  String? _proof;
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final source = await pickImageSource(
      context,
      title: 'Foto bukti bayar pelanggan',
    );
    if (source == null) return;
    final file = await ImagePicker().pickImage(
      source: source,
      imageQuality: 70,
      maxWidth: 1600,
    );
    if (file == null) return;
    setState(() => _proof = file.path);
  }

  Future<void> _send() async {
    final proof = _proof;
    if (proof == null) return;
    setState(() => _busy = true);
    try {
      await widget.submit(proof, _note.text.trim());
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      BkToast.error(
        context,
        'Gagal mencatat',
        subtitle: '$e'.replaceFirst('Exception: ', ''),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        BK.s4,
        BK.s4,
        BK.s4,
        BK.s4 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Sudah bayar, belum terdeteksi', style: BKText.title),
              const SizedBox(height: 2),
              Text(
                widget.customer
                    ? 'Lampirkan bukti transaksi Rp${rupiah(widget.payAmount)} yang BERHASIL dari aplikasi pembayaranmu.'
                    : 'Pastikan di HP pelanggan transaksi Rp${rupiah(widget.payAmount)} BERHASIL.',
                style: BKText.hintN,
              ),
              const SizedBox(height: BK.s3),
              bkFieldLabel('Foto bukti bayar', required: true),
              InkWell(
                borderRadius: BorderRadius.circular(BK.rSm),
                onTap: _busy ? null : _pick,
                child: Container(
                  height: _proof == null ? 96 : 180,
                  decoration: BoxDecoration(
                    color: BK.bg,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(color: BK.line),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: _proof == null
                      ? Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(
                              Icons.photo_camera_outlined,
                              color: BK.ink3,
                            ),
                            const SizedBox(height: 4),
                            Text(
                              widget.customer
                                  ? 'Screenshot bukti pembayaran'
                                  : 'Foto layar sukses di HP pelanggan',
                              style: BKText.hintN,
                            ),
                          ],
                        )
                      : Image.file(
                          File(_proof!),
                          fit: BoxFit.cover,
                          width: double.infinity,
                        ),
                ),
              ),
              const SizedBox(height: BK.s3),
              bkFieldLabel('Catatan'),
              TextField(
                controller: _note,
                decoration: bkInputDecoration(
                  'Mis. bayar pakai DANA, jam 14.05',
                ),
              ),
              const SizedBox(height: BK.s3),
              Container(
                padding: const EdgeInsets.all(BK.s3),
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
                child: Text(
                  widget.customer
                      ? 'Pembayaranmu langsung kami catat dan dicocokkan dengan dana masuk. Bila dana tidak ditemukan, '
                            'status kembali belum dibayar.'
                      : 'Pesanan langsung dianggap lunas. Saldo Bookinaja Pay bertambah setelah tim Bookinaja mencocokkan '
                            'dana masuk. Bila dana tidak ditemukan, pesanan kembali belum lunas dan kamu dapat notifikasi.',
                  style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35),
                ),
              ),
              const SizedBox(height: BK.s4),
              FilledButton(
                onPressed: _proof == null || _busy ? null : _send,
                child: _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Catat sudah dibayar'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
