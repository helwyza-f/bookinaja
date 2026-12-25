import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'package:mime/mime.dart';
import '../config.dart';

/// Error terstruktur dari API - pesan siap tampil ke user.
class ApiException implements Exception {
  final int statusCode;
  final String message;

  /// Kode mesin dari backend (mis. `subscription_inactive`, `operations_locked`)
  /// untuk membedakan jenis 402 tanpa mengandalkan teks pesan.
  final String? code;

  /// Body respons error yang sudah di-parse (bila JSON object) - mis. berisi
  /// `blocking: [...]` untuk gerbang publikasi. null bila body bukan objek.
  final Map<String, dynamic>? details;
  ApiException(this.statusCode, this.message, {this.code, this.details});

  /// Daftar id langkah yang memblokir (dari respons gerbang publikasi/publish).
  List<String> get blocking =>
      (details?['blocking'] as List?)?.map((e) => '$e').toList() ?? const [];

  bool get isUnauthorized => statusCode == 401;

  /// Langganan tenant tidak aktif - backend menolak aksi "buat baru" (grace
  /// mode, lihat middleware RequireActiveSubscription). Klien bisa mengarahkan
  /// ke upgrade alih-alih menampilkan error generik.
  bool get isSubscriptionInactive => statusCode == 402;

  /// Fase lock operasional (hari ke-15+): transaksi/booking/order baru dikunci
  /// (middleware RequireTransactionsAllowed, code `operations_locked`).
  bool get isOperationsLocked => statusCode == 402 && code == 'operations_locked';

  @override
  String toString() => message;
}

/// Jenis file dari isinya, bukan dari namanya: image_picker mengompres PNG jadi
/// JPEG tapi membiarkan akhiran `.png`, dan server menolak yang tidak cocok.
Future<String> uploadMimeType(String filePath) async {
  final header = await File(filePath).openRead(0, defaultMagicNumbersMaxLength).expand((b) => b).toList();
  return lookupMimeType(filePath, headerBytes: header) ?? 'image/jpeg';
}

/// Klien HTTP tipis untuk REST API Go. Menyisipkan bearer token &
/// header tenant, plus penanganan error & logging debug yang seragam.
class ApiClient {
  ApiClient({http.Client? client, String? baseUrl})
      : _client = client ?? http.Client(),
        _baseUrl = baseUrl ?? AppConfig.apiBaseUrl;

  final http.Client _client;
  final String _baseUrl;

  String? _token;
  String? _tenantSlug;

  /// Dipanggil sekali saat server menolak dengan 401 pada sesi yang SEDANG
  /// terautentikasi (ada bearer token). Dipakai untuk force-logout terpusat →
  /// `_AuthGate` mengarahkan balik ke landing, alih-alih toast "sesi berakhir"
  /// acak di layar mana pun. Tidak ter-trigger oleh 401 saat login (token kosong).
  void Function()? onUnauthorized;

  /// Ditugaskan untuk menukar refresh token → access token baru (POST
  /// /auth/refresh) saat request kena 401. Mengembalikan access token baru bila
  /// berhasil (client sudah di-setToken & disimpan), atau null bila gagal -
  /// null memicu [onUnauthorized]. Lihat SessionRefresher.
  Future<String?> Function()? tokenRefresher;

  /// PIN Manajer: server menolak aksi berpelindung (hapus/batal transaksi) dgn
  /// 403 code MANAGER_PIN_REQUIRED/WRONG_PIN. Prompter menampilkan keypad dan
  /// mengembalikan PIN yang SUDAH terverifikasi (null = batal) → request diulang
  /// dgn header X-Manager-Pin. Dipasang di main.dart.
  Future<String?> Function(String action)? managerPinPrompter;

  /// Versi aplikasi, mis. "android/1.1.1+67". Dikirim di tiap request; server
  /// membalas X-App-Update: required bila sudah di bawah versi minimum.
  String? appVersion;
  void Function()? onUpdateRequired;

  void _readUpdateSignal(http.Response res) {
    if (res.headers['x-app-update'] == 'required') onUpdateRequired?.call();
  }

