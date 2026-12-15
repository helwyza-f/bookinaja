import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'dart:async';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../widgets/qris_claim_sheet.dart';
import '../../theme.dart';
import 'dynamic_qris_screen.dart';
import '../../ui/skeletons.dart';
import '../../ui/bk_image.dart';
import '../../ui/image_source_sheet.dart';
import '../../ui/toast.dart';
import '../../ui/error_text.dart';
import '../../models/customer_payment.dart';
import '../../repositories/customer_payment_repository.dart';
import '../../state/customer_shell_tab.dart';
import '../../state/my_bookings_controller.dart';
import 'customer_booking_detail_screen.dart';
import '../../ui/mascot.dart';
import '../payment_webview_screen.dart';

/// Pembayaran booking customer: pilih gateway otomatis atau metode manual.
/// Checkout gateway baru dibuat setelah customer menekan CTA; metode manual
/// tetap mendukung instruksi, upload bukti, dan verifikasi admin.
class CustomerPaymentScreen extends StatefulWidget {
  final String bookingId;
  const CustomerPaymentScreen({super.key, required this.bookingId});

  @override
  State<CustomerPaymentScreen> createState() => _CustomerPaymentScreenState();
}

class _CustomerPaymentScreenState extends State<CustomerPaymentScreen> {
  final _picker = ImagePicker();
  final _note = TextEditingController();
  late Future<BookingPaymentInfo> _future;

  PayMethod? _method;
  String? _proofUrl;
  String? _proofLocalPath;
  bool _uploading = false;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _future = context.read<CustomerPaymentRepository>().info(widget.bookingId);
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  bool _needsProof(PayMethod m) {
    final c = '${m.category} ${m.code}'.toLowerCase();
    return c.contains('transfer') ||
        c.contains('bank') ||
        c.contains('va') ||
        c.contains('qr');
  }

  /// Bayar di tempat (cash) - diterima langsung kasir tenant, tanpa bukti.
  bool _isPayAtLocation(PayMethod m) {
    final c = '${m.category} ${m.code}'.toLowerCase();
    return c.contains('cash') ||
        c.contains('tunai') ||
        c.contains('tempat') ||
        c.contains('cod') ||
        c.contains('onsite');
  }

  /// Metode yang valid untuk booking ini. Saat butuh DP, cash/bayar-di-tempat
  /// disembunyikan: DP adalah jaminan dibayar di muka (online) sebelum datang,
  /// jadi tak masuk akal "bayar DP" secara tunai di lokasi.
  List<PayMethod> _payableMethods(BookingPaymentInfo info) {
    final payable = info.payableMethods;
    if (!info.needsDeposit) return payable;
    return payable.where((m) => !_isPayAtLocation(m)).toList();
  }

  Future<void> _chooseProofSource() async {
    final source = await pickImageSource(context, title: 'Unggah bukti bayar');
    if (source != null) await _pick(source);
  }

  Future<void> _pick(ImageSource source) async {
    final repo = context.read<CustomerPaymentRepository>();
    try {
      final x = await _picker.pickImage(
        source: source,
        imageQuality: 70,
        maxWidth: 1600,
      );
      if (x == null) return;
      if (!mounted) return;
      setState(() {
        _uploading = true;
        _proofLocalPath = x.path; // preview langsung, sebelum upload selesai
      });
      final url = await repo.uploadProof(widget.bookingId, x.path);
      if (!mounted) return;
      setState(() {
        _proofUrl = url;
        _uploading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _proofLocalPath = null;
      });
      BkToast.error(
        context,
        'Gagal mengunggah bukti',
        subtitle: friendlyError(e),
      );
    }
  }

