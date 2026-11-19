import 'dart:async';
import 'dart:io';

import 'package:esc_pos_utils_plus/esc_pos_utils_plus.dart';
import 'package:http/http.dart' as http;
import 'package:image/image.dart' as img;
import 'package:permission_handler/permission_handler.dart';
import 'package:print_bluetooth_thermal/print_bluetooth_thermal.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../utils/receipt_logo.dart';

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

  // Printer thermal BT sering memutus koneksi saat idle. Kita simpan MAC+nama
  // printer terpilih secara lokal agar bisa menyambung ulang otomatis tanpa
  // memaksa pengguna memilih ulang dari layar Setelan tiap kali.
  static const _kMac = 'thermal_printer_mac';
  static const _kName = 'thermal_printer_name';

  // Rantai Future untuk menserialkan penulisan ke socket BT. Dua cetak/kick
  // laci yang beririsan bisa mengacak buffer (byte drop) — jalankan berurutan.
  Future<void> _writeChain = Future.value();

  // Cache logo yang sudah di-raster hitam-putih, agar tak fetch+olah tiap cetak.
  // Logo hitam-putih per URL+kertas, dgn masa berlaku: logo yang diganti di
  // URL yang sama (dari perangkat lain) tetap terambil ulang paling lambat
  // [_logoTtl]; simpan setelan nota di HP ini langsung membuangnya
  // ([clearLogoCache]).
  final Map<String, (img.Image, DateTime)> _logoCache = {};
  static const _logoTtl = Duration(minutes: 30);

  void clearLogoCache() => _logoCache.clear();

  /// Siapkan logo nota lebih awal (unduh + konversi) — best-effort, senyap.
  Future<void> preloadLogo(String url, String paperSize) async {
    await _loadMonochromeLogo(url, paperSize);
  }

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

  /// Simpan printer terpilih untuk sambung-ulang otomatis.
  Future<void> rememberPrinter(String mac, String name) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_kMac, mac);
      await p.setString(_kName, name);
    } catch (_) {}
  }

  /// Lupakan printer tersimpan (dipanggil saat pengguna memutus manual).
  Future<void> forgetPrinter() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.remove(_kMac);
      await p.remove(_kName);
    } catch (_) {}
  }

  /// Printer tersimpan terakhir (null bila belum pernah dipilih).
  Future<BtPrinter?> savedPrinter() async {
    try {
      final p = await SharedPreferences.getInstance();
      final mac = p.getString(_kMac);
      if (mac == null || mac.isEmpty) return null;
      return BtPrinter(p.getString(_kName) ?? '', mac);
    } catch (_) {
      return null;
    }
  }

  /// Pastikan printer siap: bila sudah tersambung → true; bila putus tapi ada
  /// printer tersimpan → coba sambung ulang senyap (cek izin + BT nyala). False
  /// bila belum pernah dipilih atau sambung-ulang gagal. Idempoten & murah saat
  /// sudah tersambung (jalur cepat), aman dipanggil sebelum tiap cetak.
  // Satu upaya sambung pada satu waktu: warmUp (saat sheet PIN dibuka) dan
  // openDrawer bisa memanggil bersamaan — yang kedua menumpang hasil pertama.
  Future<bool>? _connecting;

  Future<bool> ensureConnected() {
    return _connecting ??= _ensureConnectedOnce().whenComplete(() => _connecting = null);
  }

  Future<bool> _ensureConnectedOnce() async {
    if (await isConnected) return true;
    final saved = await savedPrinter();
    if (saved == null) return false;
    if (!await ensurePermissions()) return false;
    if (!await bluetoothEnabled) return false;
    try {
      return await connect(saved.mac);
    } catch (_) {
      return false;
    }
  }

  /// Serialkan akses tulis ke printer (satu kirim pada satu waktu).
  Future<T> _serialize<T>(Future<T> Function() task) {
    final completer = Completer<T>();
    _writeChain = _writeChain.then((_) async {
      try {
        completer.complete(await task());
      } catch (e, st) {
        completer.completeError(e, st);
      }
    });
    return completer.future;
  }

  /// Kirim byte + satu kali coba sambung-ulang bila gagal (socket basi / byte
  /// drop khas printer BT 58mm murah).
  Future<bool> _writeWithRetry(List<int> bytes) async {
    if (await PrintBluetoothThermal.writeBytes(bytes)) return true;
    if (await ensureConnected()) {
      return PrintBluetoothThermal.writeBytes(bytes);
    }
    return false;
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
    String tenantName = '',
    String title = '',
    String subtitle = '',
    String address = '',
    String body = '',
    String footer = '',
    String logoUrl = '',
    String paperSize = '58',
    String headerAlign = 'center',
    String footerAlign = 'center',
    String wordmark = '', // "powered by" kecil di paling bawah ('' = tidak dicetak)
  }) async {
    if (!await ensureConnected()) return false;
    // Profil ESC/POS statis (aset bawaan) → muat sekali, pakai ulang.
    final profile = _profile ??= await CapabilityProfile.load();
    final size = paperSize == '80' ? PaperSize.mm80 : PaperSize.mm58;
    final gen = Generator(size, profile);
    // Semua teks lewat _posSafe: printer ESC/POS hanya kenal Latin-1, karakter
    // seperti "–" (en dash) atau emoji membuat gen.text melempar error.
    List<int> txt(String s, {PosStyles styles = const PosStyles()}) =>
        gen.text(_posSafe(s), styles: styles);
    final hAlign = _align(headerAlign);
    final fAlign = _align(footerAlign);
    List<int> bytes = [];

    // Logo (opsional) — header paling atas, sudah hitam-putih. Raster dibungkus
    // try/catch: logo yang bermasalah (mis. lebar bukan kelipatan 8) tak boleh
    // menggagalkan SELURUH struk — lebih baik cetak tanpa logo daripada gagal.
    bool logoOk = false;
    final logo = await _loadMonochromeLogo(logoUrl, paperSize);
    if (logo != null) {
      try {
        bytes += gen.imageRaster(logo, align: hAlign);
        bytes += gen.feed(1);
        logoOk = true;
      } catch (_) {
        logoOk = false;
      }
    }

    if (tenantName.trim().isNotEmpty) {
      bytes += txt(tenantName.trim(),
          styles: PosStyles(
              align: hAlign, bold: true, height: PosTextSize.size2, width: PosTextSize.size2));
    }
    if (title.trim().isNotEmpty) {
      bytes += txt(title.trim(),
          styles: PosStyles(
              align: hAlign, bold: true, height: PosTextSize.size2, width: PosTextSize.size2));
    }
    if (subtitle.trim().isNotEmpty) {
      bytes += txt(subtitle.trim(), styles: PosStyles(align: hAlign));
    }
    if (address.trim().isNotEmpty) {
      for (final line in address.trim().split('\n')) {
        bytes += txt(line, styles: PosStyles(align: hAlign));
      }
    }
    if (logoOk ||
        tenantName.trim().isNotEmpty ||
        title.trim().isNotEmpty ||
        subtitle.trim().isNotEmpty ||
        address.trim().isNotEmpty) {
      bytes += gen.hr();
    }

    for (final line in body.split('\n')) {
      bytes += txt(line, styles: const PosStyles(align: PosAlign.left));
    }

    if (footer.trim().isNotEmpty) {
      bytes += gen.hr();
      for (final line in footer.trim().split('\n')) {
        bytes += txt(line, styles: PosStyles(align: fAlign, bold: true));
      }
    }
    if (wordmark.trim().isNotEmpty) {
      // Teks polos (bukan gambar) → aman di kertas 58/80mm.
      bytes += gen.feed(1);
      final max = paperSize == '80' ? 48 : 32;
      final w = wordmark.trim();
      bytes += txt(w.length > max ? w.substring(0, max) : w, styles: const PosStyles(align: PosAlign.center));
    }

    // Feed pendek agar baris terakhir lewat garis sobek — TANPA gen.cut().
    // Printer 58mm murah (LITE series) tak punya auto-cutter: perintah cut malah
    // mendorong kertas sejauh jarak head→cutter (gap kosong besar & boros).
    bytes += gen.feed(3);
    // Kirim SEKALI utuh. Memotong buffer di tengah perintah raster (GS v 0) +
    // jeda antar-potong bikin printer BT 58mm drop byte → logo pecah/bergeser.
    // Biarkan buffer printer sendiri yang menghaluskan feed. Diserialkan agar
    // tak beririsan dengan cetak/kick laci lain.
    return _serialize(() => _writeWithRetry(bytes));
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
    final cacheKey = '$u|$paperSize';
    final cached = _logoCache[cacheKey];
    if (cached != null && DateTime.now().difference(cached.$2) < _logoTtl) return cached.$1;
    try {
      final res = await http.get(Uri.parse(u)).timeout(const Duration(seconds: 6));
      if (res.statusCode != 200 || res.bodyBytes.isEmpty) return null;
      final src = img.decodeImage(res.bodyBytes);
      if (src == null) return null;
      // Auto hitam-putih murni + flatten ke putih + batasi lebar cetak. Util
      // yang sama dipakai saat upload agar hasil konsisten.
      final maxW = paperSize == '80' ? 576 : 384;
      final logo = toThermalLogo(src, maxW: maxW, maxH: maxW);
      _logoCache[cacheKey] = (logo, DateTime.now());
      return logo;
    } catch (_) {
      return null;
    }
  }

  /// Buka cash drawer yang tersambung ke printer via port RJ11/RJ12 (kirim
  /// ESC/POS kick command). [pin] = 2 atau 5 (beda merek). Return false bila
  /// printer tak terhubung — pemanggil menangani fallback secara senyap.
  Future<bool> openDrawer({int pin = 2}) async {
    // Byte kick laci dibuat sekali & di-cache (CapabilityProfile.load mem-parse
    // aset JSON — lambat bila diulang tiap buka laci).
    final bytes = _drawerBytes[pin] ??= await _buildDrawerBytes(pin);
    if (!await ensureConnected()) return false;
    return _serialize(() => _writeWithRetry(bytes));
  }

  final Map<int, List<int>> _drawerBytes = {};
  CapabilityProfile? _profile;

  Future<List<int>> _buildDrawerBytes(int pin) async {
    final profile = _profile ??= await CapabilityProfile.load();
    final gen = Generator(PaperSize.mm58, profile);
    return gen.drawer(pin: pin == 5 ? PosDrawer.pin5 : PosDrawer.pin2);
  }

  /// Sambungkan printer & siapkan byte laci lebih awal (best-effort, senyap).
  Future<void> warmUp() async {
    try {
      _profile ??= await CapabilityProfile.load();
      await ensureConnected();
    } catch (_) {}
  }
}


/// Ubah teks jadi aman untuk printer thermal (Latin-1): ganti tanda baca
/// Unicode umum dengan padanan ASCII, buang karakter lain (emoji, dll).
String _posSafe(String s) {
  const map = {
    '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2010': '-', '\u2011': '-',
    '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"',
    '\u2026': '...', '\u2022': '*', '\u00B7': '.', '\u00A0': ' ',
    '\u202F': ' ', '\u2009': ' ', '\u200B': '', '\u2192': '->', '\u00D7': 'x',
  };
  final out = StringBuffer();
  for (final r in s.runes) {
    final ch = String.fromCharCode(r);
    final m = map[ch];
    if (m != null) {
      out.write(m);
    } else if (r == 0x0A || (r >= 0x20 && r <= 0x7E)) {
      out.write(ch);
    }
  }
  return out.toString();
}
