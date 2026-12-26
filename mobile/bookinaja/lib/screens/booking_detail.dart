import '../ui/option_picker_sheet.dart';
import '../widgets/qris_claim_sheet.dart';
import '../widgets/booking_questions_fields.dart';
import '../widgets/booking_items_editor.dart';
import '../widgets/booking_refund_sheet.dart';
import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../utils/cdn_image.dart';
import '../models/booking.dart';
import '../models/booking_detail.dart';
import '../models/menu_item.dart';
import '../models/catalog.dart';
import '../repositories/booking_repository.dart';
import '../repositories/pos_repository.dart';
import '../repositories/catalog_repository.dart';
import '../state/booking_detail_controller.dart';
import '../state/auth_controller.dart';
import '../state/cash_controller.dart';
import '../models/permissions.dart';
import '../ui/session_widgets.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/detail_kit.dart';
import '../ui/image_source_sheet.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../ui/center_dialog.dart';
import '../ui/google_review_request.dart';
import '../ui/receipt_actions.dart';
import '../ui/delete_txn_dialog.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../utils/money_input.dart';
import '../widgets/adaptive_page.dart';
import '../ui/time_picker_sheet.dart';
import '../utils/biz_time.dart';

class BookingDetailScreen extends StatelessWidget with FullWidthPage {
  final Booking booking;
  const BookingDetailScreen({super.key, required this.booking});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => BookingDetailController(ctx.read<BookingRepository>(), booking.id),
      child: _DetailView(fallback: booking),
    );
  }
}

class _DetailView extends StatelessWidget {
  final Booking fallback;
  const _DetailView({required this.fallback});

