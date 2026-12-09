import 'dart:convert';
import '../api/api_client.dart';
import '../data/token_store.dart';
import '../models/customer_account.dart';
import '../realtime/realtime_client.dart';

/// Hasil login Google customer: langsung masuk, atau butuh nomor WA (claim).
class GoogleLoginOutcome {
  const GoogleLoginOutcome._(this.account, this.claimToken, this.suggestedName);
  final CustomerAccount? account;
  final String? claimToken;
  final String? suggestedName;

  bool get isAuthenticated => account != null;
  factory GoogleLoginOutcome.authenticated(CustomerAccount a) => GoogleLoginOutcome._(a, null, null);
  factory GoogleLoginOutcome.needsPhone({required String claimToken, String? suggestedName}) =>
      GoogleLoginOutcome._(null, claimToken, suggestedName);
}

/// Autentikasi pelanggan (customer) lewat endpoint `/public/customer/*`.
/// Token yang diterbitkan membawa claim `customer_id` - backend memisahkan
/// customer dari staff berdasarkan claim ini. Tidak perlu memilih tenant:
/// tenant di-resolve dari klaim/aksi berikutnya.
class CustomerAuthRepository {
  CustomerAuthRepository(this._api, this._store);
  final ApiClient _api;
  final TokenStore _store;

  /// Kirim OTP login ke WhatsApp. POST /public/customer/login {phone}.
  Future<void> requestLoginOtp(String phone) async {
    await _api.post('/public/customer/login', body: {'phone': phone.trim()});
  }

  /// Verifikasi OTP login → token + profil customer. Menyimpan sesi.
  /// POST /public/customer/verify {phone, code}.
  Future<CustomerAccount> verifyOtp({required String phone, required String code}) async {
    final res = await _api.post('/public/customer/verify', body: {'phone': phone.trim(), 'code': code.trim()});
    return _persist(CustomerAuthResult.fromJson(Map<String, dynamic>.from(res as Map)));
  }

  /// Login email + password → token + profil customer. Menyimpan sesi.
  /// POST /public/customer/login-email {email, password}.
  Future<CustomerAccount> loginEmail({required String email, required String password}) async {
    final res = await _api.post('/public/customer/login-email', body: {'email': email.trim(), 'password': password});
    return _persist(CustomerAuthResult.fromJson(Map<String, dynamic>.from(res as Map)));
  }

  /// Mulai pendaftaran → kirim OTP aktivasi. Belum menerbitkan token; customer
  /// harus verifikasi via [verifyOtp]. POST /public/customer/register.
  Future<void> startRegistration({
    required String name,
    required String phone,
    String? email,
    String? password,
  }) async {
    await _api.post('/public/customer/register', body: {
      'name': name.trim(),
      'phone': phone.trim(),
      if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
      if (password != null && password.isNotEmpty) 'password': password,
    });
  }

  /// Kirim ulang OTP aktivasi pendaftaran. POST /public/customer/register/resend.
  Future<void> resendRegistrationOtp(String phone) async {
    await _api.post('/public/customer/register/resend', body: {'phone': phone.trim()});
  }

  /// Lupa password (WA OTP) - minta kode. POST /public/customer/password/reset/request.
  Future<void> requestPasswordResetOtp(String phone) async {
    await _api.post('/public/customer/password/reset/request', body: {'phone': phone.trim()});
  }

  /// Lupa password (WA OTP) - verifikasi kode + set password baru.
  /// POST /public/customer/password/reset/verify {phone, code, new_password}.
  Future<void> verifyPasswordResetOtp({required String phone, required String code, required String newPassword}) async {
    await _api.post('/public/customer/password/reset/verify', body: {
      'phone': phone.trim(),
      'code': code.trim(),
      'new_password': newPassword,
    });
  }

  /// Login Google (customer) - POST /public/customer/google/login {id_token}.
  /// Dua kemungkinan:
  ///   - status 'authenticated' → token + profil; sesi disimpan, siap masuk.
  ///   - status 'needs_phone'   → belum tertaut; balik claimToken + profil.
  ///     Lanjut [claimGoogle] (minta nomor WA) → backend kirim OTP →
  ///     verifikasi via [verifyOtp].
  Future<GoogleLoginOutcome> loginWithGoogle(String idToken) async {
    final res = await _api.post('/public/customer/google/login', body: {'id_token': idToken});
    final map = Map<String, dynamic>.from(res as Map);
    final status = '${map['status'] ?? ''}';
    if (status == 'authenticated' && map['customer'] is Map && '${map['token'] ?? ''}'.isNotEmpty) {
      final account = await _persist(CustomerAuthResult.fromJson(map));
      return GoogleLoginOutcome.authenticated(account);
    }
    // needs_phone (atau status lain) → butuh claim.
    final profile = map['profile'] is Map ? Map<String, dynamic>.from(map['profile'] as Map) : const <String, dynamic>{};
    return GoogleLoginOutcome.needsPhone(
      claimToken: '${map['claim_token'] ?? ''}',
      suggestedName: '${profile['name'] ?? ''}',
    );
  }

