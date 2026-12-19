import 'package:package_info_plus/package_info_plus.dart';

/// Versi & build number app, dibaca SEKALI dari [PackageInfo] lalu di-cache.
/// Dipakai untuk ditampilkan di layar (Profil customer, Setelan owner) supaya
/// selalu sinkron dgn pubspec `version:` - tak lagi hardcoded/stale.
///
/// Muat di `main()` via [ensureLoaded] sebelum runApp; setelah itu [display]
/// bisa dibaca sinkron di mana saja.
class AppVersionInfo {
  AppVersionInfo._();

  static String _version = '';
  static String _build = '';
  static bool _loaded = false;

  /// Baca dari platform (idempotent). Best-effort - gagal → nilai tetap kosong.
  static Future<void> ensureLoaded() async {
    if (_loaded) return;
    try {
      final info = await PackageInfo.fromPlatform();
      _version = info.version.trim(); // mis. "1.0.1"
      _build = info.buildNumber.trim(); // mis. "9"
    } catch (_) {
      // biarkan kosong; pemanggil menyediakan fallback aman.
    }
    _loaded = true;
  }

  /// Versi semver, mis. "1.0.1" (kosong bila belum termuat).
  static String get version => _version;

  /// Build number, mis. "9" (kosong bila belum termuat).
  static String get build => _build;

  /// Untuk server, mis. "1.0.1+9" (kosong bila belum termuat).
  static String get full => _version.isEmpty ? '' : '$_version+$_build';

  /// Format tampil: "v1.0.1 (9)" - atau "v1.0.1" bila build kosong,
  /// atau "" bila versi belum termuat (pemanggil boleh sembunyikan).
  static String get display {
    if (_version.isEmpty) return '';
    return _build.isEmpty ? 'v$_version' : 'v$_version ($_build)';
  }

  /// Format ringkas tanpa prefix "v": "1.0.1 (9)".
  static String get plain {
    if (_version.isEmpty) return '';
    return _build.isEmpty ? _version : '$_version ($_build)';
  }
}
