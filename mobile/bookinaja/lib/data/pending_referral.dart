import 'package:shared_preferences/shared_preferences.dart';

/// Kode undangan dari deep link (`bookinaja://r/KODE` / `bookinaja.com/r/KODE`)
/// yang belum terpakai. Disimpan agar tetap ada melewati alur daftar/login,
/// lalu dipakai otomatis di form "buat bisnis".
class PendingReferral {
  PendingReferral._();
  static const _key = 'pending_referral_code';

  static String clean(String raw) {
    final c = raw.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
    return c.length > 16 ? c.substring(0, 16) : c;
  }

  static Future<void> save(String code) async {
    final c = clean(code);
    if (c.length < 4) return;
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, c);
  }

  static Future<String?> read() async {
    final p = await SharedPreferences.getInstance();
    final v = p.getString(_key);
    return (v == null || v.isEmpty) ? null : v;
  }

  static Future<void> clear() async {
    final p = await SharedPreferences.getInstance();
    await p.remove(_key);
  }
}