  // Lihat bukti bayar penuh (bisa zoom/pan).
  void _showProof(BuildContext context, String url) {
    showDialog<void>(
      context: context,
      builder: (_) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(12),
        child: Stack(children: [
          InteractiveViewer(minScale: 0.8, maxScale: 4, child: Center(child: Image.network(url, fit: BoxFit.contain,
              errorBuilder: (_, _, _) => const Padding(padding: EdgeInsets.all(24), child: Text('Gagal memuat bukti bayar', style: TextStyle(color: Colors.white)))))),
          Positioned(top: 4, right: 4, child: IconButton(icon: const Icon(Icons.close, color: Colors.white), onPressed: () => Navigator.pop(context))),
        ]),
      ),
    );
  }

  Future<void> _run(BuildContext context, Future<bool> Function() action, String okMsg,
      {int cashSettled = 0, String bookingId = ''}) async {
    final c = context.read<BookingDetailController>();
    // Ambil CashController sebelum await (context aman) - dipakai bila settle tunai.
    final cash = cashSettled > 0 ? context.read<CashController>() : null;
    // Status lunas SEBELUM aksi - untuk deteksi transisi → auto-cetak nota.
    final wasSettled = c.detail?.isPaymentSettled ?? false;
    final toast = BkToast.loading(context, 'Memproses…');
    final ok = await action();
    if (ok) {
      toast.success(okMsg);
      // Cash drawer & sesi kas (opt-in, best-effort): catat penjualan tunai +
      // pop laci saat pelunasan/DP tunai dari booking - paritas dgn POS/Kasir.
      if (cash != null) {
        cash.onCashSettled(amount: cashSettled, bookingId: bookingId);
      }
      // Auto-cetak nota saat booking BARU menjadi lunas (settle tunai, verifikasi
      // bukti, atau DP yang melunasi) - paritas dgn auto-print POS. Senyap.
      final d = c.detail;
      if (context.mounted && d != null && !wasSettled && d.isPaymentSettled) {
        autoPrintBookingReceipt(context, d);
      }
    } else {
      toast.error(c.actionError ?? 'Aksi gagal');
    }
  }

  /// Bottom sheet konfirmasi + alasan. Kalau alasan opsional (required=false),
  /// field disembunyikan di balik toggle "Tambah alasan" → kurangi friction.
  /// Balik: null = batal; string (bisa kosong) = lanjut.
  Future<String?> _askReason(
    BuildContext context,
    String title,
    String label, {
    bool required = false,
    String? description,
    String hint = '',
    String confirmLabel = 'Lanjut',
    Color confirmColor = BK.accent,
  }) async {
    final ctrl = TextEditingController();
    bool expanded = required; // wajib → langsung tampil
    final result = await showAdaptiveSheet<String?>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSt) => SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 16 + MediaQuery.of(ctx).viewInsets.bottom),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4)))),
              const SizedBox(height: 16),
              Text(title, style: BKText.t17),
              if (description != null) ...[
                const SizedBox(height: 6),
                Text(description, style: BKText.bodyMdN.copyWith(height: 1.4)),
              ],
              const SizedBox(height: 16),
              if (!required && !expanded)
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(foregroundColor: BK.ink2, backgroundColor: BK.card, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9)),
                    onPressed: () => setSt(() => expanded = true),
                    icon: const Icon(Icons.edit_note_rounded, size: 18),
                    label: const Text('Tambah alasan (opsional)'),
                  ),
                )
              else ...[
                Text(label.toUpperCase(), style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                const SizedBox(height: 8),
                TextField(
                  controller: ctrl,
                  autofocus: true,
                  maxLines: 3,
                  minLines: 2,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: InputDecoration(
                    hintText: hint,
                    isDense: true,
                    filled: true,
                    fillColor: BK.card,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              Row(children: [
                Expanded(child: OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: BK.ink2, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(vertical: 13)),
                  onPressed: () => Navigator.pop(ctx, null),
                  child: const Text('Batal', style: TextStyle(fontWeight: FontWeight.w700)),
                )),
                const SizedBox(width: 10),
                Expanded(child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: confirmColor, padding: const EdgeInsets.symmetric(vertical: 13)),
                  onPressed: () {
                    final t = ctrl.text.trim();
                    if (required && t.isEmpty) return; // wajib isi
                    Navigator.pop(ctx, t);
                  },
                  child: Text(confirmLabel, style: const TextStyle(fontWeight: FontWeight.w800)),
                )),
              ]),
            ]),
          ),
        ),
      ),
    );
    ctrl.dispose();
    return result;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<BookingDetailController>();
    final auth = context.watch<AuthController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg, elevation: 0,
        title: Text('#${fallback.code}', style: BKText.titleSm),
        actions: [
          // Aksi destruktif (hapus dari laporan) disembunyikan di menu titik-3 -
          // jarang dipakai & tak perlu dominan. Hanya booking terminal + izin.
          if (c.detail != null) ..._menuActions(context, c, auth),
          if (c.acting) const Padding(padding: EdgeInsets.only(right: 16), child: Center(child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)))),
        ],
      ),
      body: c.state.when(
        loading: () => const BKDetailSkeleton(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded, color: BK.crit, title: 'Gagal memuat detail', hint: '$e',
          action: FilledButton(style: FilledButton.styleFrom(backgroundColor: BK.accent), onPressed: c.load, child: const Text('Coba lagi')),
        ),
        data: (d) => _body(context, d),
      ),
      // CTA nota di bawah - Cetak selalu tersedia utk reprint (tak tergantung
      // status lunas); Kirim WhatsApp jadi CTA kedua bila nota layak dikirim
      // (sudah lunas). Keduanya butuh izin receipts.send.
      bottomNavigationBar: _receiptBar(context, c, auth),
    );
  }

  /// QR Bookinaja Pay booking yg belum lunas (server memvalidasi ≤ 24 jam).
  PaymentAttempt? _claimableQris(BookingDetail d) {
    for (final a in d.attempts) {
      if (a.methodCode == 'bookinaja_qris' && (a.status == 'pending' || a.status == 'expired')) return a;
    }
    return null;
  }

  /// Menu ⋯ AppBar: aksi admin & berisiko (jarang) - dikumpulkan di satu
  /// tempat. Merah = berisiko. Kosong → ikon tak tampil.
  List<Widget> _menuActions(BuildContext context, BookingDetailController c, AuthController auth) {
    final d = c.detail!;
    final closed = d.isFinal || d.statusRaw == 'no_show';
    final items = <(String, IconData, bool, Future<void> Function())>[
      if (!closed && d.customerLink.isNotEmpty)
        ('Salin link pelanggan', Icons.link_rounded, false, () async {
          await Clipboard.setData(ClipboardData(text: d.customerLink));
          if (context.mounted) BkToast.success(context, 'Link disalin, tempel di chat WhatsApp pelanggan');
        }),
      if (!closed && auth.can(Perm.posCashSettle) && _claimableQris(d) != null)
        ('QRIS sudah dibayar, belum terdeteksi', Icons.qr_code_rounded, false, () async {
          final a = _claimableQris(d)!;
          final ok = await showQrisClaimSheet(context,
              payAmount: a.amount, submit: (path, note) => c.claimQris(path, note));
          if (ok && context.mounted) BkToast.success(context, 'Tercatat sudah dibayar', subtitle: 'Saldo menyusul setelah dicocokkan');
        }),
      if (!closed && d.canReschedule && auth.can(Perm.bookingsUpdate))
        ('Jadwalkan ulang', Icons.event_repeat_rounded, false, () => _rescheduleSheet(context, d)),
      // Konfirmasi manual saat DP sudah aman (saat DP masih ditunggu → link
      // "Kunci slot" di bawah tombol utama).
      if (!closed && d.canConfirm && !d.canRecordDeposit && auth.can(Perm.bookingsConfirm))
        ('Konfirmasi booking', Icons.check_circle_outline, false, () => _run(context, c.confirm, 'Booking dikonfirmasi')),
      if (!closed && d.canMarkNoShow && auth.can(Perm.bookingsCancel))
        ('Tandai tidak hadir', Icons.person_off_outlined, true, () => _confirmNoShow(context)),
      if (!closed && d.canCancel && auth.can(Perm.bookingsCancel))
        ('Batalkan booking', Icons.cancel_outlined, true, () => _confirmCancel(context)),
      if (d.isFinal && auth.can(Perm.bookingsDelete))
        ('Hapus dari laporan', Icons.delete_outline, true, () => _confirmDelete(context)),
    ];
    if (items.isEmpty) return const [];
    return [
      // Menu ⋯ → bottom sheet aksi (pola sheet yg sama dgn layar lain): grup
      // aksi aman & grup berisiko dalam kartu terpisah, target sentuh lega.
      IconButton(
        icon: const Icon(Icons.more_vert_rounded),
        onPressed: c.acting
            ? null
            : () async {
                final safe = [for (int i = 0; i < items.length; i++) if (!items[i].$3) i];
                final risky = [for (int i = 0; i < items.length; i++) if (items[i].$3) i];
                Widget group(BuildContext ctx, List<int> idx) => Container(
                      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r14)),
                      child: Column(children: [
                        for (int k = 0; k < idx.length; k++) ...[
                          if (k > 0) const Divider(height: 1, indent: 52, color: BK.line),
                          InkWell(
                            onTap: () => Navigator.pop(ctx, idx[k]),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                              child: Row(children: [
                                Icon(items[idx[k]].$2, size: 20, color: items[idx[k]].$3 ? BK.crit : BK.ink2),
                                const SizedBox(width: 16),
                                Expanded(child: Text(items[idx[k]].$1, style: BKText.bodyLg.copyWith(color: items[idx[k]].$3 ? BK.crit : BK.ink))),
                              ]),
                            ),
                          ),
                        ],
                      ]),
                    );
                final pick = await showAdaptiveSheet<int>(
                  context: context,
                  backgroundColor: Colors.transparent,
                  builder: (ctx) => Container(
                    decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                    child: SafeArea(
                      top: false,
                      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Center(child: Container(width: 36, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)))),
                        const SizedBox(height: 14),
                        if (safe.isNotEmpty) group(ctx, safe),
                        if (safe.isNotEmpty && risky.isNotEmpty) const SizedBox(height: 10),
                        if (risky.isNotEmpty) group(ctx, risky),
                      ]),
                    ),
                  ),
                );
                if (pick != null) items[pick].$4();
              },
      ),
    ];
  }

  Widget? _receiptBar(BuildContext context, BookingDetailController c, AuthController auth) {
    final d = c.detail;
    if (d == null || !auth.can(Perm.receiptsSend)) return null;
    // Paritas detail order kasir: [Cetak nota (outline)] [Kirim WA (hijau)],
    // dua tombol berbagi lebar rata. Kirim WA = pilih kontak sendiri di share
    // sheet (teks/gambar), sama dgn kasir.
    ButtonStyle shape(ButtonStyle s) => s.copyWith(
          minimumSize: const WidgetStatePropertyAll(Size(0, 48)),
          padding: const WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 8)),
          shape: WidgetStatePropertyAll(RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm))),
        );
    final printBtn = OutlinedButton.icon(
      style: shape(OutlinedButton.styleFrom(
        foregroundColor: BK.accent,
        backgroundColor: BK.card,
        side: const BorderSide(color: BK.accent, width: 1.3),
      )),
      onPressed: c.acting ? null : () => printBookingReceiptManual(context, d),
      icon: const Icon(Icons.print_outlined, size: 18),
      label: Text('Cetak nota',
          maxLines: 1, softWrap: false, overflow: TextOverflow.ellipsis,
          style: BKText.titleSm.copyWith(color: BK.accent)),
    );
    final waBtn = FilledButton.icon(
      style: shape(FilledButton.styleFrom(
        backgroundColor: BK.live,
        foregroundColor: Colors.white,
        elevation: 0,
      )),
      onPressed: c.acting ? null : () => shareBookingReceiptWa(context, d),
      icon: const Icon(Icons.chat_rounded, size: 18, color: Colors.white),
      label: Text('Kirim WA',
          maxLines: 1, softWrap: false, overflow: TextOverflow.ellipsis,
          style: BKText.titleSm.copyWith(color: Colors.white)),
    );
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        // Center dgn heightFactor:1 agar bar menyusut ke tinggi kontennya (tanpa
        // itu Center memuai vertikal di slot bottomNavigationBar → body kosong).
        // Lebar: HP penuh, tablet di-cap & ditengahkan.
        child: Center(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: Row(children: [
              Expanded(child: printBtn),
              const SizedBox(width: 10),
              Expanded(child: waBtn),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _body(BuildContext context, BookingDetail d) {
    final c = context.read<BookingDetailController>();
    final auth = context.watch<AuthController>();
    final disabled = c.acting;
    // Tarik-untuk-refresh: ambil status terbaru (mis. bukti bayar baru dari
    // customer) selama app belum punya push realtime.
    // Dibelah per orientasi: landscape (tablet) → dua panel (aksi kiri, info
    // kanan) full-screen seperti Kasir; portrait → satu kolom di-center.
    final head = <Widget>[
        // Hero seragam (kit) - chip status berkode-warna (sesi vs pembayaran
        // kini terbedakan), tile jadwal, footer timer sesi.
        DetailHero(
          title: d.customerName,
          subtitle: '${d.resourceName}${d.customerPhone.isNotEmpty ? ' · ${d.customerPhone}' : ''}',
          chips: [
            DetailHeroChip(_isOvertime(d) ? 'Lewat waktu' : d.sessionLabel, dot: _sessionDot(d)),
            DetailHeroChip(d.paymentLabel, dot: d.isPaymentSettled ? BK.live : BK.pend),
          ],
          tiles: d.hasSchedule
              ? [
                  DetailHeroTile(Icons.event_outlined, 'Tanggal', d.dateLabel),
                  DetailHeroTile(Icons.schedule, 'Jam', d.timeRangeLabel),
                ]
              : const [],
          footer: (d.isActive && d.endTime.isNotEmpty)
              ? Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .15), borderRadius: BorderRadius.circular(BK.rSm)),
                  child: SessionTimer(endIso: d.endTime),
                )
              : null,
        ),
        const SizedBox(height: 16),

        // Verifikasi bukti transfer - hanya yang boleh ubah booking.
        if (d.hasPendingVerification && auth.can(Perm.bookingsUpdate)) ...[
          Text('PERLU VERIFIKASI', style: BKText.small.copyWith(color: BK.crit, letterSpacing: 1)),
          const SizedBox(height: 8),
          for (final a in d.pendingAttempts)
            BKCard(
              border: BK.pend,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  const Icon(Icons.receipt_long, size: 18, color: BK.pend),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${a.methodLabel} · Rp${rupiah(a.amount)}', style: BKText.bodyStrong)),
                ]),
                if (a.referenceCode.isNotEmpty || a.payerNote.isNotEmpty)
                  Padding(padding: const EdgeInsets.only(top: 4), child: Text([if (a.referenceCode.isNotEmpty) 'Ref ${a.referenceCode}', if (a.payerNote.isNotEmpty) a.payerNote].join(' · '), style: BKText.hintN)),
                // Bukti bayar yang diupload customer - tap untuk lihat penuh.
                if (a.proofUrl.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  GestureDetector(
                    onTap: () => _showProof(context, a.proofUrl),
                    child: ClipRRect(borderRadius: BorderRadius.circular(BK.r10), child: Image.network(a.proofUrl, height: 170, width: double.infinity, fit: BoxFit.cover,
                        loadingBuilder: (ctx, child, prog) => prog == null ? child : Container(height: 170, alignment: Alignment.center, color: BK.card2, child: const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))),
                        errorBuilder: (_, _, _) => Container(height: 70, alignment: Alignment.center, color: BK.card2, child: const Text('Gagal memuat bukti bayar', style: BKText.captionN)))),
                  ),
                ],
                const SizedBox(height: 10),
                if (a.isBookinajaManaged)
                  Container(
                    padding: const EdgeInsets.all(11),
                    decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                    child: Text(
                      'Diverifikasi oleh tim Bookinaja, verifikasi manual tidak tersedia untuk QRIS Bookinaja.',
                      style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
                    ),
                  )
                else
                  Row(children: [
                    Expanded(child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.live, padding: const EdgeInsets.symmetric(vertical: 11)),
                      onPressed: disabled ? null : () => _run(context, () => c.verifyAttempt(a.id), 'Pembayaran diverifikasi'),
                      child: const Text('✓ Verifikasi', style: TextStyle(fontWeight: FontWeight.w700)))),
                    const SizedBox(width: 9),
                    Expanded(child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.critSoft, foregroundColor: BK.crit, padding: const EdgeInsets.symmetric(vertical: 11)),
                      onPressed: disabled ? null : () async {
                        final reason = await _askReason(context, 'Tolak bukti?', 'Alasan penolakan',
                            description: 'Bukti pembayaran ditolak dan customer perlu mengunggah ulang.',
                            hint: 'mis. nominal tidak sesuai, bukti buram',
                            confirmLabel: 'Tolak bukti', confirmColor: BK.crit);
                        if (reason != null && context.mounted) await _run(context, () => c.rejectAttempt(a.id, reason: reason), 'Bukti ditolak');
                      },
                      child: const Text('Tolak', style: TextStyle(fontWeight: FontWeight.w700)))),
                  ]),
              ]),
            ),
          const SizedBox(height: 14),
        ],

        if (d.isFinal)
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Icon(d.statusRaw == 'completed' ? Icons.check_circle_outline : Icons.cancel_outlined, color: d.statusRaw == 'completed' ? BK.live : BK.crit),
                const SizedBox(width: 10),
                Text(d.statusRaw == 'completed' ? 'Booking selesai' : 'Booking dibatalkan', style: const TextStyle(fontWeight: FontWeight.w700, color: BK.ink)),
              ]),
              if (d.statusRaw == 'cancelled' && d.cancellationReason.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('Alasan: ${d.cancellationReason}', style: BKText.bodySmN.copyWith(color: BK.ink2)),
              ],
              if (d.statusRaw == 'completed' && d.hasBalance) ...[
                const SizedBox(height: 8),
                Text('Masih ada sisa tagihan Rp${rupiah((d.grandTotal - d.paidAmount).clamp(0, d.grandTotal))}, lunasi di bawah.', style: BKText.bodySm.copyWith(color: BK.pend)),
              ],
              if (d.statusRaw == 'completed')
                GoogleReviewRequest(
                  placeId: d.tenantGooglePlaceId,
                  customerName: d.customerName,
                  customerPhone: d.customerPhone,
                  tenantName: d.tenantName,
                ),
            ]),
          ),
        // Jarak kartu final ↔ tombol aksi utama (Lunasi) di bawahnya.
        if (d.isFinal) const SizedBox(height: 12), // = space-y-3 web
        // Konteks: booking sedang menunggu DP dari customer.
        if (d.needsRefund) _needsRefundBanner(context, d, auth.can(Perm.posCashSettle) && !disabled),
        if (d.canRecordDeposit) _waitingDpBanner(d),

        // === AKSI UTAMA (state-driven): satu CTA paling relevan per state, di
        // atas & menonjol. "Konfirmasi" dihapus (mencatat DP otomatis confirm);
        // override diturunkan ke aksi sekunder agar tak mengundang skip DP. ===
        Builder(builder: (_) {
          final amountDueNow = d.depositAmount > 0 ? d.depositAmount : d.grandTotal;
          final outstanding = (d.grandTotal - d.paidAmount).clamp(0, d.grandTotal);
          Widget? primary;
          if (d.canRecordDeposit && auth.can(Perm.posCashSettle)) {
            primary = _primary('${d.depositActionLabel} · Rp${rupiah(amountDueNow)}', BK.accent,
                disabled ? null : () => _payDeposit(context, d));
          } else if (d.canStart && auth.can(Perm.sessionsStart)) {
            primary = _primary('Mulai sesi', BK.live, disabled ? null : () => _run(context, c.start, 'Sesi dimulai'));
          } else if (d.canCompleteAndSettle && auth.can(Perm.sessionsComplete) && auth.can(Perm.posCashSettle)) {
            // Sesi aktif + masih ada sisa: akhiri lalu langsung buka pelunasan
            // (backend hanya menerima pelunasan setelah sesi selesai).
            primary = _primary('Akhiri & lunasi · Rp${rupiah(outstanding)}',
                _isOvertime(d) ? BK.crit : BK.accent, disabled ? null : () => _completeAndSettle(context));
          } else if (d.canComplete && auth.can(Perm.sessionsComplete)) {
            primary = _primary('Akhiri sesi',
                _isOvertime(d) ? BK.crit : BK.accent, disabled ? null : () => _run(context, c.end, 'Sesi diakhiri'));
          } else if (d.canSettle && auth.can(Perm.posCashSettle)) {
            primary = _primary('Lunasi · Rp${rupiah(outstanding)}', BK.accent, disabled ? null : () => _paySettle(context, d));
          }
          return primary ?? const SizedBox.shrink();
        }),

        // === ALTERNATIF + AKSI CEPAT. Peta: tombol utama (state) → paling
        // banyak 1 link alternatif → baris ikon aksi cepat (hanya bila editor
        // "Rincian pesanan" tak tampil, agar tak dobel). Aksi admin/berisiko
        // (salin link, jadwal ulang, konfirmasi manual, no-show, batal, hapus)
        // ada di menu ⋯ AppBar → _menuActions. ===
        Builder(builder: (_) {
          Widget link(String label, VoidCallback onTap) => OutlinedButton(
                onPressed: disabled ? null : onTap,
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.ink,
                  side: const BorderSide(color: BK.line),
                  backgroundColor: BK.card,
                  minimumSize: const Size(0, 44),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
                child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
              );
          final alts = <Widget>[
            if (d.canCompleteAndSettle && auth.can(Perm.sessionsComplete) && auth.can(Perm.posCashSettle))
              link('Akhiri tanpa lunasi', () => _run(context, c.end, 'Sesi diakhiri')),
            if (d.canRecordDeposit && d.canConfirm && auth.can(Perm.bookingsConfirm))
              link('Kunci slot, ${d.depositTerm} menyusul', () => _run(context, c.confirm, 'Slot dikunci: ${d.depositTerm} tetap ditagih')),
            if (d.canOverrideDeposit && auth.can(Perm.sessionsStart))
              link('Mulai tanpa ${d.depositTerm}', () => _overrideDeposit(context)),
          ];
          final editorShown = d.canEditItems && auth.can(Perm.posOrderAdd);
          final quick = <(IconData, String, VoidCallback)>[
            if (d.isActive && !editorShown) ...[
              if (auth.can(Perm.sessionsExtend)) (Icons.more_time_rounded, 'Perpanjang', () => _extendSheet(context, d)),
              if (auth.can(Perm.posOrderAdd) && auth.sessionFnbEnabled) (Icons.restaurant_outlined, 'Menu', () => _fnbSheet(context, d)),
              if (auth.can(Perm.posOrderAdd) && auth.sessionAddonEnabled) (Icons.add_circle_outline, 'Add-on', () => _addonSheet(context, d)),
            ],
          ];
          if (alts.isEmpty && quick.isEmpty) return const SizedBox.shrink();
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            // Alternatif: tombol sekunder (outline) di bawah tombol utama.
            if (alts.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(children: [
                  for (int i = 0; i < alts.length; i++) ...[
                    if (i > 0) const SizedBox(width: 8),
                    Expanded(child: alts[i]),
                  ],
                ]),
              ),
            if (quick.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 2, bottom: 6),
                child: Row(children: [
                  for (int i = 0; i < quick.length; i++) ...[
                    if (i > 0) const SizedBox(width: 6),
                    Expanded(
                      child: InkWell(
                        borderRadius: BorderRadius.circular(BK.rSm),
                        onTap: disabled ? null : quick[i].$3,
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
                          child: Column(children: [
                            Icon(quick[i].$1, size: 18, color: BK.accent),
                            const SizedBox(height: 3),
                            Text(quick[i].$2, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.smallN.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                          ]),
                        ),
                      ),
                    ),
                  ],
                ]),
              ),
          ]);
        }),
    ];

    final info = <Widget>[
        // Rincian pesanan (F&B + add-on) - item sama digabung jadi satu baris.
        ...[
          Builder(builder: (_) {
            final lines = _aggregate(d.orderedLines);
            final editable = d.canEditItems && auth.can(Perm.posOrderAdd);
            final mainUnits = d.options.where((o) => o.isMainPackage).fold<int>(0, (n, o) => n + o.quantity);
            final reload = context.read<BookingDetailController>().load;
            Widget row(String label, String value, {TextStyle? style, Color? color}) => Padding(
                  padding: const EdgeInsets.symmetric(vertical: 5),
                  child: Row(children: [
                    Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: style ?? BKText.bodyMdN)),
                    const SizedBox(width: 10),
                    Text(value, style: (style ?? BKText.bodyMd).copyWith(color: color)),
                  ]),
                );
            // Potongan (promo/reward/poin) - tanpa ini total tampak tak cocok
            // dengan jumlah rincian.
            final hasDiscount = d.discountAmount > 0;
            final discLabel = d.promoCode.isNotEmpty
                ? 'Promo ${d.promoName.isNotEmpty ? d.promoName : d.promoCode}'
                : (d.loyaltyPointsUsed > 0 ? 'Tukar ${d.loyaltyPointsUsed} poin' : (d.loyaltyRewardValue > 0 ? 'Hadiah stempel' : 'Diskon'));
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              // Tambah item: grid tombol tepat di bawah tombol aksi, di atas seksi Tagihan.
              if (editable) ...[
                const SizedBox(height: 4),
                SizedBox(
                  width: double.infinity,
                  child: BookingItemsAdder(
                    d: d,
                    onChanged: reload,
                    fnbEnabled: auth.sessionFnbEnabled,
                    addonEnabled: auth.sessionAddonEnabled,
                    compact: true,
                  ),
                ),
              ],
              _sectionLabel('Tagihan'),
              BKCard(child: Column(children: [
              if (lines.isEmpty && !editable)
                Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text('Belum ada item', style: BKText.captionN)),
              // Baris item seragam: nama (+keterangan kecil) kiri, harga kanan
              // satu kolom. Aksi per item (ganti paket / kurangi) lewat tap baris
              // → sheet, jadi tak ada ikon yang menggeser kolom harga.
              for (final o in lines)
                Builder(builder: (_) {
                  final canSwap = editable && o.isMainPackage && o.baseQuantity > 0 && !o.postSession && o.id.isNotEmpty;
                  final canReduce = editable && o.id.isNotEmpty &&
                      (!o.isMainPackage || (mainUnits > 1 && o.quantity > o.baseQuantity));
                  final sub = [
                    if (o.quantity > 1 || o.isMainPackage) '${o.quantity} × Rp${rupiah((o.subtotal / (o.quantity > 0 ? o.quantity : 1)).round())}',
                    if (o.postSession) 'setelah sesi',
                  ].join(' · ');
                  final tappable = canSwap || canReduce;
                  return InkWell(
                    borderRadius: BorderRadius.circular(BK.r8),
                    onTap: !tappable
                        ? null
                        : () => _itemActions(context, d, o,
                            canSwap: canSwap, canReduce: canReduce, reload: reload),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(o.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMdN.copyWith(color: BK.ink)),
                            if (sub.isNotEmpty)
                              Padding(padding: const EdgeInsets.only(top: 2), child: Text(sub, style: BKText.hintN.copyWith(color: BK.ink3))),
                          ]),
                        ),
                        const SizedBox(width: 10),
                        Text('Rp${rupiah(o.subtotal)}', style: BKText.bodyMdN.copyWith(color: BK.ink, fontWeight: FontWeight.w600)),
                      ]),
                    ),
                  );
                }),
              // Satu kartu tagihan gaya struk: item → promo → Total → Dibayar → Sisa.
              // Hadiah terpasang & masih bisa dilepas → baris kaya di _RewardControl.
              if (hasDiscount &&
                  !(d.loyaltyRewardValue > 0 && !d.isFinal && !d.isCancelledStatus && auth.can(Perm.posOrderAdd)))
                row(discLabel, '− Rp${rupiah(d.discountAmount)}', style: BKText.bodySmN.copyWith(color: BK.ink2), color: BK.live),
              // Pasang / lepas hadiah stempel kapan saja selama booking belum selesai.
              if (auth.can(Perm.posOrderAdd)) _RewardControl(d: d, reload: reload),
              const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider(height: 1, color: BK.line)),
              row('Total', 'Rp${rupiah(d.grandTotal)}', style: BKText.bodyMd),
              row('Dibayar', '− Rp${rupiah(d.paidAmount.clamp(0, d.grandTotal))}', style: BKText.bodySmN.copyWith(color: BK.ink2), color: BK.ink2),
              const SizedBox(height: 10),
              // Blok Sisa bertint (oranye = masih ada sisa, hijau = lunas) → status
              // bayar terbaca sekilas, seperti kaki struk.
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: d.isPaymentSettled ? BK.liveSoft : BK.pendSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: d.isPaymentSettled
                    ? _totalRow('Sisa', 'Lunas', color: BK.live)
                    : _totalRow('Sisa', 'Rp${rupiah((d.grandTotal - d.paidAmount).clamp(0, d.grandTotal))}', color: BK.pend),
              ),
            ])),
            ]);
          }),
        ],

        // C1: "Sisa" = yang benar-benar belum dibayar (grandTotal − paid), bukan
        // balanceDue (yang di mode full = 0 by construction → tampil "Lunas" palsu).
        // "Lunas" hanya saat pembayaran benar-benar settled.
        if (d.depositOverrideActive && (d.depositOverrideReason.isNotEmpty || d.depositOverrideBy.isNotEmpty)) ...[
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Override DP', style: BKText.micro.copyWith(color: BK.pend, letterSpacing: 0.6)),
              const SizedBox(height: 3),
              Text([
                if (d.depositOverrideReason.isNotEmpty) d.depositOverrideReason else 'Sesi dijalankan tanpa DP.',
                if (d.depositOverrideBy.isNotEmpty) 'Disetujui ${d.depositOverrideBy}',
              ].join(' · '), style: BKText.captionN.copyWith(color: BK.ink2)),
            ]),
          ),
        ],

        if (d.customerNote.isNotEmpty) ...[
          _sectionLabel('Pesan pelanggan'),
          _customerNoteCard(d.customerNote),
        ],
        _sectionLabel('Catatan internal'),
        // Tampil bila ada jawaban, atau admin bisa mengisi (tenant punya pertanyaan).
        BookingAnswersCard(
          answers: d.formAnswers,
          bookingId: d.id,
          resourceId: d.resourceId,
          canEdit: auth.can(Perm.bookingsUpdate),
          onChanged: context.read<BookingDetailController>().load,
        ),
        _notesCard(context, d, disabled),

        // Riwayat pembayaran (attempt yang sudah diverifikasi / ditolak)
        if (d.historyAttempts.isNotEmpty) ...[
          _sectionLabel('Riwayat pembayaran'),
          BKCard(child: Column(children: [
            for (int i = 0; i < d.historyAttempts.length; i++) ...[
              if (i > 0) const Divider(height: 18, color: BK.line),
              _historyRow(context, d.historyAttempts[i]),
            ],
          ])),
        ],

        // Aturan harga fleksibel (happy hour/peak) - snapshot saat booking dibuat.
        if (d.ruleDiscount != 0 && d.ruleNames.isNotEmpty) ...[
          _sectionLabel('Aturan harga'),
          BKCard(child: Row(children: [
            Expanded(child: Text(d.ruleNames, style: BKText.bodyMdN)),
            Text(
              '${d.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(d.ruleDiscount.abs())}',
              style: BKText.bodyMd.copyWith(color: d.ruleDiscount < 0 ? BK.live : BK.ink),
            ),
          ])),
        ],

        // Timeline audit - komponen bersama (per-event ikon/warna + collapse).
        if (d.events.isNotEmpty) ...[
          _sectionLabel('Timeline'),
          DetailTimeline(entries: [for (final e in d.events) _bookingEntry(e)]),
        ],

    ];

    final cancel = <Widget>[]; // Batalkan dipindah ke menu ⋯ AppBar.

    // Layar review/aksi → satu panel lebih rapi hierarkinya (dua panel memecah
    // fokus). Di tablet cukup di-center & dibatasi lebar agar tak melar.
    const pad = EdgeInsets.fromLTRB(16, 4, 16, 24);
    final single = RefreshIndicator(
      onRefresh: c.load,
      child: ListView(
        padding: pad,
        physics: const AlwaysScrollableScrollPhysics(),
        children: [...head, ...info, ...cancel],
      ),
    );
    if (context.isTablet) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Spacer(),
          SizedBox(width: 720, child: single),
          const Spacer(),
        ],
      );
    }
    return single;
  }

  Future<void> _confirmCancel(BuildContext context) async {
    final c = context.read<BookingDetailController>();
    final res = await showDialog<({String reason, String refund})>(
      context: context,
      builder: (_) => _CancelDialog(
        customerName: c.detail?.customerName ?? fallback.customer,
        paidAmount: c.detail?.paidAmount ?? 0,
      ),
    );
    if (res != null && context.mounted) {
      await _run(context, () => c.cancel(reason: res.reason.trim(), refund: res.refund), 'Booking dibatalkan');
    }
  }

  Future<void> _confirmDelete(BuildContext context) async {
    final c = context.read<BookingDetailController>();
    final reason = await showDeleteTxnDialog(context, label: 'booking');
    if (reason == null || !context.mounted) return;
    final ok = await c.deleteBooking(reason: reason);
    if (!context.mounted) return;
    if (ok) {
      BkToast.success(context, 'Booking dihapus dari laporan');
      Navigator.of(context).pop(); // kembali ke daftar
    } else {
      BkToast.error(context, 'Gagal menghapus', subtitle: c.actionError);
    }
  }

  Future<void> _confirmNoShow(BuildContext context) async {
    final c = context.read<BookingDetailController>();
    final yes = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Tandai tidak hadir?'),
        content: Text('Booking ${c.detail?.customerName ?? fallback.customer} akan ditandai no-show. Pembayaran yang sudah masuk tidak berubah, pakai ini kalau customer tidak datang tanpa kabar.', style: BKText.bodyMdN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Kembali')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: BK.crit), onPressed: () => Navigator.pop(context, true), child: const Text('Ya, tandai')),
        ],
      ),
    );
    if (yes == true && context.mounted) {
      await _run(context, c.markNoShow, 'Booking ditandai tidak hadir');
    }
  }

  /// Pindah jadwal: pilih tanggal → jam mulai baru. Durasi dipertahankan sama
  /// seperti booking asal (geser jam/tanggal, bukan ubah lama sesi).
  Future<void> _rescheduleSheet(BuildContext context, BookingDetail d) async {
    final c = context.read<BookingDetailController>();
    final now = bizNow();
    final currentStart = d.startLocal ?? now;
    final duration = (d.endLocal != null && d.startLocal != null)
        ? d.endLocal!.difference(d.startLocal!)
        : const Duration(hours: 1);

    final date = await showDatePicker(
      context: context,
      initialDate: currentStart.isBefore(now) ? now : currentStart,
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !context.mounted) return;

    final time = await showBkTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(currentStart),
    );
    if (time == null || !context.mounted) return;

    final newStart = bizDate(date.year, date.month, date.day, time.hour, time.minute);
    final newEnd = newStart.add(duration);

    final reason = await _askReason(
      context,
      'Pindah jadwal',
      'Alasan',
      description: 'Jadwal baru: ${_fmtDate(newStart)} · ${_fmtTime(newStart)}–${_fmtTime(newEnd)}.',
      hint: 'mis. Customer minta geser jam',
      confirmLabel: 'Pindahkan jadwal',
    );
    if (reason == null || !context.mounted) return;

    await _run(context, () => c.reschedule(start: newStart, end: newEnd, reason: reason), 'Jadwal dipindah');
  }

  String _fmtDate(DateTime d) => '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';
  String _fmtTime(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  // Sesi aktif yang sudah melewati jam selesai → overtime (mengakhiri = urgent).
  bool _isOvertime(BookingDetail d) =>
      d.isActive && d.endLocal != null && d.endLocal!.isBefore(DateTime.now());

  // Warna titik chip sesi di hero: overtime=merah, aktif=hijau, lainnya=oranye.
  Color _sessionDot(BookingDetail d) =>
      !d.isActive ? BK.pend : (_isOvertime(d) ? BK.crit : BK.live);

  // Paritas kartu web: edit hanya dgn izin bookings.update; seluruh kartu
  // bisa ditap (bukan cuma ikon pensil).
  Widget _customerNoteCard(String note) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          color: BK.pendSoft,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: BK.pend.withValues(alpha: 0.35)),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.chat_bubble_outline_rounded, size: 17, color: BK.pend),
          const SizedBox(width: 10),
          Expanded(child: Text(note, style: BKText.bodyMdN.copyWith(color: BK.ink, height: 1.4))),
        ]),
      );

  Widget _notesCard(BuildContext context, BookingDetail d, bool disabled) {
    final canEdit = context.read<AuthController>().can(Perm.bookingsUpdate) && !disabled;
    final empty = d.internalNote.isEmpty;
    return BKCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: canEdit ? () => _editNote(context, d) : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Text(
                empty ? 'Belum ada catatan. Pakai ini untuk komunikasi antar-shift (mis. permintaan khusus customer).' : d.internalNote,
                style: BKText.bodySmN.copyWith(color: empty ? BK.ink3 : BK.ink2, height: 1.4, fontStyle: empty ? FontStyle.italic : FontStyle.normal),
              ),
            ),
            if (canEdit) ...[
              const SizedBox(width: 8),
              const Icon(Icons.edit_outlined, size: 18, color: BK.ink3),
            ],
          ]),
        ),
      ),
    );
  }

  Future<void> _editNote(BuildContext context, BookingDetail d) async {
    final c = context.read<BookingDetailController>();
    final note = await showAdaptiveSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: BK.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => _NoteDialog(initial: d.internalNote),
    );
    if (note != null && context.mounted) {
      await _run(context, () => c.updateNote(note.trim()), note.trim().isEmpty ? 'Catatan dihapus' : 'Catatan disimpan');
    }
  }

  // Label tombol anti-wrap: FittedBox+single-line → teks utuh & menyusut bila
  // sempit (mis. tombol dalam Row), tak jadi 2 baris yang terpotong bentuk pill.
  static Widget _btnLabel(String label) => FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(label, maxLines: 1, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w700)),
      );

  Widget _primary(String label, Color color, VoidCallback? onTap, {bool outline = false, String? hint}) {
    final button = SizedBox(
      width: double.infinity,
      child: outline
          ? OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: color, backgroundColor: BK.card, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
              onPressed: onTap, child: _btnLabel(label))
          : FilledButton(
              style: FilledButton.styleFrom(backgroundColor: color, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
              onPressed: onTap, child: _btnLabel(label)),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: hint == null
          ? button
          : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              button,
              Padding(padding: const EdgeInsets.only(top: 3, left: 4), child: Text(hint, style: BKText.smallN)),
            ]),
    );
  }

  // Gabung baris pesanan bernama sama → satu baris (qty & subtotal dijumlah),
  // urutan kemunculan pertama dipertahankan.
  List<OrderLine> _aggregate(List<OrderLine> items) {
    // Item sama digabung jadi satu baris; id = baris asli TERAKHIR (target "kurangi 1").
    final order = <String>[];
    final agg = <String, OrderLine>{};
    for (final o in items) {
      // Paket awal & tambahan setelah sesi dipisah agar "Ganti"/"−" tepat sasaran.
      final k = '${o.kind}::${o.name}::${o.postSession ? 'p' : ''}::${o.baseQuantity > 0 ? 'b' : ''}';
      final prev = agg[k];
      if (prev == null) {
        order.add(k);
        agg[k] = o;
      } else {
        agg[k] = OrderLine(
          name: o.name,
          quantity: prev.quantity + o.quantity,
          subtotal: prev.subtotal + o.subtotal,
          id: o.id.isNotEmpty ? o.id : prev.id,
          postSession: prev.postSession || o.postSession,
          kind: o.kind,
          itemType: o.itemType.isNotEmpty ? o.itemType : prev.itemType,
          baseQuantity: prev.baseQuantity + o.baseQuantity,
          resourceItemId: o.resourceItemId.isNotEmpty ? o.resourceItemId : prev.resourceItemId,
        );
      }
    }
    return [for (final k in order) agg[k]!];
  }

  Widget _sectionLabel(String t) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 18, 2, 10),
        child: DetailSectionHeader(t),
      );

  // Ikon+warna event timeline booking, di-infer dari judul (booking tak membawa
  // tipe terstruktur di UI) → tetap kaya & konsisten dgn timeline kasir.
  DetailTimelineEntry _bookingEntry(TimelineEvent e) {
    final t = e.title.toLowerCase();
    IconData icon;
    Color color;
    // Urutan & kata kunci SAMA dengan timelineMeta di web (booking-detail-view.tsx).
    if (t.contains('batal') || t.contains('cancel') || t.contains('tolak')) {
      (icon, color) = (Icons.block_rounded, BK.crit);
    } else if (t.contains('diganti')) {
      (icon, color) = (Icons.swap_horiz_rounded, BK.accent);
    } else if (t.contains('dikurangi') || t.contains('dihapus')) {
      (icon, color) = (Icons.remove_circle_outline_rounded, BK.pend);
    } else if (t.contains('ditambah') || t.contains('tambahan') || t.contains('add-on') || t.contains('menu')) {
      (icon, color) = (Icons.add_circle_outline_rounded, BK.accent);
    } else if (t.contains('perpanj')) {
      (icon, color) = (Icons.more_time_rounded, BK.accent);
    } else if (t.contains('diverifikasi')) {
      (icon, color) = (Icons.verified_rounded, BK.live);
    } else if (t.contains('bukti')) {
      (icon, color) = (Icons.payments_rounded, BK.pend);
    } else if (t.contains('lunas') || t.contains('bayar') || t.contains('pembayaran')) {
      (icon, color) = (Icons.account_balance_wallet_rounded, BK.live);
    } else if (t.contains('mulai')) {
      (icon, color) = (Icons.play_arrow_rounded, BK.live);
    } else if (t.contains('selesai') || t.contains('akhir')) {
      (icon, color) = (Icons.check_circle_rounded, BK.live);
    } else if (t.contains('konfirmasi')) {
      (icon, color) = (Icons.verified_rounded, BK.accent);
    } else if (t.contains('dp') || t.contains('deposit')) {
      (icon, color) = (Icons.payments_rounded, BK.pend);
    } else {
      (icon, color) = (Icons.history_rounded, BK.ink3);
    }
    final sub = [
      if (e.actorName.isNotEmpty) e.actorName else e.actorType,
      if (e.description.isNotEmpty) e.description,
    ].where((s) => s.isNotEmpty).join(' · ');
    return DetailTimelineEntry(icon: icon, color: color, title: e.title, subtitle: sub.isEmpty ? null : sub, time: _when(e.createdAt));
  }

  // Banner konteks saat booking menunggu DP - biar admin paham statusnya.
  // Customer sudah bayar tapi booking gugur (mis. kalah rebutan slot) → admin
  // wajib mengembalikan dana manual. Paritas web admin.
  Widget _needsRefundBanner(BuildContext context, BookingDetail d, bool canMark) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: BK.critSoft, borderRadius: BorderRadius.circular(BK.radius)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.currency_exchange_rounded, size: 18, color: BK.crit),
          const SizedBox(width: 10),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Perlu refund · Rp${rupiah(d.paidAmount)}', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.crit)),
            const SizedBox(height: 2),
            Text(
                d.needsRefundReason.isNotEmpty
                    ? '${d.needsRefundReason} Kembalikan dana ke pelanggan secara manual.'
                    : 'Pelanggan sudah membayar tapi booking tidak berlaku. Kembalikan dana ke pelanggan secara manual.',
                style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35)),
            if (canMark)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero),
                  onPressed: () => _confirmRefunded(context),
                  icon: const Icon(Icons.check_circle_outline_rounded, size: 16),
                  label: const Text('Tandai sudah direfund'),
                ),
              ),
          ])),
        ]),
      );

  Future<void> _confirmRefunded(BuildContext context) async {
    final res = await showBookingRefundSheet(context, context.read<BookingDetailController>().detail?.paidAmount ?? 0);
    if (res == null || !context.mounted) return;
    await _run(context, () => context.read<BookingDetailController>().markRefunded(method: res.method, note: res.note),
        'Refund ditandai selesai');
  }

  Future<void> _itemActions(BuildContext context, BookingDetail d, OrderLine o,
      {required bool canSwap, required bool canReduce, required Future<void> Function() reload}) async {
    final pick = await showAdaptiveSheet<String>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        decoration: const BoxDecoration(color: BK.card, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 12),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(o.name, style: BKText.title),
            const SizedBox(height: 8),
            if (canSwap)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.swap_horiz_rounded, color: BK.accent),
                title: Text('Ganti paket', style: BKText.bodyStrong),
                onTap: () => Navigator.pop(ctx, 'swap'),
              ),
            if (canReduce)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.remove_circle_outline_rounded, color: BK.crit),
                title: Text(o.quantity > 1 ? 'Kurangi 1' : 'Hapus item', style: BKText.bodyStrong.copyWith(color: BK.crit)),
                onTap: () => Navigator.pop(ctx, 'reduce'),
              ),
          ]),
        ),
      ),
    );
    if (!context.mounted || pick == null) return;
    if (pick == 'swap') {
      await showSwapPackageSheet(context, d: d, line: o, onChanged: reload);
    } else {
      await reduceBookingLine(
        context,
        bookingId: d.id,
        line: o,
        unitPrice: o.quantity > 0 ? (o.subtotal / o.quantity).round() : o.subtotal,
        onChanged: reload,
      );
    }
  }

  // Baris penutup kartu (Total / Sisa) - hierarki sama di semua kartu angka.
  Widget _totalRow(String l, String v, {Color color = BK.ink}) => Row(children: [
        Expanded(child: Text(l, style: BKText.bodyStrong)),
        Text(v, style: BKText.title.copyWith(color: color)),
      ]);

  Widget _waitingDpBanner(BookingDetail d) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(d.statusRaw == 'confirmed' ? Icons.lock_outline_rounded : Icons.hourglass_top_rounded, size: 18, color: BK.pend),
          const SizedBox(width: 10),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.statusRaw == 'confirmed'
                    ? 'Slot sudah dikunci'
                    : 'Menunggu ${d.depositTerm} · Rp${rupiah(d.depositAmount)}',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text(d.statusRaw == 'confirmed'
                    ? '${d.depositTerm} Rp${rupiah(d.depositAmount)} belum dibayar. Sesi bisa dimulai setelah ${d.depositTerm} masuk.'
                    : 'Customer bisa bayar & unggah bukti ${d.depositTerm} sendiri, atau catat pembayaran manual di bawah. Sesi belum bisa dimulai sampai ${d.depositTerm} masuk (atau di-override).',
                style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35)),
            // Batas auto-cancel (hold): lewat ini booking dilepas otomatis & slot
            // kembali kosong. Tak berlaku bila bukti sudah diajukan (nunggu verifikasi).
            // Expiry backend hanya menyasar status pending → setelah slot
            // dikunci (confirmed) peringatan ini tak berlaku lagi.
            if (d.statusRaw == 'pending' &&
                d.holdUntil != null &&
                d.holdUntil!.isAfter(DateTime.now()) &&
                d.paymentStatus != 'awaiting_verification') ...[
              const SizedBox(height: 6),
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.timer_outlined, size: 14, color: BK.pend),
                const SizedBox(width: 6),
                Expanded(
                    child: Text(
                        'Auto-batal bila belum dibayar sampai ${_fmtHold(d.holdUntil!)}, lewat itu slot kembali kosong.',
                        style: BKText.small.copyWith(color: BK.pend))),
              ]),
            ],
          ])),
        ]),
      );

  // Format batas hold (lokal) → "HH:mm", atau "d Mon HH:mm" bila beda hari.
  static String _fmtHold(DateTime d) {
    final hm = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    final now = bizNow();
    if (d.year == now.year && d.month == now.month && d.day == now.day) return hm;
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${mon[d.month - 1]} $hm';
  }

  // Satu baris riwayat pembayaran (verified/rejected) - bisa buka bukti lagi.
  Widget _historyRow(BuildContext context, PaymentAttempt a) {
    final ok = a.isVerified;
    final color = ok ? BK.live : BK.crit;
    final soft = ok ? BK.liveSoft : BK.critSoft;
    // Ada bukti → thumbnail langsung di baris & tap membuka gambar (seperti
    // semula). Tanpa bukti → ikon status & tap membuka detail (ref/catatan).
    final hasProof = a.proofUrl.isNotEmpty;
    return InkWell(
      onTap: () => hasProof ? _showProof(context, a.proofUrl) : _historyDetail(context, a),
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        hasProof
            ? ClipRRect(
                borderRadius: BorderRadius.circular(BK.r10),
                child: Image.network(
                  cdnImage(a.proofUrl, width: 120),
                  width: 42, height: 42, fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => Container(
                    width: 42, height: 42, color: BK.card2,
                    child: const Icon(Icons.broken_image_outlined, size: 18, color: BK.ink3),
                  ),
                ),
              )
            : Container(
                width: 42, height: 42,
                decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(BK.r10)),
                child: Icon(ok ? Icons.check_circle_outline : Icons.cancel_outlined, size: 20, color: color),
              ),
        const SizedBox(width: 11),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text('${a.methodLabel}${a.scopeLabel.isNotEmpty ? ' · ${a.scopeLabel}' : ''}', style: BKText.bodyMd)),
            Text('Rp${rupiah(a.amount)}', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
          ]),
          const SizedBox(height: 2),
          Text([
            if (a.stampIso.isNotEmpty) _stamp(a.stampIso),
            a.statusLabel,
          ].where((s) => s.isNotEmpty).join(' · '), style: BKText.hintN.copyWith(color: ok ? BK.ink3 : BK.crit)),
        ])),
      ]),
    );
  }

  Future<void> _historyDetail(BuildContext context, PaymentAttempt a) => showAdaptiveSheet<void>(
        context: context,
        backgroundColor: Colors.transparent,
        builder: (ctx) {
          Widget kv(String k, String v) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(width: 92, child: Text(k, style: BKText.captionN)),
                  Expanded(child: SelectableText(v, style: BKText.bodyMd)),
                ]),
              );
          return Container(
            decoration: const BoxDecoration(color: BK.card, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
            padding: const EdgeInsets.fromLTRB(18, 18, 18, 16),
            child: SafeArea(
              top: false,
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${a.methodLabel}${a.scopeLabel.isNotEmpty ? ' · ${a.scopeLabel}' : ''}', style: BKText.title),
                const SizedBox(height: 2),
                Text('Rp${rupiah(a.amount)}', style: BKText.h2),
                const SizedBox(height: 14),
                kv('Status', a.statusLabel),
                if (a.stampIso.isNotEmpty) kv('Waktu', _stamp(a.stampIso)),
                if (a.referenceCode.isNotEmpty) kv('Ref', a.referenceCode),
                if (a.payerNote.isNotEmpty) kv('Catatan', a.payerNote),
                if (a.adminNote.isNotEmpty) kv('Catatan admin', a.adminNote),
                if (a.proofUrl.isNotEmpty)
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.image_outlined, size: 18),
                      label: const Text('Lihat bukti'),
                      onPressed: () => _showProof(context, a.proofUrl),
                    ),
                  ),
              ]),
            ),
          );
        },
      );

  // Override DP: tombol sekunder (outline) - kelihatan jelas tapi tidak
  // sekuat CTA utama, dengan hint konsekuensinya.
  Future<void> _overrideDeposit(BuildContext context) async {
    final c = context.read<BookingDetailController>();
    final reason = await _askReason(
      context,
      'Mulai tanpa DP?',
      'Alasan',
      description: 'Sesi dijalankan tanpa DP. Pelunasan nanti memakai total penuh. Booking ini masih menunggu DP dari customer.',
      hint: 'mis. pelanggan lama, bayar nanti',
      confirmLabel: 'Ya, mulai tanpa DP',
      confirmColor: BK.pend,
    );
    if (reason != null && context.mounted) await _run(context, () => c.overrideDeposit(reason: reason), 'Override DP aktif, sesi bisa dimulai');
  }

  // Catat DP / pembayaran muka: langsung cash kalau tak ada metode manual,
  // kalau ada → sheet pilih metode (Tunai / transfer / e-wallet).
  // Selalu buka sheet pembayaran agar admin memilih metode (Tunai + metode non-
  // tunai yang dikonfigurasi, termasuk offline QRIS/EDC bila verifikasi manual) -
  // paritas dgn sheet POS. Tanpa metode non-tunai pun sheet tetap menawarkan
  // Tunai, jadi tak pernah lagi "catat diam-diam" tanpa pilihan metode.
  void _payDeposit(BuildContext context, BookingDetail d) =>
      _paymentSheet(context, d, 'deposit');

  // Akhiri sesi → muat ulang → buka sheet pelunasan dgn data terbaru.
  Future<void> _completeAndSettle(BuildContext context) async {
    final c = context.read<BookingDetailController>();
    await _run(context, c.end, 'Sesi diakhiri');
    final d = c.detail;
    if (!context.mounted || d == null || !d.canSettle) return;
    _paySettle(context, d);
  }

  void _paySettle(BuildContext context, BookingDetail d) =>
      _paymentSheet(context, d, 'settlement');

  // ISO → "dd Mmm HH:mm" (dipakai di riwayat pembayaran).
  static String _stamp(String iso) {
    final d = DateTime.tryParse(iso)?.biz;
    if (d == null) return '';
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${mon[d.month - 1]} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  // Jam kalau hari ini, "dd Mmm HH:mm" kalau lain hari - biar event lintas hari tak ambigu.
  static String _when(String iso) {
    final d = DateTime.tryParse(iso)?.biz;
    if (d == null) return '';
    final hm = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    final now = bizNow();
    if (d.year == now.year && d.month == now.month && d.day == now.day) return hm;
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${mon[d.month - 1]} $hm';
  }

  /// Sheet perpanjang sesi (mengikuti web): pilih tambahan durasi dengan
  /// preview jam selesai + biaya, opsi yang bentrok jadwal berikutnya dikunci.
  Future<void> _extendSheet(BuildContext context, BookingDetail d) async {
    final c = context.read<BookingDetailController>();
    final catalog = context.read<CatalogRepository>();
    final pick = await showAdaptiveSheet<ExtendPick>(
      context: context, backgroundColor: BK.bg, isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => ExtendSheet(
        detail: d,
        allowPackages: true,
        loadBusy: (date) async => (await catalog.availability(d.resourceId, date)).busy,
      ),
    );
    if (pick != null && pick.count > 0 && context.mounted) {
      await _run(context, () => c.extend(pick.count, itemId: pick.itemId), 'Sesi diperpanjang ${pick.label}');
    }
  }

  Future<void> _fnbSheet(BuildContext context, BookingDetail d) async {
    final c = context.read<BookingDetailController>();
    final repo = context.read<PosRepository>();
    var menu = <MenuItem>[];
    final cart = await showAdaptiveSheet<List<({String id, int qty})>>(
      context: context, backgroundColor: BK.bg, isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => CartPickerSheet<MenuItem>(
        title: 'Tambah Menu',
        load: () async => menu = await repo.listMenu(),
        idOf: (m) => m.id, labelOf: (m) => m.name, priceOf: (m) => m.price,
        categoryOf: (m) => m.category,
      ),
    );
    if (cart == null || cart.isEmpty || !context.mounted) return;
    // Menu ber-opsi/varian (Gelas/Cup, ukuran) → pilih dulu, paritas kasir.
    final picked = await resolveMenuOptions(context, cart, menu);
    if (picked != null && picked.isNotEmpty && context.mounted) {
      final n = picked.fold(0, (s, e) => s + e.qty);
      await _run(context, () => c.addFnbItems(picked), '$n item menu ditambahkan');
    }
  }

  Future<void> _addonSheet(BuildContext context, BookingDetail d) async {
    final c = context.read<BookingDetailController>();
    final repo = context.read<CatalogRepository>();
    final picked = await showAdaptiveSheet<List<({String id, int qty})>>(
      context: context, backgroundColor: BK.bg, isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => CartPickerSheet<Addon>(
        title: 'Tambah add-on',
        load: () async {
          final all = await repo.addonsCatalog();
          final match = all.where((a) => a.resourceId == d.resourceId).toList();
          return match.isEmpty ? all : match;
        },
        idOf: (a) => a.itemId, labelOf: (a) => a.name, priceOf: (a) => a.price,
      ),
    );
    if (picked != null && picked.isNotEmpty && context.mounted) {
      final n = picked.fold(0, (s, e) => s + e.qty);
      await _run(context, () => c.addAddonItems(picked), '$n add-on ditambahkan');
    }
  }

  /// Satu sheet pembayaran: Tunai (langsung lunas) · metode OFFLINE non-tunai
  /// (QRIS statis/Debit EDC → langsung verified di backend) · metode ONLINE manual
  /// (transfer/e-wallet + bukti → attempt awaiting_verification).
  Future<void> _paymentSheet(BuildContext context, BookingDetail d, String scope) async {
    final c = context.read<BookingDetailController>();
    // Pelunasan = total - dibayar (balanceDue = total - DP, kurang bila DP belum masuk).
    final amount = scope == 'settlement' ? (d.grandTotal - d.paidAmount).clamp(0, d.grandTotal) : d.depositAmount;
    final title = scope == 'settlement' ? 'Lunasi pembayaran' : 'Catat ${d.depositTerm}';
    final result = await showAdaptiveSheet<({String method, String proofUrl, String note, bool isCash, int amount})>(
      context: context, backgroundColor: BK.card, isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (sheetCtx) => _ManualPaySheet(controller: c, title: title, amount: amount, methods: d.manualMethods, editableAmount: scope == 'deposit', maxAmount: d.grandTotal),
    );
    if (result == null || !context.mounted) return;
    // DP: nominal boleh diubah (uang yg benar-benar diterima) → 0 = sesuai DP booking.
    final dpOverride = scope == 'deposit' && result.amount != amount ? result.amount : 0;
    if (result.isCash) {
      await _run(context, scope == 'settlement' ? c.settle : () => c.recordDeposit(amount: dpOverride),
          scope == 'settlement' ? 'Pembayaran lunas' : '${d.depositTerm} dicatat',
          cashSettled: scope == 'settlement' ? amount : result.amount, bookingId: d.id);
    } else {
      // Dicatat admin lewat sheet ini → backend menandai LANGSUNG verified/lunas
      // (apa pun metodenya), foto bukti jadi arsip opsional. Tak ada langkah
      // "menunggu verifikasi" untuk pembayaran yang dicatat admin.
      await _run(context, () => c.submitManualPayment(scope: scope, method: result.method, proofUrl: result.proofUrl, note: result.note, amount: dpOverride),
          'Pembayaran dicatat');
    }
  }
}

