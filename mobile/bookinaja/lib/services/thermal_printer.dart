import 'dart:io';

import 'package:esc_pos_utils_plus/esc_pos_utils_plus.dart';
import 'package:http/http.dart' as http;
import 'package:image/image.dart' as img;
import 'package:permission_handler/permission_handler.dart';
import 'package:print_bluetooth_thermal/print_bluetooth_thermal.dart';

/// Satu printer Bluetooth (nama + alamat MAC).
class BtPrinter {
  final String name;
  final String mac;
  const BtPrinter(this.name, this.mac);
}

/// Bungkus tipis di atas print_bluetooth_thermal + esc_pos_utils_plus untuk
/// cetak struk ke printer thermal 58mm. Bekerja di Android (Bluetooth classic)
/// & iOS (BLE) lewat plugin yang sama.
class ThermalPrinter {
  ThermalPrinter._();
  static final ThermalPrinter instance = ThermalPrinter._();

  /// Minta izin Bluetooth runtime (Android 12+: scan/connect; lama: lokasi).
  /// iOS: izin diminta otomatis oleh sistem saat akses pertama.
  Future<bool> ensurePermissions() async {
    if (!Platform.isAndroid) return true;
    final statuses = await [
      Permission.bluetoothScan,
      Permission.bluetoothConnect,
      Permission.locationWhenInUse,
    ].request();
    // Cukup salah satu jalur (baru / lama) yang granted.
    final newOk = (statuses[Permission.bluetoothConnect]?.isGranted ?? false) &&
        (statuses[Permission.bluetoothScan]?.isGranted ?? false);
    final legacyOk = statuses[Permission.locationWhenInUse]?.isGranted ?? false;
    return newOk || legacyOk;
  }

  Future<bool> get bluetoothEnabled => PrintBluetoothThermal.bluetoothEnabled;

  Future<bool> get isConnected => PrintBluetoothThermal.connectionStatus;

  /// Daftar printer yang sudah dipasangkan (paired) di setelan HP.
  Future<List<BtPrinter>> pairedPrinters() async {
    final list = await PrintBluetoothThermal.pairedBluetooths;
    return list.map((e) => BtPrinter(e.name, e.macAdress)).toList();
  }

  Future<bool> connect(String mac) async {
    // Putuskan koneksi lama dulu agar tidak menumpuk sesi.
    if (await isConnected) {
      await PrintBluetoothThermal.disconnect;
    }
    return PrintBluetoothThermal.connect(macPrinterAddress: mac);
  }

  Future<void> disconnect() async {
    await PrintBluetoothThermal.disconnect;
  }

  /// Cetak struk ESC/POS dengan kustomisasi:
  /// - [logoUrl]: logo header (di-fetch, dikonversi hitam-putih otomatis, lalu
  ///   di-raster). Gagal ambil/decode → dilewati tanpa menggagalkan cetak.
  /// - [title]/[subtitle]/[address]: blok header, mengikuti [headerAlign].
  /// - [body]: blok rincian transaksi (monospace, selalu rata kiri agar kolom
  ///   angka rapi).
  /// - [footer]: catatan penutup, mengikuti [footerAlign].
  /// - [paperSize]: '58' atau '80' (mm).
  /// [headerAlign]/[footerAlign] menerima 'left' | 'center' | 'right'.
  /// Mengembalikan true bila byte terkirim.
  Future<bool> printReceipt({
    String title = '',
    String subtitle = '',
    String address = '',
    String body = '',
    String footer = '',
    String logoUrl = '',
    String paperSize = '58',
    String headerAlign = 'center',
    String footerAlign = 'center',
  }) async {
    if (!await isConnected) return false;
    final profile = await CapabilityProfile.load();
    final size = paperSize == '80' ? PaperSize.mm80 : PaperSize.mm58;
    final gen = Generator(size, profile);
    final hAlign = _align(headerAlign);
    final fAlign = _align(footerAlign);
    List<int> bytes = [];

    // Logo (opsional) — header paling atas, sudah hitam-putih.
    final logo = await _loadMonochromeLogo(logoUrl, paperSize);
    if (logo != null) {
      bytes += gen.imageRaster(logo, align: hAlign);
      bytes += gen.feed(1);
    }

    if (title.trim().isNotEmpty) {
      bytes += gen.text(title.trim(),
          styles: PosStyles(
              align: hAlign, bold: true, height: PosTextSize.size2, width: PosTextSize.size2));
    }
    if (subtitle.trim().isNotEmpty) {
      bytes += gen.text(subtitle.trim(), styles: PosStyles(align: hAlign));
    }
    if (address.trim().isNotEmpty) {
      for (final line in address.trim().split('\n')) {
        bytes += gen.text(line, styles: PosStyles(align: hAlign));
      }
    }
    if (logo != null || title.trim().isNotEmpty || subtitle.trim().isNotEmpty || address.trim().isNotEmpty) {
      bytes += gen.hr();
    }

    for (final line in body.split('\n')) {
      bytes += gen.text(line, styles: const PosStyles(align: PosAlign.left));
    }

    if (footer.trim().isNotEmpty) {
      bytes += gen.hr();
      for (final line in footer.trim().split('\n')) {
        bytes += gen.text(line, styles: PosStyles(align: fAlign, bold: true));
      }
    }

    bytes += gen.feed(2);
    bytes += gen.cut();
    return PrintBluetoothThermal.writeBytes(bytes);
  }