  // PIN terverifikasi terakhir (per aksi) dipakai ulang sebentar - satu aksi
  // UI yg memicu beberapa request (mis. ubah baris gabungan) cukup 1x PIN.
  String? _recentPin;
  String? _recentPinAction;
  DateTime? _recentPinAt;

  // Single-flight: banyak request yang 401 berbarengan hanya memicu SATU refresh.
  Future<String?>? _refreshInFlight;

  String? get token => _token;
  String? get tenantSlug => _tenantSlug;

  void setToken(String? token) => _token = token;
  void setTenant(String? slug) => _tenantSlug = slug;
  void clearAuth() {
    _token = null;
    _tenantSlug = null;
  }

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (_token != null && _token!.isNotEmpty) 'Authorization': 'Bearer $_token',
        if (_tenantSlug != null && _tenantSlug!.isNotEmpty) 'X-Tenant-Slug': _tenantSlug!,
        'X-App-Version': ?appVersion,
      };

  Uri _uri(String path) => Uri.parse('$_baseUrl$path');

  Future<dynamic> get(String path) => _request('GET', path);
  Future<dynamic> post(String path, {Object? body, bool skipManagerPin = false}) =>
      _request('POST', path, body: body, skipManagerPin: skipManagerPin);
  Future<dynamic> put(String path, {Object? body}) => _request('PUT', path, body: body);
  Future<dynamic> patch(String path, {Object? body}) => _request('PATCH', path, body: body);
  Future<dynamic> delete(String path, {Object? body}) => _request('DELETE', path, body: body);

  /// Upload satu file (multipart) - field 'image', dipakai untuk bukti pembayaran.
  /// Mengembalikan body JSON terurai (mis. {url, mime_type, size}).
  Future<dynamic> uploadFile(String path, String filePath, {String field = 'image', bool allowRefresh = true}) async {
    final uri = _uri(path);
    final sw = Stopwatch()..start();
    final req = http.MultipartRequest('POST', uri);
    if (_token != null && _token!.isNotEmpty) req.headers['Authorization'] = 'Bearer $_token';
    if (_tenantSlug != null && _tenantSlug!.isNotEmpty) req.headers['X-Tenant-Slug'] = _tenantSlug!;
    if (appVersion != null) req.headers['X-App-Version'] = appVersion!;
    final mimeType = await uploadMimeType(filePath);
    final parts = mimeType.split('/');
    req.files.add(await http.MultipartFile.fromPath(field, filePath, contentType: MediaType(parts.first, parts.last)));

    if (kDebugMode) debugPrint('┌── ▶ API UPLOAD ${uri.path}  file=$filePath');
    http.Response res;
    try {
      final streamed = await _client.send(req).timeout(AppConfig.requestTimeout);
      res = await http.Response.fromStream(streamed);
    } on TimeoutException {
      _logError('POST', uri, 'UPLOAD TIMEOUT setelah ${sw.elapsedMilliseconds}ms');
      throw ApiException(0, 'Upload timeout. Cek jaringan lalu coba lagi.');
    } catch (e) {
      _logError('POST', uri, 'UPLOAD ERROR: $e');
      throw ApiException(0, 'Gagal mengunggah file. Cek koneksi.');
    }

    _readUpdateSignal(res);
    _logResponse('POST', uri, res.statusCode, sw.elapsedMilliseconds, res.body);
    final parsed = res.body.isEmpty ? null : _tryDecode(res.body);
    if (res.statusCode >= 200 && res.statusCode < 300) return parsed;
    if (res.statusCode == 401) {
      final refreshed = await _handleUnauthorized(allowRefresh);
      if (refreshed) {
        return uploadFile(path, filePath, field: field, allowRefresh: false);
      }
    }
    final msg = (parsed is Map && parsed['error'] is String) ? parsed['error'] as String : 'Gagal upload (${res.statusCode}).';
    throw ApiException(res.statusCode, msg);
  }

  /// POST /auth/refresh mentah - tanpa interceptor 401 & tanpa bearer wajib.
  /// Menukar refresh token dengan pasangan token baru. Dipakai SessionRefresher;
  /// jangan dipakai untuk request biasa (tak melalui logika retry/force-logout).
  Future<Map<String, dynamic>> refreshTokens(String refreshToken) async {
    final uri = _uri('/auth/refresh');
    final res = await _client
        .post(uri,
            headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
            body: jsonEncode({'refresh_token': refreshToken}))
        .timeout(AppConfig.requestTimeout);
    final parsed = res.body.isEmpty ? null : _tryDecode(res.body);
    if (res.statusCode >= 200 && res.statusCode < 300 && parsed is Map) {
      return Map<String, dynamic>.from(parsed);
    }
    final code = (parsed is Map && parsed['code'] is String) ? parsed['code'] as String : null;
    throw ApiException(res.statusCode, 'Perbarui sesi gagal (${res.statusCode}).', code: code);
  }

  Future<dynamic> _request(
    String method,
    String path, {
    Object? body,
    bool allowRefresh = true,
    bool skipManagerPin = false,
    String? managerPin,
  }) async {
    final uri = _uri(path);
    final headers = _headers();
    if (managerPin != null) headers['X-Manager-Pin'] = managerPin;
    final bodyStr = body == null ? null : jsonEncode(body);
    final sw = Stopwatch()..start();

    _logRequest(method, uri, headers, bodyStr);

    http.Response res;
    try {
      final future = switch (method) {
        'POST' => _client.post(uri, headers: headers, body: bodyStr ?? '{}'),
        'PUT' => _client.put(uri, headers: headers, body: bodyStr ?? '{}'),
        'PATCH' => _client.patch(uri, headers: headers, body: bodyStr ?? '{}'),
        'DELETE' => _client.delete(uri, headers: headers, body: bodyStr),
        _ => _client.get(uri, headers: headers),
      };
      res = await future.timeout(AppConfig.requestTimeout);
    } on TimeoutException {
      _logError(method, uri, 'TIMEOUT setelah ${sw.elapsedMilliseconds}ms');
      throw ApiException(0, 'Koneksi timeout. Cek jaringan lalu coba lagi.');
    } catch (e) {
      _logError(method, uri, 'NETWORK ERROR: $e');
      throw ApiException(0, 'Tidak bisa terhubung ke server. Cek koneksi.');
    }

    _readUpdateSignal(res);
    _logResponse(method, uri, res.statusCode, sw.elapsedMilliseconds, res.body);

    final parsed = res.body.isEmpty ? null : _tryDecode(res.body);
    if (res.statusCode >= 200 && res.statusCode < 300) return parsed;

    // 401 pada sesi terautentikasi → coba refresh sekali lalu ulang request.
    if (res.statusCode == 401) {
      final refreshed = await _handleUnauthorized(allowRefresh);
      if (refreshed) {
        return _request(method, path,
            body: body, allowRefresh: false, skipManagerPin: skipManagerPin, managerPin: managerPin);
      }
    }

    var msg = (parsed is Map && parsed['error'] is String)
        ? parsed['error'] as String
        : 'Terjadi kesalahan (${res.statusCode}).';
    final code = (parsed is Map && parsed['code'] is String) ? parsed['code'] as String : null;
    // Aksi berpelindung PIN Manajer → keypad, lalu ulang SEKALI dgn header PIN.
    if (res.statusCode == 403 &&
        (code == 'MANAGER_PIN_REQUIRED' || code == 'WRONG_PIN') &&
        !skipManagerPin &&
        managerPin == null &&
        managerPinPrompter != null) {
      final action = (parsed is Map && parsed['action'] is String) ? parsed['action'] as String : '';
      final fresh = _recentPin != null &&
          _recentPinAction == action &&
          code == 'MANAGER_PIN_REQUIRED' &&
          DateTime.now().difference(_recentPinAt!) < const Duration(seconds: 20);
      final pin = fresh ? _recentPin : await managerPinPrompter!(action);
      if (pin != null && pin.isNotEmpty) {
        _recentPin = pin;
        _recentPinAction = action;
        _recentPinAt = DateTime.now();
        return _request(method, path, body: body, allowRefresh: allowRefresh, skipManagerPin: true, managerPin: pin);
      }
      throw ApiException(403, 'Dibatalkan: butuh PIN Manajer.', code: 'MANAGER_PIN_CANCELLED');
    }
    if (code == 'MANAGER_PIN_REQUIRED' || code == 'WRONG_PIN') {
      throw ApiException(res.statusCode, msg, code: code);
    }
    // 403 dari gating izin/owner: ganti pesan teknis backend dengan yang ramah,
    // KECUALI 402 (paywall) yang punya alur sendiri. Fitur belum aktif di plan
    // tetap pakai pesan aslinya.
    if (res.statusCode == 403 && !msg.toLowerCase().contains('fitur')) {
      msg = 'Kamu tak punya akses untuk tindakan ini. Hubungi owner bila perlu.';
    }
    final details = parsed is Map ? Map<String, dynamic>.from(parsed) : null;
    throw ApiException(res.statusCode, msg, code: code, details: details);
  }

  /// Tangani 401 pada sesi terautentikasi: coba refresh sekali (single-flight);
  /// mengembalikan true bila token berhasil diperbarui (pemanggil boleh retry).
  /// Bila tak ada token (gagal login biasa) → false, tak melakukan apa-apa.
  /// Bila refresh gagal / tak tersedia → panggil [onUnauthorized] (force-logout)
  /// lalu false.
  Future<bool> _handleUnauthorized(bool allowRefresh) async {
    if (_token == null || _token!.isEmpty) return false; // bukan sesi login → biarkan
    // allowRefresh==false berarti ini retry SETELAH refresh sukses tapi tetap 401.
    // Itu bukan "sesi mati" - melainkan endpoint yang memang tak diizinkan untuk
    // token peran ini (mis. staff memanggil inbox customer). Jangan force-logout;
    // biarkan jadi ApiException(401) biasa.
    if (!allowRefresh) return false;
    if (tokenRefresher != null) {
      final newToken = await _refreshOnce();
      if (newToken != null && newToken.isNotEmpty) return true; // token diperbarui → retry
    }
    // Refresh gagal (token kedaluwarsa/dicabut) atau tak ada refresher → sesi berakhir.
    onUnauthorized?.call();
    return false;
  }

  Future<String?> _refreshOnce() {
    final existing = _refreshInFlight;
    if (existing != null) return existing;
    final f = () async {
      try {
        return await tokenRefresher!();
      } catch (_) {
        return null;
      } finally {
        _refreshInFlight = null;
      }
    }();
    _refreshInFlight = f;
    return f;
  }

  dynamic _tryDecode(String s) {
    try {
      return jsonDecode(s);
    } catch (_) {
      return s;
    }
  }

  // ---------------- Logging (hanya di debug) ----------------

  void _logRequest(String method, Uri uri, Map<String, String> headers, String? body) {
    if (!kDebugMode) return;
    final safeHeaders = Map<String, String>.from(headers);
    if (safeHeaders.containsKey('Authorization')) {
      safeHeaders['Authorization'] = 'Bearer ${_maskToken(_token)}';
    }
    debugPrint('┌── ▶ API $method ${uri.path}');
    debugPrint('│ URL     : $uri');
    debugPrint('│ Headers : $safeHeaders');
    if (body != null) debugPrint('│ Payload : ${_truncate(body)}');
    debugPrint('└──');
  }

  void _logResponse(String method, Uri uri, int status, int ms, String body) {
    if (!kDebugMode) return;
    final mark = (status >= 200 && status < 300) ? '✔' : '✖';
    debugPrint('┌── ◀ API $mark $status $method ${uri.path} (${ms}ms)');
    debugPrint('│ Response: ${_truncate(body)}');
    debugPrint('└──');
  }

  void _logError(String method, Uri uri, String msg) {
    if (!kDebugMode) return;
    debugPrint('┌── ✖ API $method ${uri.path}');
    debugPrint('│ $msg');
    debugPrint('└──');
  }

  String _maskToken(String? t) {
    if (t == null || t.isEmpty) return '';
    if (t.length <= 12) return '••••';
    return '${t.substring(0, 6)}…${t.substring(t.length - 4)}';
  }

  String _truncate(String s, [int max = 1200]) =>
      s.length <= max ? s : '${s.substring(0, max)}… (${s.length} chars)';

  void dispose() => _client.close();
}