/// Sheet catat pembayaran manual: pilih metode + foto bukti opsional (admin).
class _ManualPaySheet extends StatefulWidget {
  final BookingDetailController controller;
  final String title;
  final int amount;
  final List<PaymentMethodOption> methods;
  // DP: nominal boleh diubah admin (uang yg benar-benar diterima), maks total booking.
  final bool editableAmount;
  final int maxAmount;
  const _ManualPaySheet({required this.controller, required this.title, required this.amount, required this.methods, this.editableAmount = false, this.maxAmount = 0});
  @override
  State<_ManualPaySheet> createState() => _ManualPaySheetState();
}

class _ManualPaySheetState extends State<_ManualPaySheet> {
  final _picker = ImagePicker();
  final _note = TextEditingController();
  final _cashCtrl = TextEditingController(); // "uang diterima" (tunai) - hitung kembalian
  String? _method;
  String? _proofPath; // path lokal foto yang dipilih
  String? _proofUrl; // url setelah terunggah
  bool _uploading = false;
  bool _showNote = false; // catatan admin dikolaps sampai diminta
  String? _error;

  // Uang diterima & kembalian (tunai) - pola PosPaymentSheet. cashReceived 0 =
  // "uang pas" (lewati); bila diisi harus >= total sebelum konfirmasi.
  int get _cashReceived => parseThousands(_cashCtrl.text);
  late final _amountCtrl = TextEditingController(text: rupiah(widget.amount));
  bool _editingAmount = false; // nominal DP dikunci; buka lewat ikon pensil
  int get _amount => widget.editableAmount ? parseThousands(_amountCtrl.text) : widget.amount;
  bool get _amountInvalid => widget.editableAmount && (_amount <= 0 || (widget.maxAmount > 0 && _amount > widget.maxAmount));
  int get _change => _cashReceived - _amount;

