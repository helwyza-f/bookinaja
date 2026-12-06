import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Menyimpan sesi lokal untuk dua peran:
/// - staff  → token account + workspace terpilih
/// - customer → token customer + profil customer (JSON)
///
/// Kunci `auth_role` ('staff' | 'customer') menentukan sesi mana yang aktif.
///
/// Token & profil (PII) disimpan di [FlutterSecureStorage] - Keychain (iOS) /
/// EncryptedSharedPreferences ber-Keystore (Android), bukan prefs plaintext.
/// Preferensi non-sensitif (last workspace) tetap di SharedPreferences agar
/// bertahan lintas-logout untuk mempercepat login berikutnya.
class TokenStore {
  static const _kToken = 'auth_token';
  static const _kRefresh = 'refresh_token'; // rotasi via POST /auth/refresh
  static const _kRole = 'auth_role'; // 'staff' | 'customer'
  static const _kName = 'account_name';
  static const _kEmail = 'account_email';
  static const _kWsSlug = 'ws_slug';
  static const _kWsName = 'ws_name';
  static const _kWsRole = 'ws_role';
  // Profil customer disimpan utuh sebagai JSON di satu kunci.
  static const _kCustomerJson = 'customer_json';
  // Preferensi last workspace - sengaja bertahan walau logout, biar login berikutnya cepat.
  static const _kLastWsSlug = 'last_ws_slug';

  // Semua kunci sesi yang pindah ke secure storage (untuk migrasi & clear).
  static const _secureKeys = [
    _kToken, _kRefresh, _kRole, _kName, _kEmail, _kWsSlug, _kWsName, _kWsRole, _kCustomerJson,
  ];

  final FlutterSecureStorage _secure = const FlutterSecureStorage(
    // Android: flutter_secure_storage v10+ selalu terenkripsi (Keystore);
    // param encryptedSharedPreferences sudah dihapus dari AndroidOptions.
    aOptions: AndroidOptions(),
    // iOS: item Keychain hanya bisa dibaca setelah unlock pertama, tetap ada
    // walau app di-uninstall di beberapa OS - cukup untuk token sesi.
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
  );

  bool _migrated = false;

  /// Pindahkan sesi lama dari SharedPreferences (plaintext) ke secure storage,
  /// sekali. Aman dipanggil berkali-kali. Bila secure storage sudah berisi
  /// token, migrasi dilewati. Gagal baca prefs/secure diabaikan (fail-safe:
  /// user cukup login ulang).
  Future<void> _migrateLegacyIfNeeded() async {
    if (_migrated) return;
    _migrated = true;
    try {
      if (await _secure.containsKey(key: _kToken)) return; // sudah bermigrasi
      final p = await SharedPreferences.getInstance();
      final legacyToken = p.getString(_kToken);
      if (legacyToken == null || legacyToken.isEmpty) return; // tak ada sesi lama
      for (final k in _secureKeys) {
        final v = p.getString(k);
        if (v != null && v.isNotEmpty) await _secure.write(key: k, value: v);
      }
      // Hapus jejak plaintext lama (last_ws_slug non-sensitif dibiarkan).
      for (final k in _secureKeys) {
        await p.remove(k);
      }
    } catch (e) {
      if (kDebugMode) debugPrint('TokenStore migrasi dilewati: $e');
    }
  }

  Future<String?> _get(String key) async {
    await _migrateLegacyIfNeeded();
    try {
      return await _secure.read(key: key);
    } catch (e) {
      if (kDebugMode) debugPrint('TokenStore baca "$key" gagal: $e');
      return null;
    }
  }

  Future<void> _set(String key, String value) async {
    await _migrateLegacyIfNeeded();
    await _secure.write(key: key, value: value);
  }

  Future<void> _del(String key) async {
    try {
      await _secure.delete(key: key);
    } catch (_) {/* diamkan */}
  }

