import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking_detail.dart';
import '../models/receipt_settings.dart';
import '../repositories/settings_repository.dart';
import '../services/booking_receipt.dart';
import '../services/pos_receipt.dart';
import '../services/thermal_printer.dart';
import '../state/auth_controller.dart';
import '../state/pos_controller.dart';
import '../screens/receipt_settings_screen.dart';
import '../theme.dart';
import 'receipt_share.dart';
import 'success_screen.dart';
import 'toast.dart';

/// Aksi cetak struk kasir yang dipakai bersama jalur bayar langsung & tutup bon
/// terbuka: muat setelan nota, auto-print, cetak manual, dan tampilkan success
/// screen dengan opsi "Cetak nota".

/// Cache setelan nota per-sesi - dibaca tiap penjualan lunas (auto-print) &
/// cetak manual. Tanpa cache, tiap transaksi menembak jaringan. Di-invalidasi
/// oleh layar Nota/Struk setelah owner menyimpan perubahan
/// ([clearReceiptSettingsCache]).
ReceiptSettings? _cachedReceiptSettings;

/// Buang cache setelan nota (panggil setelah owner menyimpan perubahan nota).
void clearReceiptSettingsCache() {
  _cachedReceiptSettings = null;
  // Logo bisa ikut berubah → buang raster logo tersimpan juga.
  ThermalPrinter.instance.clearLogoCache();
}

/// Panaskan cetak nota saat layar kasir dibuka (latar, senyap): muat setelan,
/// sambungkan printer tersimpan, dan siapkan logo - supaya nota pertama
/// setelah bayar langsung tercetak. Isi nota tetap dirakit baru tiap cetak.
Future<void> warmUpReceiptPrinting(BuildContext context) async {
  try {
    final s = await loadReceiptSettings(context);
    final printer = ThermalPrinter.instance;
    if (await printer.savedPrinter() == null) return;
    await printer.warmUp();
    if (s.logoUrl.trim().isNotEmpty) await printer.preloadLogo(s.logoUrl, s.paperSize);
  } catch (_) {}
}

/// Muat pengaturan nota; bila plan mengunci branding (403) atau gagal, pakai
/// default agar printer tetap bisa dipakai. Hasil sukses di-cache per sesi.
Future<ReceiptSettings> loadReceiptSettings(BuildContext context) async {
  final cached = _cachedReceiptSettings;
  if (cached != null) return cached;
  try {
    final s = await context.read<SettingsRepository>().getReceiptSettings();
    _cachedReceiptSettings = s;
    return s;
  } catch (_) {
    return const ReceiptSettings(
      title: 'Struk Bookinaja',
      subtitle: 'Bukti transaksi resmi',
      footer: 'Terima kasih sudah berkunjung',
    );
  }
}

/// Auto-cetak saat lunas - hanya bila owner mengaktifkan & printer terhubung.
/// Senyap: kegagalan tak mengganggu alur (cetak manual tetap tersedia).
Future<void> autoPrintReceipt(BuildContext context, PosResult r) async {
  try {
    final cashier = context.read<AuthController>().account?.name ?? '';
    final s = await loadReceiptSettings(context);
    if (!s.printerAutoPrint) return;
    if (!await ThermalPrinter.instance.ensureConnected()) return;
    await printPosReceipt(s, r, cashierName: cashier);
  } catch (_) {}
}

/// Cetak manual dari tombol success screen. Beri umpan balik jelas bila printer
/// belum terhubung.
/// Gate cetak manual: printer belum terhubung → langsung buka layar Nota /
/// Struk (tempat hubungkan printer Bluetooth) alih-alih cuma toast.
Future<bool> _ensurePrinterOrOpenSetup(BuildContext context) async {
  if (await ThermalPrinter.instance.ensureConnected()) return true;
  if (!context.mounted) return false;
  BkToast.error(context, 'Printer belum terhubung', subtitle: 'Hubungkan printer Bluetooth dulu.');
  await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ReceiptSettingsScreen()));
  return false;
}