  @override
  void dispose() {
    _note.dispose();
    _cashCtrl.dispose();
    _amountCtrl.dispose();
    super.dispose();
  }

  // Ikon per kategori metode (bank/e-wallet/QRIS) untuk pindai cepat.
  IconData _methodIcon(PaymentMethodOption m) {
    final c = '${m.category} ${m.code}'.toLowerCase();
    if (c.contains('qris') || c.contains('qr')) return Icons.qr_code_2;
    if (c.contains('wallet') || c.contains('ewallet') || c.contains('gopay') || c.contains('ovo') || c.contains('dana') || c.contains('shopee')) return Icons.account_balance_wallet_outlined;
    if (c.contains('bank') || c.contains('transfer') || c.contains('va')) return Icons.account_balance_outlined;
    return Icons.payments_outlined;
  }

  Future<void> _pick(ImageSource source) async {
    try {
      final x = await _picker.pickImage(source: source, imageQuality: 70, maxWidth: 1600);
      if (x == null) return;
      setState(() {
        _proofPath = x.path;
        _proofUrl = null;
        _uploading = true;
        _error = null;
      });
      final url = await widget.controller.uploadProof(x.path);
      if (!mounted) return;
      setState(() {
        _uploading = false;
        if (url != null) {
          _proofUrl = url;
        } else {
          _proofPath = null;
          _error = 'Gagal mengunggah foto. Coba lagi.';
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _proofPath = null;
        _error = 'Gagal mengambil foto.';
      });
    }
  }

  Future<void> _pickSource() async {
    final source = await pickImageSource(context, title: 'Unggah bukti bayar');
    if (source != null) _pick(source);
  }

  static const _cashCode = '__cash__';

  @override
  Widget build(BuildContext context) {
    final isCash = _method == _cashCode;
    // Tunai: bila "uang diterima" diisi, tak boleh kurang dari total.
    final cashShort = isCash && _cashReceived > 0 && _change < 0;
    final canSubmit = _method != null && !_uploading && !cashShort && !_amountInvalid;
    // Tinggi di-cap & CTA dipatok (di luar scroll) agar "Catat pembayaran" selalu
    // terjangkau walau metode banyak / field terbuka / keyboard naik.
    final maxH = MediaQuery.of(context).size.height * 0.9;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 10),
          Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4))),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 14, 18, 10),
            child: Row(children: [
              Text(widget.title, style: BKText.t17),
            ]),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(widget.editableAmount ? 'Nominal DP diterima' : 'Total tagihan', style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
                    const SizedBox(height: 2),
                    if (!widget.editableAmount)
                      Text('Rp${rupiah(widget.amount)}', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink))
                    else ...[
                      Row(children: [
                        const Text('Rp', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: !_editingAmount
                              ? Text(rupiah(_amount), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink))
                              : TextField(
                            autofocus: true,
                            controller: _amountCtrl,
                            keyboardType: TextInputType.number,
                            inputFormatters: const [ThousandsInputFormatter()],
                            onChanged: (_) => setState(() {}),
                            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink),
                            decoration: const InputDecoration(isDense: true, border: InputBorder.none, contentPadding: EdgeInsets.zero),
                          ),
                        ),
                        if (!_editingAmount)
                          IconButton(
                            tooltip: 'Ubah nominal DP',
                            visualDensity: VisualDensity.compact,
                            onPressed: () => setState(() => _editingAmount = true),
                            icon: const Icon(Icons.edit_outlined, size: 18, color: BK.accent),
                          ),
                      ]),
                      const SizedBox(height: 4),
                      Text(
                        _amountInvalid
                            ? (_amount <= 0 ? 'Nominal DP wajib diisi' : 'Melebihi total booking Rp${rupiah(widget.maxAmount)}')
                            : _amount != widget.amount
                                ? 'DP booking Rp${rupiah(widget.amount)} → disesuaikan jadi Rp${rupiah(_amount)}'
                                : 'Ubah bila uang yang diterima berbeda dari DP booking.',
                        style: BKText.smallN.copyWith(color: _amountInvalid ? BK.crit : BK.ink2),
                      ),
                    ],
                  ]),
                ),
                const SizedBox(height: 18),
                Text('METODE PEMBAYARAN', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 0.4)),
                const SizedBox(height: 10),
                _methodSelector(isCash),
                // Tunai: input uang diterima + kembalian (pola POS).
                if (isCash) ...[const SizedBox(height: 16), ..._cashFields()],
                // Foto bukti + catatan hanya relevan untuk pembayaran non-tunai.
                if (_method != null && !isCash) ...[const SizedBox(height: 16), ..._proofNoteFields()],
              ]),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: canSubmit ? () => Navigator.pop(context, (method: isCash ? '' : _method!, proofUrl: _proofUrl ?? '', note: isCash ? '' : _note.text.trim(), isCash: isCash, amount: _amount)) : null,
                  child: Text(_uploading ? 'Mengunggah foto…' : 'Catat pembayaran', style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }

  /// Selektor adaptif: ≤3 metode (termasuk Tunai) = tile penuh; >3 = Tunai
  /// primer + grid chip 2-kolom agar ringkas walau tenant punya banyak metode.
  Widget _methodSelector(bool isCash) {
    final cashTile = _methodTile(
      icon: Icons.payments_rounded, label: 'Tunai (cash)', selected: isCash,
      onTap: () => setState(() => _method = _cashCode),
    );
    if (1 + widget.methods.length <= 3) {
      return Column(children: [
        cashTile,
        for (final m in widget.methods)
          _methodTile(
            icon: _methodIcon(m), label: m.displayName,
            subtitle: 'Bukti opsional · langsung tercatat',
            selected: _method == m.code,
            onTap: () => setState(() => _method = m.code),
          ),
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      cashTile,
      const SizedBox(height: 2),
      _methodGrid(widget.methods),
      const SizedBox(height: 8),
      Row(children: const [
        Icon(Icons.info_outline_rounded, size: 13, color: BK.ink3),
        SizedBox(width: 6),
        Expanded(
          child: Text('Metode non-tunai: bukti opsional · langsung tercatat',
              style: BKText.smallN),
        ),
      ]),
    ]);
  }

  Widget _methodGrid(List<PaymentMethodOption> list) {
    final rows = <Widget>[];
    for (var i = 0; i < list.length; i += 2) {
      rows.add(Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(children: [
          Expanded(child: _methodChip(list[i])),
          const SizedBox(width: 8),
          Expanded(child: i + 1 < list.length ? _methodChip(list[i + 1]) : const SizedBox.shrink()),
        ]),
      ));
    }
    return Column(children: rows);
  }

  Widget _methodChip(PaymentMethodOption m) {
    final on = _method == m.code;
    return GestureDetector(
      onTap: () => setState(() => _method = m.code),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.4 : 1),
        ),
        child: Row(children: [
          Icon(_methodIcon(m), size: 18, color: on ? BK.accent : BK.ink2),
          const SizedBox(width: 8),
          Expanded(
            child: Text(m.displayName,
                maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.bodyMd.copyWith(color: on ? BK.accent : BK.ink)),
          ),
          if (on) const Icon(Icons.check_circle_rounded, size: 16, color: BK.accent),
        ]),
      ),
    );
  }

  /// Uang diterima + kembalian (tunai) - paritas dengan PosPaymentSheet. Chip
  /// cepat mengisi field; kembalian dihitung real-time. Opsional (uang pas).
  List<Widget> _cashFields() {
    final change = _change;
    final selected = _cashReceived;
    return [
      Text('Uang diterima (opsional)', style: BKText.caption.copyWith(fontWeight: FontWeight.w700)),
      const SizedBox(height: 8),
      TextField(
        controller: _cashCtrl,
        keyboardType: TextInputType.number,
        inputFormatters: const [ThousandsInputFormatter()],
        onChanged: (_) => setState(() {}),
        style: BKText.h2,
        decoration: InputDecoration(
          isDense: true,
          hintText: 'Ketik jumlah uang',
          hintStyle: BKText.bodyLg.copyWith(color: BK.ink3),
          filled: true,
          fillColor: BK.bg,
          prefixIcon: Padding(
            padding: const EdgeInsets.only(left: 14, right: 6),
            child: Text('Rp', style: BKText.title.copyWith(color: BK.ink2)),
          ),
          prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent, width: 1.5)),
        ),
      ),
      const SizedBox(height: 8),
      SizedBox(
        height: 40,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: EdgeInsets.zero,
          children: [
            for (final v in _quickCash()) ...[_cashChip(v, selected == v), const SizedBox(width: 8)],
          ],
        ),
      ),
      if (_cashReceived > 0) ...[
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: change >= 0 ? BK.bg : const Color(0x14D14D4D), // design-ok: aksen varian one-off
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: change >= 0 ? BK.line : BK.crit),
          ),
          child: Row(children: [
            Text(change >= 0 ? 'Kembalian' : 'Uang kurang', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
            const Spacer(),
            Text('Rp${rupiah(change.abs())}', style: BKText.h2.copyWith(color: change >= 0 ? BK.ink : BK.crit)),
          ]),
        ),
      ],
    ];
  }

  /// Chip nominal uang diterima - tap untuk pilih, tap lagi untuk batal.
  Widget _cashChip(int value, bool on) {
    return GestureDetector(
      onTap: () => setState(() => _cashCtrl.text = on ? '' : rupiah(value)),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.4 : 1),
        ),
        child: Text('Rp${rupiah(value)}', style: BKText.bodyMd.copyWith(color: on ? BK.accent : BK.ink)),
      ),
    );
  }

  /// Saran nominal: uang pas + pembulatan ke atas (5k/10k/20k/50k/100k).
  List<int> _quickCash() {
    final t = _amount;
    final out = <int>{t};
    for (final step in [5000, 10000, 20000, 50000, 100000]) {
      final rounded = ((t / step).ceil()) * step;
      if (rounded > t) out.add(rounded);
    }
    final list = out.toList()..sort();
    return list.take(4).toList();
  }

  /// Bukti & catatan (opsional) dikolaps jadi chip - tak lagi memakan ~200px.
  List<Widget> _proofNoteFields() {
    final hasProof = _proofUrl != null && _proofPath != null;
    return [
      Row(children: [
        Expanded(
          child: _uploading
              ? _uploadingChip()
              : hasProof
                  ? _proofAttached()
                  : _attachProofButton(),
        ),
        if (!_showNote && _note.text.isEmpty) ...[
          const SizedBox(width: 8),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.ink2, side: const BorderSide(color: BK.line),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            ),
            onPressed: () => setState(() => _showNote = true),
            icon: const Icon(Icons.notes_rounded, size: 16),
            label: Text('Catatan', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
          ),
        ],
      ]),
      if (_error != null)
        Padding(padding: const EdgeInsets.only(top: 6), child: Text(_error!, style: BKText.captionN.copyWith(color: BK.crit))),
      if (_showNote || _note.text.isNotEmpty) ...[
        const SizedBox(height: 10),
        TextField(
          controller: _note,
          maxLines: 2,
          autofocus: _showNote && _note.text.isEmpty,
          textCapitalization: TextCapitalization.sentences,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            hintText: 'mis. transfer BCA a.n. Budi, ref 8821',
            isDense: true,
            filled: true, fillColor: BK.bg,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
          ),
        ),
      ],
    ];
  }

  Widget _attachProofButton() => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.ink2, side: const BorderSide(color: BK.line),
          padding: const EdgeInsets.symmetric(vertical: 12), alignment: Alignment.center,
        ),
        onPressed: _pickSource,
        icon: const Icon(Icons.add_a_photo_outlined, size: 17),
        label: Text('Lampirkan bukti (opsional)', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
      );

  Widget _uploadingChip() => Container(
        padding: const EdgeInsets.symmetric(vertical: 13),
        alignment: Alignment.center,
        decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
        child: const Row(mainAxisSize: MainAxisSize.min, children: [
          SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
          SizedBox(width: 10),
          Text('Mengunggah…', style: BKText.bodySm),
        ]),
      );

  Widget _proofAttached() => Container(
        padding: const EdgeInsets.all(6),
        decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
        child: Row(children: [
          GestureDetector(
            onTap: _pickSource,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(BK.r8),
              child: Image.file(File(_proofPath!), width: 40, height: 40, fit: BoxFit.cover),
            ),
          ),
          const SizedBox(width: 10),
          const Expanded(
            child: Text('Bukti terlampir · ketuk untuk ganti',
                maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.bodySm),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
            onPressed: () => setState(() { _proofPath = null; _proofUrl = null; }),
          ),
        ]),
      );

  Widget _methodTile({required IconData icon, required String label, String? subtitle, required bool selected, required VoidCallback onTap}) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            decoration: BoxDecoration(
              color: selected ? BK.accentSoft : BK.bg,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: selected ? BK.accent : BK.line, width: selected ? 1.4 : 1),
            ),
            child: Row(children: [
              Icon(icon, size: 20, color: selected ? BK.accent : BK.ink2),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(label, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700, color: selected ? BK.accent : BK.ink)),
                  if (subtitle != null) Text(subtitle, style: BKText.smallN),
                ]),
              ),
              Icon(selected ? Icons.check_circle_rounded : Icons.circle_outlined, size: 20, color: selected ? BK.accent : BK.ink3),
            ]),
          ),
        ),
      );

}