  /// Unduh QR ke file sementara lalu tampilkan share sheet agar customer bisa
  /// menyimpannya ke galeri/files atau membukanya dari perangkat lain.
  Future<void> _saveQr(String url, String label) async {
    if (url.isEmpty) return;
    try {
      final res = await http.get(Uri.parse(url));
      if (res.statusCode != 200) throw Exception('http ${res.statusCode}');
      final slug = label
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
          .replaceAll(RegExp(r'^-|-$'), '');
      final dir = await getTemporaryDirectory();
      final file = File(
        '${dir.path}/qris-${slug.isEmpty ? 'pembayaran' : slug}.png',
      );
      await file.writeAsBytes(res.bodyBytes);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)], subject: 'QRIS $label'));
    } catch (_) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menyimpan QRIS');
    }
  }

  Future<void> _submit(BookingPaymentInfo info) async {
    final m = _method;
    if (m == null) {
      BkToast.error(context, 'Pilih metode pembayaran dulu');
      return;
    }
    if (m.isManual &&
        _needsProof(m) &&
        (_proofUrl == null || _proofUrl!.isEmpty)) {
      BkToast.error(context, 'Upload bukti transfer dulu');
      return;
    }
    setState(() => _submitting = true);
    final repo = context.read<CustomerPaymentRepository>();
    final myBookings = context.read<MyBookingsController>();
    try {
      if (m.isGateway) {
        final charge = await repo.checkoutGateway(
          widget.bookingId,
          scope: info.scope,
          method: m.code,
        );
        if (!mounted) return;
        setState(() => _submitting = false);
        if (charge.isQris) {
          // QRIS dinamis Bookinaja Pay: tampil QR, lunas otomatis via webhook.
          final paid = await Navigator.of(context).push<bool>(
            MaterialPageRoute(
              builder: (_) => DynamicQrisScreen(
                initial: charge,
                amount: charge.amount > 0 ? charge.amount : info.amountDue,
                title: info.scope == 'deposit' ? 'Bayar DP' : 'Bayar booking',
                statusProbe: () async {
                  final i = await repo.info(widget.bookingId);
                  return '${i.paymentStatus}|${i.status}';
                },
                regenerate: () => repo.checkoutGateway(
                  widget.bookingId,
                  scope: info.scope,
                  method: m.code,
                ),
                onClaim: (ctx, pay) => showQrisClaimSheet(ctx, payAmount: pay, customer: true,
                    submit: (path, note) async {
                  final url = await repo.uploadProof(widget.bookingId, path);
                  await repo.claimQris(widget.bookingId, proofUrl: url, note: note);
                }),
              ),
            ),
          );
          if (!mounted) return;
          unawaited(myBookings.loadAll());
          if (paid == true) {
            BkToast.success(context, 'Pembayaran diterima');
            final nav = Navigator.of(context);
            final bookingId = widget.bookingId;
            CustomerShellTab.go(CustomerShellTab.bookings);
            nav.popUntil((r) => r.isFirst);
            nav.push(MaterialPageRoute(builder: (_) => CustomerBookingDetailScreen(bookingId: bookingId)));
            return;
          }
          setState(() => _future = repo.info(widget.bookingId));
          return;
        }
        final url = charge.redirectUrl;
        if (url.isEmpty) {
          BkToast.info(
            context,
            'Gateway pembayaran belum siap',
            subtitle: 'Pilih metode pembayaran lain atau coba lagi.',
          );
          return;
        }
        await Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => PaymentWebViewScreen(url: url)),
        );
        if (!mounted) return;
        unawaited(myBookings.loadAll());
        setState(() {
          _future = repo.info(widget.bookingId);
          _method = null;
        });
        return;
      }
      await repo.submitManual(
        widget.bookingId,
        scope: info.scope,
        method: m.code,
        note: _note.text.trim(),
        proofUrl: _proofUrl ?? '',
      );
      if (!mounted) return;
      unawaited(myBookings.loadAll());
      BkToast.success(
        context,
        'Pembayaran terkirim',
        subtitle: m.isBookinajaManaged
            ? 'Sedang diverifikasi tim Bookinaja, tidak instan. Cek status di "Booking Saya".'
            : 'Menunggu verifikasi admin. Cek status di "Booking Saya".',
      );
      // Tutup stack flow+pembayaran ke shell, buka tab "Booking Saya", lalu
      // langsung tumpuk detail booking di atasnya - back dari detail kembali ke
      // list, bukan ke form/pembayaran.
      final nav = Navigator.of(context);
      final bookingId = widget.bookingId;
      CustomerShellTab.go(CustomerShellTab.bookings);
      nav.popUntil((r) => r.isFirst);
      nav
          .push(
            MaterialPageRoute(
              builder: (_) => CustomerBookingDetailScreen(bookingId: bookingId),
            ),
          )
          .then((_) {
            myBookings.loadAll();
          });
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      BkToast.error(
        context,
        'Gagal mengirim pembayaran',
        subtitle: friendlyError(e),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        foregroundColor: BK.ink,
        title: const Text('Pembayaran', style: BKText.title),
      ),
      body: FutureBuilder<BookingPaymentInfo>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const BKDetailSkeleton();
          }
          if (snap.hasError) {
            return SafeArea(
              child: StateView(
                mascot: MascotPose.error,
                icon: Icons.wifi_off_rounded,
                color: BK.crit,
                title: 'Gagal memuat pembayaran',
                hint: friendlyError(snap.error),
                action: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: () => setState(
                    () => _future = context
                        .read<CustomerPaymentRepository>()
                        .info(widget.bookingId),
                  ),
                  child: const Text('Coba lagi'),
                ),
              ),
            );
          }
          final info = snap.data!;
          final methods = _payableMethods(info);
          // Cash tersembunyi khusus karena butuh DP (bukan karena tenant kosong).
          final hiddenForDeposit =
              info.needsDeposit && methods.length < info.payableMethods.length;
          return Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  children: [
                    _amountCard(info),
                    const SizedBox(height: 18),
                    Text(
                      'METODE PEMBAYARAN',
                      style: BKText.small.copyWith(
                        fontWeight: FontWeight.w800,
                        color: BK.ink3,
                        letterSpacing: 0.8,
                      ),
                    ),
                    const SizedBox(height: 8),
                    if (methods.isEmpty)
                      Text(
                        info.needsDeposit
                            ? 'DP harus dibayar via transfer/QRIS, tapi tenant belum mengaktifkannya. Hubungi tenant.'
                            : 'Tenant belum mengaktifkan metode pembayaran. Hubungi tenant langsung.',
                        style: BKText.bodyMdN.copyWith(color: BK.ink3),
                      )
                    else ...[
                      ...methods.map((m) => _methodTile(m)),
                      if (hiddenForDeposit)
                        const Padding(
                          padding: EdgeInsets.only(top: 2, left: 2),
                          child: Text(
                            'Bayar di tempat (cash) tidak tersedia untuk DP, DP dibayar di muka via transfer/QRIS.',
                            style: BKText.hintN,
                          ),
                        ),
                    ],
                    if (_method != null) ...[
                      const SizedBox(height: 8),
                      _instructionPanel(_method!),
                      if (_method!.isManual) ...[
                        const SizedBox(height: 12),
                        _payStepsCard(_method!, info.amountDue),
                      ],
                      if (_method!.isManual && _needsProof(_method!)) ...[
                        const SizedBox(height: 14),
                        _proofPicker(),
                      ],
                      if (_method!.isManual) ...[
                        const SizedBox(height: 12),
                        TextField(
                          controller: _note,
                          decoration: InputDecoration(
                            hintText: 'Referensi / catatan (opsional)',
                            isDense: true,
                            filled: true,
                            fillColor: BK.card,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(BK.rSm),
                              borderSide: const BorderSide(color: BK.line),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(BK.rSm),
                              borderSide: const BorderSide(color: BK.line),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ],
                ),
              ),
              if (methods.isNotEmpty) _submitBar(info),
            ],
          );
        },
      ),
    );
  }

  Widget _amountCard(BookingPaymentInfo info) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(BK.radius),
      gradient: const LinearGradient(
        colors: BK.heroGradient,
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
      ),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          info.needsDeposit ? 'Bayar DP sekarang' : 'Total pembayaran',
          style: BKText.bodySmN.copyWith(color: Colors.white70),
        ),
        const SizedBox(height: 4),
        Text(
          'Rp${rupiah(info.amountDue)}',
          style: const TextStyle(
            fontSize: 26,
            fontWeight: FontWeight.w900,
            color: Colors.white,
          ),
        ),
        if (info.needsDeposit && info.grandTotal > info.depositAmount) ...[
          const SizedBox(height: 4),
          Text(
            'dari total Rp${rupiah(info.grandTotal)} · sisa dilunasi di lokasi',
            style: BKText.hintN.copyWith(color: Colors.white60),
          ),
        ],
      ],
    ),
  );

  Widget _methodTile(PayMethod m) {
    final on = _method?.code == m.code;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => setState(() => _method = m),
        child: BKCard(
          border: on ? BK.accent : BK.line,
          child: Row(
            children: [
              Icon(_methodIcon(m), size: 22, color: on ? BK.accent : BK.ink3),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  m.label,
                  style: BKText.bodyLg.copyWith(
                    fontWeight: FontWeight.w700,
                    color: on ? BK.ink : BK.ink2,
                  ),
                ),
              ),
              Icon(
                on ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                size: 20,
                color: on ? BK.accent : BK.ink3,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _instructionPanel(PayMethod m) {
    if (m.isGateway) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Text(
          'Pilih QRIS, VA, atau e-wallet di halaman pembayaran.',
          style: BKText.bodySmN.copyWith(color: BK.accent, height: 1.4),
        ),
      );
    }
    if (m.isBookinajaManaged) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'QRIS Bookinaja, verifikasi manual',
              style: BKText.bodySmN.copyWith(
                fontWeight: FontWeight.w700,
                color: BK.accent,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              m.merchantName,
              style: BKText.bodySmN.copyWith(color: BK.ink2),
            ),
            if (m.qrImageUrl.isNotEmpty) ...[
              const SizedBox(height: 10),
              Center(
                child: Column(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(BK.r10),
                      child: BkImage(
                        m.qrImageUrl,
                        height: 200,
                        fit: BoxFit.contain,
                        error: const SizedBox.shrink(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: () => _saveQr(m.qrImageUrl, m.label),
                      icon: const Icon(Icons.download_rounded, size: 18),
                      label: const Text('Simpan QRIS'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.accent,
                        side: const BorderSide(color: BK.accent),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 11,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ] else ...[
              const SizedBox(height: 10),
              Text(
                'QRIS Bookinaja belum tersedia. Hubungi tim Bookinaja.',
                style: BKText.bodySmN.copyWith(color: BK.ink2),
              ),
            ],
            const SizedBox(height: 10),
            Text(
              'Verifikasi manual oleh tim Bookinaja.',
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
            ),
          ],
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.rSm),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (m.qrImageUrl.isNotEmpty) ...[
            Center(
              child: Column(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(BK.r10),
                    child: BkImage(
                      m.qrImageUrl,
                      height: 200,
                      fit: BoxFit.contain,
                      error: const SizedBox.shrink(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () => _saveQr(m.qrImageUrl, m.label),
                    icon: const Icon(Icons.download_rounded, size: 18),
                    label: const Text('Simpan QRIS'),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: BK.accent,
                      side: const BorderSide(color: BK.accent),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 11,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
          // Rekening tujuan: nomor menonjol + ketuk untuk salin (mirror order).
          if (m.accountNumber.isNotEmpty) ...[
            InkWell(
              onTap: () async {
                await Clipboard.setData(ClipboardData(text: m.accountNumber));
                if (!mounted) return;
                BkToast.success(context, 'Nomor rekening disalin');
              },
              borderRadius: BorderRadius.circular(BK.rSm),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          m.accountNumber,
                          style: BKText.bodyLg.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (m.bankName.isNotEmpty || m.accountName.isNotEmpty)
                          Text(
                            [
                              m.bankName,
                              m.accountName,
                            ].where((e) => e.isNotEmpty).join(' · '),
                            style: BKText.bodySmN.copyWith(color: BK.ink2),
                          ),
                      ],
                    ),
                  ),
                  const Icon(Icons.copy_rounded, size: 18, color: BK.accent),
                ],
              ),
            ),
            const SizedBox(height: 6),
          ] else if (m.bankName.isNotEmpty || m.accountName.isNotEmpty) ...[
            Text(
              [
                m.bankName,
                m.accountName,
              ].where((e) => e.isNotEmpty).join(' · '),
              style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
          ],
          if (m.instructions.isNotEmpty)
            Text(
              m.instructions,
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
            ),
          if (m.accountNumber.isEmpty &&
              m.bankName.isEmpty &&
              m.accountName.isEmpty &&
              m.instructions.isEmpty &&
              m.qrImageUrl.isEmpty)
            Text(
              'Ikuti arahan pembayaran dari tenant, lalu upload bukti.',
              style: BKText.bodySmN.copyWith(color: BK.ink2),
            ),
        ],
      ),
    );
  }

  Widget _proofPicker() {
    if (_proofLocalPath != null) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.liveSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.live, width: 1.5),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.r10),
              child: Image.file(
                File(_proofLocalPath!),
                width: 72,
                height: 72,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => Container(
                  width: 72,
                  height: 72,
                  color: BK.card2,
                  child: const Icon(Icons.image_outlined, color: BK.ink3),
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      Icon(
                        _uploading ? Icons.upload_rounded : Icons.check_circle,
                        size: 19,
                        color: _uploading ? BK.ink3 : BK.live,
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          _uploading
                              ? 'Mengunggah bukti…'
                              : 'Bukti siap dikirim',
                          style: BKText.bodyMd.copyWith(
                            fontWeight: FontWeight.w800,
                            color: _uploading ? BK.ink3 : BK.live,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  TextButton.icon(
                    onPressed: _uploading ? null : _chooseProofSource,
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 32),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    icon: const Icon(Icons.swap_horiz_rounded, size: 17),
                    label: const Text('Ganti bukti'),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return InkWell(
      onTap: _uploading ? null : _chooseProofSource,
      borderRadius: BorderRadius.circular(BK.radius),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.accent, width: 1.5),
        ),
        child: Row(
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: const BoxDecoration(
                color: BK.accent,
                shape: BoxShape.circle,
              ),
              child: _uploading
                  ? const Padding(
                      padding: EdgeInsets.all(14),
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(
                      Icons.add_photo_alternate_rounded,
                      size: 25,
                      color: Colors.white,
                    ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          _uploading
                              ? 'Mengunggah bukti…'
                              : 'Unggah bukti pembayaran',
                          style: BKText.bodyLg.copyWith(
                            fontWeight: FontWeight.w800,
                            color: BK.ink,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: BK.crit,
                          borderRadius: BorderRadius.circular(BK.r10),
                        ),
                        child: Text(
                          'WAJIB',
                          style: BKText.small.copyWith(
                            color: Colors.white,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 5),
                  Text(
                    'Ketuk untuk ambil foto atau pilih dari galeri',
                    style: BKText.bodySmN.copyWith(color: BK.ink2),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, color: BK.accent),
          ],
        ),
      ),
    );
  }

  List<String> _paySteps(PayMethod m, int amount) {
    final nominal = 'Rp${rupiah(amount)}';
    final isQris =
        m.category.toLowerCase().contains('qris') ||
        m.code.toLowerCase().contains('qris');
    if (isQris) {
      return [
        'Scan QRIS atau simpan ke galeri.',
        'Bayar tepat sebesar $nominal.',
        'Screenshot bukti pembayaran.',
        'Unggah bukti, lalu ajukan.',
      ];
    }
    if (m.accountNumber.isNotEmpty) {
      return [
        'Transfer tepat $nominal ke rekening di atas.',
        'Screenshot bukti transfer.',
        'Unggah bukti, lalu ajukan.',
      ];
    }
    return [
      'Bayar tepat sebesar $nominal sesuai instruksi metode.',
      'Screenshot bukti pembayaran.',
      'Unggah bukti, lalu ajukan.',
    ];
  }

  Widget _payStepsCard(PayMethod method, int amount) {
    final steps = _paySteps(method, amount);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'CARA BAYAR',
            style: BKText.caption.copyWith(
              fontWeight: FontWeight.w800,
              color: BK.ink3,
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 8),
          for (var i = 0; i < steps.length; i++)
            Padding(
              padding: EdgeInsets.only(bottom: i == steps.length - 1 ? 0 : 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 20,
                    height: 20,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: BK.accent,
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      '${i + 1}',
                      style: BKText.caption.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      steps[i],
                      style: BKText.bodySmN.copyWith(
                        color: BK.ink2,
                        height: 1.35,
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _submitBar(BookingPaymentInfo info) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: SizedBox(
        width: double.infinity,
        child: FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: BK.accent,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            disabledBackgroundColor: BK.line,
            disabledForegroundColor: BK.ink3,
          ),
          onPressed: (_method == null || _submitting || _uploading)
              ? null
              : () => _submit(info),
          child: _submitting
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : Text(
                  _method?.isGateway == true
                      ? 'Bayar online · Rp${rupiah(info.amountDue)}'
                      : 'Ajukan pembayaran · Rp${rupiah(info.amountDue)}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyLg.copyWith(
                    fontWeight: FontWeight.w800,
                    color: (_method == null) ? BK.ink3 : Colors.white,
                  ),
                ),
        ),
      ),
    ),
  );

  IconData _methodIcon(PayMethod m) {
    if (m.isGateway) return Icons.bolt_rounded;
    final c = '${m.category} ${m.code}'.toLowerCase();
    if (c.contains('qris') || c.contains('qr')) return Icons.qr_code_2;
    if (c.contains('wallet') ||
        c.contains('gopay') ||
        c.contains('ovo') ||
        c.contains('dana') ||
        c.contains('shopee')) {
      return Icons.account_balance_wallet_outlined;
    }
    if (c.contains('bank') || c.contains('transfer') || c.contains('va')) {
      return Icons.account_balance_outlined;
    }
    return Icons.payments_outlined;
  }
}