  /// Tautkan akun Google ke nomor WA - POST /public/customer/google/claim
  /// {claim_token, phone, name?}. Backend mengirim OTP ke WA; lanjut [verifyOtp].
  Future<void> claimGoogle({required String claimToken, required String phone, String? name}) async {
    await _api.post('/public/customer/google/claim', body: {
      'claim_token': claimToken,
      'phone': phone.trim(),
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
    });
  }

  /// Restore sesi customer tersimpan. Mengembalikan null bila peran tersimpan
  /// bukan customer (biarkan jalur staff yang menangani).
  Future<CustomerAccount?> restore() async {
    if (await _store.role() != 'customer') return null;
    final saved = await _store.read();
    if (saved == null) return null;
    final profile = await _store.readCustomer();
    if (profile == null) return null;
    _api.setToken(saved['token']);
    _api.setTenant(null);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    return CustomerAccount.fromJson(profile);
  }

  // --- Manajemen akun (sesi customer aktif) ---

  /// Ekstrak `customer` dari respons {message, customer}, simpan ke storage
  /// (token tetap), lalu kembalikan profil terbaru.
  Future<CustomerAccount> _persistProfile(dynamic res) async {
    final map = Map<String, dynamic>.from(res as Map);
    final custJson = map['customer'] is Map ? Map<String, dynamic>.from(map['customer'] as Map) : map;
    final account = CustomerAccount.fromJson(custJson);
    await _store.saveCustomerProfile(jsonEncode(account.toJson()));
    return account;
  }

  /// Perbarui profil (nama/email). PUT /user/me → {message, customer}.
  Future<CustomerAccount> updateProfile({String? name, String? email}) async {
    final res = await _api.put('/user/me', body: {
      if (name != null) 'name': name.trim(),
      if (email != null) 'email': email.trim(),
    });
    return _persistProfile(res);
  }

  /// Ganti password. POST /user/me/password {current_password, new_password}.
  Future<CustomerAccount> updatePassword({required String current, required String next}) async {
    final res = await _api.post('/user/me/password', body: {
      'current_password': current,
      'new_password': next,
    });
    return _persistProfile(res);
  }

  /// GET /user/me/settings → {customer{email_verified_at..}, identity_methods, has_password}.
  Future<Map<String, dynamic>> settings() async {
    final res = await _api.get('/user/me/settings');
    return res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
  }

  /// Ganti foto profil. POST /user/me/avatar (multipart image).
  Future<CustomerAccount> uploadAvatar(String filePath) async =>
      _persistProfile(await _api.uploadFile('/user/me/avatar', filePath));

  /// Hubungkan Google ke akun. POST /user/me/google/link {id_token}.
  Future<CustomerAccount> linkGoogle(String idToken) async =>
      _persistProfile(await _api.post('/user/me/google/link', body: {'id_token': idToken}));

  /// Hapus akun sendiri. DELETE /user/me. Backend membebaskan nomor/email agar
  /// bisa dipakai daftar akun baru. Sesi lokal dibersihkan oleh pemanggil.
  Future<void> deleteAccount() async {
    await _api.delete('/user/me');
  }

  /// Minta OTP ganti nomor WA. POST /user/me/phone/request-change {new_phone}.
  Future<void> requestPhoneChange(String newPhone) async {
    await _api.post('/user/me/phone/request-change', body: {'new_phone': newPhone.trim()});
  }

  /// Verifikasi OTP ganti nomor. POST /user/me/phone/verify-change {new_phone, code}.
  Future<CustomerAccount> verifyPhoneChange({required String newPhone, required String code}) async {
    final res = await _api.post('/user/me/phone/verify-change', body: {
      'new_phone': newPhone.trim(),
      'code': code.trim(),
    });
    return _persistProfile(res);
  }

  Future<CustomerAccount> _persist(CustomerAuthResult result) async {
    _api.setToken(result.token);
    _api.setTenant(null); // customer tidak terikat satu tenant
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveCustomer(token: result.token, refreshToken: result.refreshToken, customerJson: jsonEncode(result.customer.toJson()));
    return result.customer;
  }
}