/// Editor catatan internal - PARITAS NoteDialog web (components/booking/
/// note-dialog.tsx): judul + ikon gembok "Hanya terlihat tim", textarea fokus
/// otomatis, penghitung 0/500, Simpan aktif hanya bila berubah, "Hapus catatan"
/// bila sudah ada isi. Return: null = batal, String (bisa '') = simpan.
/// Controller di State sendiri agar dispose aman setelah animasi tutup.
class _NoteDialog extends StatefulWidget {
  final String initial;
  const _NoteDialog({required this.initial});

  @override
  State<_NoteDialog> createState() => _NoteDialogState();
}

const int _kNoteMax = 500;

class _NoteDialogState extends State<_NoteDialog> {
  late final TextEditingController _ctrl = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = _ctrl.text;
    final changed = text.trim() != widget.initial.trim();
    final hasInitial = widget.initial.trim().isNotEmpty;
    return Padding(
      // Naik bersama keyboard (bottom sheet); di tablet Dialog sudah menanganinya.
      padding: EdgeInsets.only(bottom: isTabletDevice(context) ? 0 : MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (!isTabletDevice(context))
            Center(
              child: Container(
                width: 36,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
              ),
            ),
          Text('Catatan internal', style: BKText.title),
          const SizedBox(height: 4),
          Row(children: [
            const Icon(Icons.lock_outline_rounded, size: 14, color: BK.ink3),
            const SizedBox(width: 5),
            Expanded(child: Text('Hanya terlihat tim, tidak oleh pelanggan.', style: BKText.captionN)),
          ]),
          const SizedBox(height: 14),
          TextField(
            controller: _ctrl,
            autofocus: true,
            minLines: 4,
            maxLines: 8,
            maxLength: _kNoteMax,
            onChanged: (_) => setState(() {}),
            textCapitalization: TextCapitalization.sentences,
            style: BKText.bodyN,
            decoration: InputDecoration(
              hintText: 'Contoh: Customer bawa anak kecil, titip kursi tambahan.',
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.all(14),
              counterStyle: BKText.captionN,
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: const BorderSide(color: BK.line)),
              focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: const BorderSide(color: BK.accent, width: 1.5)),
            ),
          ),
          const SizedBox(height: 8),
          Row(children: [
            if (hasInitial)
              TextButton(
                style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero),
                onPressed: () => Navigator.pop(context, ''),
                child: const Text('Hapus catatan'),
              ),
            const Spacer(),
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Batal')),
            const SizedBox(width: 6),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: changed ? () => Navigator.pop(context, _ctrl.text) : null,
              child: const Text('Simpan'),
            ),
          ]),
        ]),
      ),
    );
  }
}