Future<void> printReceiptManual(BuildContext context, PosResult r) async {
  if (!await _ensurePrinterOrOpenSetup(context)) return;
  if (!context.mounted) return;
  try {
    final cashier = context.read<AuthController>().account?.name ?? '';
    final s = await loadReceiptSettings(context);
    final ok = await printPosReceipt(s, r, cashierName: cashier);
    if (!context.mounted) return;
    ok ? BkToast.success(context, 'Struk tercetak') : BkToast.error(context, 'Gagal mencetak');
  } catch (e) {
    if (context.mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e');
  }
}

/// Auto-cetak nota booking saat pembayaran BARU lunas - paritas dgn jalur POS
/// ([autoPrintReceipt]). Senyap & non-blok: hanya bila owner mengaktifkan
/// auto-print & printer siap (sambung-ulang otomatis bila perlu).
Future<void> autoPrintBookingReceipt(BuildContext context, BookingDetail d) async {
  try {
    final cashier = context.read<AuthController>().account?.name ?? '';
    final s = await loadReceiptSettings(context);
    if (!s.printerAutoPrint) return;
    if (!await ThermalPrinter.instance.ensureConnected()) return;
    await printBookingReceipt(s, d, cashierName: cashier);
  } catch (_) {}
}

/// Cetak nota thermal untuk booking (manual, dari layar Detail Booking). Sama
/// seperti jalur kasir: beri umpan balik jelas bila printer belum terhubung.
Future<void> printBookingReceiptManual(BuildContext context, BookingDetail d) async {
  if (!await _ensurePrinterOrOpenSetup(context)) return;
  if (!context.mounted) return;
  try {
    final cashier = context.read<AuthController>().account?.name ?? '';
    final s = await loadReceiptSettings(context);
    final ok = await printBookingReceipt(s, d, cashierName: cashier);
    if (!context.mounted) return;
    ok ? BkToast.success(context, 'Nota tercetak') : BkToast.error(context, 'Gagal mencetak');
  } catch (e) {
    if (context.mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e');
  }
}

/// Bagikan nota kasir via WhatsApp (pilih kontak sendiri; teks/gambar). Tanpa
/// printer - murni client-side share sheet.
Future<void> sharePosReceiptWa(BuildContext context, PosResult r) async {
  final auth = context.read<AuthController>();
  final tenantName = auth.workspace?.name ?? '';
  final cashier = auth.account?.name ?? '';
  final s = await loadReceiptSettings(context);
  if (!context.mounted) return;
  final text = posReceiptText(s, r, tenantName: tenantName, cashierName: cashier);
  await shareReceiptViaWa(context,
      text: text,
      subject: 'Nota ${r.orderNumber}',
      doc: _shareDoc(s, posReceiptBody(s, r, cashierName: cashier), tenantName: tenantName));
}

/// Rakit ReceiptShareDoc dari setelan + body (header/footer sudah di-gate toggle)
/// untuk gambar WA WYSIWYG - paritas dgn cetak & preview. [tenantName] (profil)
/// jadi baris pertama header bila toggle showTenantName aktif.
ReceiptShareDoc _shareDoc(ReceiptSettings s, List<String> body, {String tenantName = ''}) => ReceiptShareDoc(
      header: [
        if (s.showTenantName && tenantName.trim().isNotEmpty) tenantName.trim(),
        if (s.showTitle && s.title.trim().isNotEmpty) s.title.trim(),
        if (s.showSubtitle && s.subtitle.trim().isNotEmpty) s.subtitle.trim(),
        if (s.showAddress && s.address.trim().isNotEmpty) ...s.address.trim().split('\n'),
      ],
      body: body.join('\n'),
      footer: s.showFooter && s.footer.trim().isNotEmpty ? s.footer.trim().split('\n') : const [],
      wordmark: s.showWordmark ? ReceiptSettings.wordmark : '',
      logoUrl: s.logoUrl,
      headerAlign: s.headerAlign,
      footerAlign: s.footerAlign,
      paperSize: s.paperSize,
    );

/// Bagikan nota booking via WhatsApp (pilih kontak sendiri; teks/gambar).
Future<void> shareBookingReceiptWa(BuildContext context, BookingDetail d) async {
  final auth = context.read<AuthController>();
  final tenantName = auth.workspace?.name ?? '';
  final cashier = auth.account?.name ?? '';
  final s = await loadReceiptSettings(context);
  if (!context.mounted) return;
  final text = bookingReceiptText(s, d, tenantName: tenantName, cashierName: cashier);
  await shareReceiptViaWa(context,
      text: text,
      subject: 'Nota booking',
      doc: _shareDoc(s, bookingReceiptBody(s, d, cashierName: cashier), tenantName: tenantName));
}

/// "Momen menang" pembayaran lunas kasir + opsi cetak nota (auto saat muncul,
/// manual lewat tombol). [onDone] dipanggil saat layar ditutup.
void presentPosSuccess(BuildContext context, PosResult r, {VoidCallback? onDone}) {
  final isCash = r.cashReceived != null;
  final detail = BKCard(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
    child: Column(children: [
      _row('Total belanja', 'Rp${rupiah(r.total)}'),
      if (isCash) ...[
        const Divider(height: 1, color: BK.line),
        _row('Tunai diterima', 'Rp${rupiah(r.cashReceived!)}'),
        const Divider(height: 1, color: BK.line),
        _row('Kembalian', 'Rp${rupiah(r.change)}', strong: true),
      ],
    ]),
  );

  // Auto-cetak di latar (tak memblokir); cetak manual tetap lewat tombol.
  autoPrintReceipt(context, r);

  BkSuccess.show<void>(
    context,
    title: 'Pembayaran diterima',
    message: 'Order ${r.orderNumber}',
    heroLabel: isCash ? 'Kembalian' : 'Total dibayar',
    heroValue: 'Rp${rupiah(isCash ? r.change : r.total)}',
    content: detail,
    // "Selesai" tetap aksi utama; "Cetak nota" opsional (bukan default). Kirim
    // nota via WA pindah ke Detail Pesanan - success screen fokus konfirmasi+cetak.
    actions: [
      const BkSuccessAction('Selesai'),
      BkSuccessAction('Cetak nota',
          filled: false, icon: Icons.print_outlined, onTap: () => printReceiptManual(context, r)),
    ],
  ).whenComplete(() => onDone?.call());
}

Widget _row(String k, String v, {bool strong = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(children: [
        Text(k, style: TextStyle(fontSize: 13, color: strong ? BK.ink : BK.ink2, fontWeight: strong ? FontWeight.w700 : FontWeight.w500)),
        const Spacer(),
        Text(v, style: TextStyle(fontSize: strong ? 15.5 : 13.5, fontWeight: strong ? FontWeight.w900 : FontWeight.w700, color: BK.ink)),
      ]),
    );