  Future<void> saveAccount({required String token, required String name, required String email, String refreshToken = ''}) async {
    await _set(_kToken, token);
    if (refreshToken.isNotEmpty) await _set(_kRefresh, refreshToken);
    await _set(_kRole, 'staff');
    await _set(_kName, name);
    await _set(_kEmail, email);
  }

  Future<void> saveWorkspace({required String slug, required String name, required String role}) async {
    await _set(_kWsSlug, slug);
    await _set(_kWsName, name);
    await _set(_kWsRole, role);
    // last workspace = preferensi non-sensitif → SharedPreferences.
    final p = await SharedPreferences.getInstance();
    await p.setString(_kLastWsSlug, slug);
  }

  /// Simpan sesi customer: token + profil (JSON). Membersihkan jejak workspace
  /// staff agar tidak tercampur bila sebelumnya login staff.
  Future<void> saveCustomer({required String token, required String customerJson, String refreshToken = ''}) async {
    await _set(_kToken, token);
    if (refreshToken.isNotEmpty) await _set(_kRefresh, refreshToken);
    await _set(_kRole, 'customer');
    await _set(_kCustomerJson, customerJson);
    for (final k in [_kWsSlug, _kWsName, _kWsRole]) {
      await _del(k);
    }
  }

  /// Refresh token tersimpan (untuk POST /auth/refresh), atau null.
  Future<String?> refreshToken() async {
    final t = await _get(_kRefresh);
    return (t == null || t.isEmpty) ? null : t;
  }

  /// Perbarui pasangan token setelah rotasi refresh berhasil. Hanya menimpa
  /// access token (+ refresh baru bila ada); role/nama/workspace tetap.
  Future<void> updateSessionTokens({required String accessToken, String? refreshToken}) async {
    await _set(_kToken, accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) await _set(_kRefresh, refreshToken);
  }

  /// Perbarui hanya profil customer tersimpan (token tetap). Dipakai setelah
  /// customer mengubah data akun (nama/email/nomor) tanpa login ulang.
  Future<void> saveCustomerProfile(String customerJson) async {
    await _set(_kCustomerJson, customerJson);
  }

  Future<String?> lastWorkspaceSlug() async {
    final p = await SharedPreferences.getInstance();
    final s = p.getString(_kLastWsSlug);
    return (s == null || s.isEmpty) ? null : s;
  }

  /// Peran sesi tersimpan ('staff' | 'customer'), atau null bila belum ada.
  Future<String?> role() async {
    final token = await _get(_kToken);
    if (token == null || token.isEmpty) return null;
    final r = await _get(_kRole);
    return (r == null || r.isEmpty) ? 'staff' : r;
  }

  Future<Map<String, String>?> read() async {
    final token = await _get(_kToken);
    if (token == null || token.isEmpty) return null;
    return {
      'token': token,
      'role': await _get(_kRole) ?? 'staff',
      'name': await _get(_kName) ?? '',
      'email': await _get(_kEmail) ?? '',
      'ws_slug': await _get(_kWsSlug) ?? '',
      'ws_name': await _get(_kWsName) ?? '',
      'ws_role': await _get(_kWsRole) ?? '',
    };
  }

  /// Profil customer tersimpan (terurai dari JSON), atau null.
  Future<Map<String, dynamic>?> readCustomer() async {
    final raw = await _get(_kCustomerJson);
    if (raw == null || raw.isEmpty) return null;
    try {
      final decoded = jsonDecode(raw);
      return decoded is Map ? Map<String, dynamic>.from(decoded) : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> clearWorkspace() async {
    for (final k in [_kWsSlug, _kWsName, _kWsRole]) {
      await _del(k);
    }
  }

  /// Logout: hapus sesi (staff & customer) tapi PERTAHANKAN last workspace slug.
  Future<void> clear() async {
    for (final k in _secureKeys) {
      await _del(k);
    }
  }
}