/// Dialog konfirmasi batalkan booking (+ alasan opsional). Controller di State
/// sendiri agar dispose aman setelah animasi tutup. Return: null = Kembali,
/// String (bisa kosong) = konfirmasi batalkan dengan alasan tsb.
class _CancelDialog extends StatefulWidget {
  final String customerName;
  final int paidAmount;
  const _CancelDialog({required this.customerName, required this.paidAmount});

  @override
  State<_CancelDialog> createState() => _CancelDialogState();
}

class _CancelDialogState extends State<_CancelDialog> {
  final TextEditingController _ctrl = TextEditingController();
  // Sudah ada uang masuk → admin pilih: kembalikan dana (Perlu refund) / hangus.
  String _refund = 'full';

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Batalkan booking?'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Booking ${widget.customerName} akan dibatalkan. Hanya berlaku untuk booking yang belum dimulai.', style: BKText.bodyMdN),
        // D4: kalau ada pembayaran masuk, jelaskan nasibnya (tak auto-refund).
        if (widget.paidAmount > 0) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r8)),
            child: Text(
              'Pelanggan sudah bayar Rp${rupiah(widget.paidAmount)}. Uangnya:',
              style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35),
            ),
          ),
          const SizedBox(height: 6),
          _choice('full', 'Kembalikan dana', 'Masuk "Perlu refund" sampai ditandai sudah direfund.'),
          _choice('forfeit', 'Hangus', 'Tetap jadi pendapatan bisnis (mis. batal mendadak).'),
        ],
        const SizedBox(height: 14),
        TextField(controller: _ctrl, maxLines: 2, textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(labelText: 'Alasan (opsional)', hintText: 'mis. Customer minta reschedule', border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)), isDense: true)),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Kembali')),
        FilledButton(style: FilledButton.styleFrom(backgroundColor: BK.crit), onPressed: () => Navigator.pop(context, (reason: _ctrl.text, refund: widget.paidAmount > 0 ? _refund : '')), child: const Text('Ya, batalkan')),
      ],
    );
  }

  Widget _choice(String value, String label, String hint) {
    final on = _refund == value;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r8),
      onTap: () => setState(() => _refund = value),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(on ? Icons.radio_button_checked : Icons.radio_button_off, size: 20, color: on ? BK.accent : BK.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: BKText.bodyStrong),
              Text(hint, style: BKText.smallN),
            ]),
          ),
        ]),
      ),
    );
  }
}