  PosAlign _align(String v) {
    switch (v.trim().toLowerCase()) {
      case 'left':
        return PosAlign.left;
      case 'right':
        return PosAlign.right;
      default:
        return PosAlign.center;
    }
  }

  /// Ambil logo dari [url], konversi ke hitam-putih (grayscale) dan skalakan ke
  /// lebar cetak (384px @58mm, 576px @80mm). Return null bila kosong/gagal —
  /// pemanggil melewati logo tanpa error.
  Future<img.Image?> _loadMonochromeLogo(String url, String paperSize) async {
    final u = url.trim();
    if (u.isEmpty) return null;
    try {
      final res = await http.get(Uri.parse(u)).timeout(const Duration(seconds: 6));
      if (res.statusCode != 200 || res.bodyBytes.isEmpty) return null;
      final src = img.decodeImage(res.bodyBytes);
      if (src == null) return null;
      // Flatten di atas putih (RGB tanpa alpha) → transparansi tak jadi blok
      // hitam, dan tak ada channel alpha yang memicu error saat diedit.
      var decoded = img.Image(width: src.width, height: src.height, numChannels: 3);
      img.fill(decoded, color: img.ColorRgb8(255, 255, 255));
      img.compositeImage(decoded, src);
      // Hanya perkecil bila melebihi lebar cetak — jangan pernah memperbesar
      // (logo yang sudah diproses saat upload berukuran kecil & tajam).
      final maxW = paperSize == '80' ? 576 : 384;
      if (decoded.width > maxW) {
        decoded = img.copyResize(decoded, width: maxW);
      }
      // Auto hitam-putih murni (threshold via channel r 0..255) agar tajam di
      // printer thermal 1-bit; aman juga untuk logo lama yang belum diproses.
      decoded = img.grayscale(decoded);
      for (final p in decoded) {
        final v = p.r < 145 ? 0 : 255;
        p
          ..r = v
          ..g = v
          ..b = v;
      }
      return decoded;
    } catch (_) {
      return null;
    }
  }

  /// Buka cash drawer yang tersambung ke printer via port RJ11/RJ12 (kirim
  /// ESC/POS kick command). [pin] = 2 atau 5 (beda merek). Return false bila
  /// printer tak terhubung — pemanggil menangani fallback secara senyap.
  Future<bool> openDrawer({int pin = 2}) async {
    if (!await isConnected) return false;
    final profile = await CapabilityProfile.load();
    final gen = Generator(PaperSize.mm58, profile);
    final which = pin == 5 ? PosDrawer.pin5 : PosDrawer.pin2;
    return PrintBluetoothThermal.writeBytes(gen.drawer(pin: which));
  }
}