/// Tombol pasang/lepas hadiah stempel di kartu Tagihan. "Lepas" muncul bila
/// booking memakai hadiah & belum selesai; "Pakai hadiah stempel" muncul bila
/// booking tanpa potongan lain dan pelanggan punya hadiah yang tersedia.
class _RewardControl extends StatefulWidget {
  const _RewardControl({required this.d, required this.reload});
  final BookingDetail d;
  final Future<void> Function() reload;
  @override
  State<_RewardControl> createState() => _RewardControlState();
}

class _RewardControlState extends State<_RewardControl> {
  bool _ready = false;
  int _value = 0;
  String _label = '';
  bool _busy = false;
  String _checkedKey = '';

  bool get _attached => widget.d.loyaltyRewardValue > 0;
  bool get _open => !widget.d.isFinal && !widget.d.isCancelledStatus;
  bool get _canAttach =>
      _open && !_attached && widget.d.discountAmount <= 0 && widget.d.customerId.isNotEmpty && widget.d.grandTotal > 0;

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void didUpdateWidget(covariant _RewardControl old) {
    super.didUpdateWidget(old);
    _check();
  }

  Future<void> _check() async {
    final key = '${widget.d.customerId}|${widget.d.discountAmount}|${widget.d.loyaltyRewardValue}|${widget.d.statusRaw}';
    if (key == _checkedKey) return;
    _checkedKey = key;
    if (!_canAttach) {
      if (_ready) setState(() => _ready = false);
      return;
    }
    final info = await context.read<BookingRepository>().pointsBalance(widget.d.customerId);
    if (!mounted) return;
    setState(() {
      _ready = info.rewardReady;
      _value = info.rewardValue;
      _label = info.rewardLabel;
    });
  }

  Future<bool?> _confirm(String title, String message, String okLabel) => showDialog<bool>(
        context: context,
        builder: (ctx) => BkDialog(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.title),
            const SizedBox(height: 8),
            Text(message, style: BKText.bodySm.copyWith(color: BK.ink2, height: 1.4)),
            const SizedBox(height: 18),
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal'))),
              const SizedBox(width: 10),
              Expanded(child: FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(okLabel))),
            ]),
          ]),
        ),
      );

  Future<void> _run(bool attach) async {
    if (attach) {
      final ok = await _confirm('Pakai hadiah stempel?',
          '${_label.isNotEmpty ? '$_label · ' : ''}potongan maks Rp${rupiah(_value)} dipasang ke booking ini. '
          'Stempel baru dipotong saat booking selesai & lunas; hadiah bisa dilepas lagi sebelum itu.',
          'Pakai hadiah');
      if (ok != true || !mounted) return;
    } else {
      final ok = await _confirm('Lepas hadiah stempel?',
          'Potongan Rp${rupiah(widget.d.loyaltyRewardValue)} dihapus dari tagihan dan hadiah kembali bisa dipakai di booking lain.',
          'Lepas hadiah');
      if (ok != true || !mounted) return;
    }
    setState(() => _busy = true);
    final repo = context.read<BookingRepository>();
    final toast = BkToast.loading(context, 'Memproses…');
    try {
      if (attach) {
        await repo.attachLoyaltyReward(widget.d.id);
      } else {
        await repo.detachLoyaltyReward(widget.d.id);
      }
      await widget.reload();
      toast.success(attach ? 'Hadiah stempel dipakai' : 'Hadiah dilepas, bisa dipakai di booking lain');
    } catch (e) {
      final s = '$e';
      toast.error(s.startsWith('Exception: ') ? s.substring(11) : s);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // Kartu kecil bertint hijau: ikon hadiah · judul + keterangan · aksi kanan.
  Widget _tile({required String title, required String sub, String? amount, required Widget action}) => Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.fromLTRB(10, 10, 6, 10),
        decoration: BoxDecoration(
          color: BK.liveSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.live.withValues(alpha: .25)),
        ),
        child: Row(children: [
          Container(
            width: 34,
            height: 34,
            decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
            child: const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodySmN.copyWith(color: BK.ink, fontWeight: FontWeight.w700)),
              const SizedBox(height: 2),
              Text(sub, maxLines: 2, overflow: TextOverflow.ellipsis, style: BKText.hintN.copyWith(color: BK.ink2)),
            ]),
          ),
          if (amount != null) ...[
            const SizedBox(width: 8),
            Text(amount, style: BKText.bodySmN.copyWith(color: BK.live, fontWeight: FontWeight.w700)),
          ],
          const SizedBox(width: 4),
          action,
        ]),
      );

  @override
  Widget build(BuildContext context) {
    if (_attached && _open) {
      return _tile(
        title: 'Hadiah stempel',
        sub: 'Stempel dipotong saat booking selesai & lunas',
        amount: '− Rp${rupiah(widget.d.loyaltyRewardValue)}',
        action: IconButton(
          tooltip: 'Lepas hadiah',
          onPressed: _busy ? null : () => _run(false),
          visualDensity: VisualDensity.compact,
          icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
        ),
      );
    }
    if (_ready && _canAttach) {
      return _tile(
        title: 'Hadiah stempel tersedia',
        sub: '${_label.isNotEmpty ? '$_label · ' : ''}potong s/d Rp${rupiah(_value)}',
        action: Padding(
          padding: const EdgeInsets.only(right: 4),
          child: FilledButton(
            onPressed: _busy ? null : () => _run(true),
            style: FilledButton.styleFrom(
              backgroundColor: BK.live,
              visualDensity: VisualDensity.compact,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              minimumSize: const Size(0, 34),
            ),
            child: const Text('Pakai'),
          ),
        ),
      );
    }
    return const SizedBox.shrink();
  }
}
