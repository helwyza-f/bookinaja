import '../api/api_client.dart';
import '../data/token_store.dart';
import '../models/account.dart';
import '../models/workspace.dart';
import '../realtime/realtime_client.dart';

/// Hasil restore sesi tersimpan.
class RestoredSession {
  final Account account;
  final Workspace? workspace;
  const RestoredSession(this.account, this.workspace);
}

/// Konfigurasi "Mode Aplikasi" tenant aktif - menentukan gating booking/kasir.
///
/// - [appMode]: `booking_pos` (booking + kasir) · `booking_only` (booking saja)
///   · `pos_only` (kasir saja, booking hilang dari app).
/// - [posStandalone]: kasir walk-in/customer berdiri sendiri (Kasir A). Hanya
///   berarti saat `booking_pos`; di `pos_only` selalu aktif.
/// - [posOnSession]: F&B nempel ke sesi booking - tombol "Tambah F&B" di detail
///   booking (Kasir B). Hanya berarti saat `booking_pos`.
/// - [posAddonOnSession]: Add-on/layanan resource nempel ke sesi - tombol
///   "Add-on" di detail booking. Hanya berarti saat `booking_pos`.
class AppModeConfig {
  final String appMode;
  final bool posStandalone;
  final bool posOnSession;
  final bool posAddonOnSession;
  const AppModeConfig({
    required this.appMode,
    required this.posStandalone,
    required this.posOnSession,
    required this.posAddonOnSession,
  });

  static const fallback = AppModeConfig(
    appMode: 'booking_pos',
    posStandalone: true,
    posOnSession: true,
    posAddonOnSession: true,
  );

  /// Baca dari blok `features` bootstrap. Mendukung skema baru (`app_mode` +
  /// `pos_standalone`/`pos_on_session`) maupun legacy (`fnb_mode`) agar tenant
  /// lama tetap terbaca tanpa migration.
  factory AppModeConfig.fromFeatures(Map features) {
    final appMode = '${features['app_mode'] ?? ''}';
    if (appMode == 'booking_pos' || appMode == 'booking_only' || appMode == 'pos_only') {
      return AppModeConfig(
        appMode: appMode,
        posStandalone: features['pos_standalone'] != false, // default true
        posOnSession: features['pos_on_session'] != false, // default true
        posAddonOnSession: features['pos_addon_on_session'] != false, // default true
      );
    }
    // Legacy fnb_mode → app_mode. Add-on independen dari fnb → default true.
    switch ('${features['fnb_mode'] ?? ''}') {
      case 'standalone':
        return const AppModeConfig(appMode: 'booking_pos', posStandalone: true, posOnSession: false, posAddonOnSession: true);
      case 'off':
        return const AppModeConfig(appMode: 'booking_only', posStandalone: false, posOnSession: false, posAddonOnSession: true);
      case 'integrated':
      default:
        return AppModeConfig.fallback;
    }
  }
}

/// Status langganan (grace) tenant aktif. [graceActive] = langganan tidak aktif
/// (trial habis / belum bayar) → tenant boleh transaksi tapi TIDAK boleh membuat
/// item baru (unit/resource/promo/item F&B). Selaras dgn middleware backend
/// RequireActiveSubscription (402 subscription_inactive).
class GraceState {
  final bool graceActive;
  final bool canCreate;
  final String status; // trial | active | inactive | expired | ...
  // Eskalasi grace berbasis WAKTU (selaras access.GracePhase backend):
  //   phase: 0 aktif | 1 soft (katalog beku) | 2 friksi (convenience dicabut)
  //          | 3 lock (transaksi baru dikunci)
  //   days: umur grace (hari sejak langganan lewat)
  //   frictionDay/lockDay: ambang hari utk hitung mundur
  //   transactionsAllowed: boleh buat transaksi/booking/order baru
  final int phase;
  final int days;
  final int frictionDay;
  final int lockDay;
  final bool transactionsAllowed;

  /// Akhir masa berlaku langganan/trial (tenant.period_end). Untuk hitung mundur
  /// sisa trial di hero & chip nudge.
  final DateTime? periodEnd;

  /// Lifetime eksplisit (period_end terisi = batas pelunasan).
  final bool lifetimeDeal;

  const GraceState({
    required this.graceActive,
    required this.canCreate,
    required this.status,
    this.phase = 0,
    this.days = 0,
    this.frictionDay = 8,
    this.lockDay = 15,
    this.transactionsAllowed = true,
    this.periodEnd,
    this.lifetimeDeal = false,
  });

  /// Default aman: bukan grace (jangan halangi tenant saat data tak tersedia).
  static const none = GraceState(graceActive: false, canCreate: true, status: '');

  /// Baca dari blok `tenant` bootstrap. Backend lama tanpa field ini → default
  /// aman (canCreate true) agar tak tiba-tiba memblokir.
  factory GraceState.fromTenant(Map tenant) {
    if (!tenant.containsKey('can_create') && !tenant.containsKey('grace_active')) {
      return none;
    }
    final canCreate = tenant['can_create'] != false;
    final graceActive = tenant['grace_active'] == true;
    return GraceState(
      graceActive: graceActive,
      canCreate: canCreate,
      status: '${tenant['status'] ?? ''}',
      phase: tenant['grace_phase'] is int
          ? tenant['grace_phase'] as int
          : (graceActive ? 1 : 0),
      days: tenant['grace_days'] is int ? tenant['grace_days'] as int : 0,
      frictionDay: tenant['grace_friction_day'] is int ? tenant['grace_friction_day'] as int : 8,
      lockDay: tenant['grace_lock_day'] is int ? tenant['grace_lock_day'] as int : 15,
      transactionsAllowed: tenant['transactions_allowed'] != false,
      periodEnd: (tenant['period_end'] is String && (tenant['period_end'] as String).isNotEmpty)
          ? DateTime.tryParse(tenant['period_end'] as String)
          : null,
      lifetimeDeal: tenant['lifetime_deal'] == true,
    );
  }
}

/// Hasil bootstrap admin: Mode Aplikasi + status langganan (grace) + plan &
/// fitur efektif, dimuat sekali dari `/admin/me/bootstrap`.
class BootstrapResult {
  final AppModeConfig appMode;
  final GraceState grace;

  /// Tier langganan tenant (free|trial|starter|pro|scale). Dari `tenant.plan`.
  final String plan;

  /// Daftar fitur EFEKTIF (sudah grace-aware dari backend). Dari
  /// `features.plan_features`.
  final List<String> planFeatures;

  /// Peran user di workspace aktif (owner|staff). Dari `user.role`.
  final String role;

  /// Izin efektif user (sudah di-expand backend). Dari `user.permission_keys`.
  /// Kosong untuk owner (owner bypass semua cek).
  final List<String> permissionKeys;

  /// Kategori bisnis tenant (gaming_hub, cafe, restaurant, dll). Dari
  /// `tenant.business_category`. Menyetir istilah katalog (Menu vs Produk).
  final String businessCategory;

  /// Kapabilitas self-order EFEKTIF (sudah memperhitungkan override tenant +
  /// default kategori). Dari `tenant.offers_self_order`. Dipakai gate UI.
  final bool offersSelfOrder;

  /// Override self-order mentah (null = ikut default kategori). Dari
  /// `tenant.self_order_enabled`. Dipakai untuk nilai toggle di pengaturan.
  final bool? selfOrderEnabled;

  /// Zona waktu bisnis. Dari `tenant.timezone`; kosong = backend lama/offline.
  final String timezone;

  const BootstrapResult({
    required this.appMode,
    required this.grace,
    this.plan = '',
    this.planFeatures = const [],
    this.role = '',
    this.permissionKeys = const [],
    this.businessCategory = '',
    this.offersSelfOrder = true,
    this.selfOrderEnabled,
    this.timezone = '',
  });
}

/// Hasil cek ketersediaan alamat (slug) workspace.
class SlugCheck {
  const SlugCheck({required this.slug, required this.valid, required this.available, this.suggestion = '', this.reason = ''});
  final String slug;
  final bool valid;
  final bool available;
  final String suggestion;
  final String reason;
  bool get ok => valid && available;
}

/// Autentikasi account-first: login → daftar workspace → pilih workspace.
class AuthRepository {
  AuthRepository(this._api, this._store);
  final ApiClient _api;
  final TokenStore _store;

  /// Langkah 1 - POST /auth/login {email,password} → token account.
  Future<Account> login({required String email, required String password}) async {
    final res = await _api.post('/auth/login', body: {'email': email, 'password': password});
    final result = AuthResult.fromJson(Map<String, dynamic>.from(res as Map));
    _api.setToken(result.token);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveAccount(token: result.token, refreshToken: result.refreshToken, name: result.account.name, email: result.account.email);
    return result.account;
  }

  /// Login Google (account) - POST /auth/google {id_token} → token account.
  /// idToken dari GoogleAuthService. Sama seperti [login], set token & simpan.
  Future<Account> loginWithGoogle(String idToken) async {
    final res = await _api.post('/auth/google', body: {'id_token': idToken});
    final result = AuthResult.fromJson(Map<String, dynamic>.from(res as Map));
    _api.setToken(result.token);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveAccount(token: result.token, refreshToken: result.refreshToken, name: result.account.name, email: result.account.email);
    return result.account;
  }

  /// Login Apple (account) - POST /auth/apple {id_token, name}. Nama hanya
  /// dikirim Apple pada login pertama.
  Future<Account> loginWithApple(String idToken, {String name = ''}) async {
    final res = await _api.post('/auth/apple', body: {'id_token': idToken, 'name': name});
    final result = AuthResult.fromJson(Map<String, dynamic>.from(res as Map));
    _api.setToken(result.token);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveAccount(token: result.token, refreshToken: result.refreshToken, name: result.account.name, email: result.account.email);
    return result.account;
  }

  /// Daftar akun baru - POST /auth/signup {name,email,password}. Verifikasi
  /// DITUNDA: backend menerbitkan token langsung → user langsung masuk (email
  /// verifikasi tetap dikirim, dipakai sebelum Terbitkan). Set token & simpan
  /// akun seperti [login]. Mengembalikan Account bila masuk; null bila backend
  /// tak menerbitkan token (fallback lama: verifikasi dulu).
  Future<Account?> signup({required String name, required String email, required String password, String phone = ''}) async {
    final res = await _api.post('/auth/signup', body: {
      'name': name.trim(),
      'email': email.trim(),
      'phone': phone.trim(),
      'password': password,
    });
    final m = Map<String, dynamic>.from(res as Map);
    final token = '${m['token'] ?? ''}'.trim();
    if (token.isEmpty) return null; // backend tak menerbitkan token → fallback
    final result = AuthResult.fromJson(m);
    _api.setToken(result.token);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveAccount(
        token: result.token, refreshToken: result.refreshToken, name: result.account.name, email: result.account.email);
    return result.account;
  }

  /// Kirim ulang email verifikasi akun - POST /auth/email/verify/request {email}.
  Future<void> resendEmailVerification(String email) =>
      _api.post('/auth/email/verify/request', body: {'email': email.trim()});

  /// Minta reset password akun (owner & staff) - POST /auth/password/reset/request
  /// {email}. Backend kirim link ke email; respons sukses-samar (anti-enumerasi).
  Future<void> requestPasswordReset(String email) =>
      _api.post('/auth/password/reset/request', body: {'email': email.trim()});

  /// Deep-link: set password akun baru pakai token dari link email -
  /// POST /auth/password/reset/verify {token, new_password}.
  Future<void> verifyPasswordReset({required String token, required String newPassword}) =>
      _api.post('/auth/password/reset/verify', body: {'token': token, 'new_password': newPassword});

  /// Deep-link: verifikasi email akun via token - POST /auth/email/verify {token}.
  Future<void> verifyAccountEmail(String token) =>
      _api.post('/auth/email/verify', body: {'token': token});

  /// Deep-link: verifikasi email owner via token - POST /admin/email/verify {token}.
  Future<void> verifyOwnerEmail(String token) =>
      _api.post('/admin/email/verify', body: {'token': token});

  /// Langkah 2 - GET /app/workspaces (bearer account token) → {items:[...]}.
  Future<List<Workspace>> workspaces() async {
    final res = await _api.get('/app/workspaces');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return list.whereType<Map>().map((e) => Workspace.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// POST /app/workspaces (bearer account token) → buat workspace baru di bawah
  /// account yang login. Backend auto-generate slug dari nama, default kategori,
  /// dan set trial Pro (lama sesuai setelan server, default 60 hari). Mengembalikan slug workspace baru agar bisa
  /// di-auto-pilih setelah daftar dimuat ulang.
  /// [appMode] = Mode Aplikasi awal (booking_pos | booking_only | pos_only).
  /// Ditulis ke booking_form_config tenant sejak dibuat, jadi setup & onboarding
  /// langsung menyesuaikan.
  Future<String> createWorkspace(String name, {String appMode = 'booking_pos', String? slug, String? businessCategory, String? referralCode, String? whatsappNumber}) async {
    final res = await _api.post('/app/workspaces', body: {
      'name': name.trim(),
      'app_mode': appMode,
      if (slug != null && slug.trim().isNotEmpty) 'slug': slug.trim(),
      if (businessCategory != null && businessCategory.trim().isNotEmpty) 'business_category': businessCategory.trim(),
      if (referralCode != null && referralCode.trim().isNotEmpty) 'referral_code': referralCode.trim(),
      // Kosong = backend memakai No. WA owner.
      if (whatsappNumber != null && whatsappNumber.trim().isNotEmpty) 'whatsapp_number': whatsappNumber.trim(),
    });
    final ws = (res is Map && res['workspace'] is Map) ? res['workspace'] as Map : const {};
    return '${ws['slug'] ?? ''}';
  }

  /// POST /app/workspaces/:id/archive - owner mengarsipkan workspace tak
  /// terpakai. [confirmName] = nama workspace yang diketik ulang.
  Future<void> archiveWorkspace(String workspaceId, String confirmName) async {
    await _api.post('/app/workspaces/$workspaceId/archive', body: {'confirm_name': confirmName.trim()});
  }

  /// Set override kapabilitas self-order tenant. [enabled]=null → ikut default
  /// kategori; true/false → override manual. PUT /admin/tenant/self-order.
  Future<void> setSelfOrderEnabled(bool? enabled) async {
    await _api.put('/admin/tenant/self-order', body: {'enabled': enabled});
  }

  /// Penanda akun sesi demo (tanpa akun Bookinaja; token tenant demo).
  static const demoEmail = 'demo@bookinaja.local';

  /// GET /public/demo-tenants - tenant demo yang bisa dicoba tanpa daftar.
  Future<List<Map<String, dynamic>>> demoTenants() async {
    final res = await _api.get('/public/demo-tenants');
    final list = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return list.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// POST /demo-login {tenant_slug} - masuk tenant demo tanpa password. Token
  /// yang terbit adalah token tenant (bukan akun), cukup untuk rute admin.
  Future<(Account, Workspace)> demoLogin(String slug, String name) async {
    final res = await _api.post('/demo-login', body: {'tenant_slug': slug});
    final token = '${(res is Map ? res['token'] : null) ?? ''}'.trim();
    if (token.isEmpty) throw Exception('Demo belum tersedia');
    _api.setToken(token);
    _api.setTenant(slug);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    const account = Account(id: '', name: 'Akun Demo', email: demoEmail);
    final ws = Workspace(id: '', slug: slug, name: name, role: 'owner', plan: '', status: '');
    await _store.saveAccount(token: token, name: account.name, email: account.email);
    await _store.saveWorkspace(slug: slug, name: name, role: 'owner');
    return (account, ws);
  }

  /// Langkah 3 - pilih workspace: set konteks tenant untuk request admin.
  Future<void> selectWorkspace(Workspace w) async {
    _api.setTenant(w.slug); // token account tetap dipakai
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.saveWorkspace(slug: w.slug, name: w.name, role: w.role);
  }

  /// POST /app/account/password - ganti password akun (owner/staff). Butuh
  /// password lama. Login app memakai accounts.password_hash.
  Future<void> changeAccountPassword({required String oldPassword, required String newPassword}) =>
      _api.post('/app/account/password', body: {
        'old_password': oldPassword,
        'new_password': newPassword,
      });

  /// POST /app/account/phone - lengkapi No. WhatsApp akun (wajib utk akun bisnis).
  /// Hapus akun TANPA bisnis (DELETE /app/account, konfirmasi email).
  Future<void> deleteAccountWithoutWorkspace(String confirmEmail) =>
      _api.delete('/app/account', body: {'confirm': confirmEmail});

  Future<void> updateAccountPhone(String phone) =>
      _api.post('/app/account/phone', body: {'phone': phone});

  /// GET /auth/account/me - profil akun terkini dari server.
  Future<Account> fetchAccount() async {
    final res = await _api.get('/auth/account/me');
    final acc = (res is Map && res['account'] is Map) ? res['account'] as Map : const {};
    return Account.fromJson(Map<String, dynamic>.from(acc));
  }

  /// Slug workspace terakhir yang dibuka (buat auto-pilih saat login).
  Future<String?> lastWorkspaceSlug() => _store.lastWorkspaceSlug();

  /// Cek ketersediaan alamat (slug) - GET /app/slug-check?slug=...
  /// → {slug, valid, available, suggestion, reason}.
  Future<SlugCheck> checkSlug(String slug) async {
    final res = await _api.get('/app/slug-check?slug=${Uri.encodeQueryComponent(slug.trim())}');
    final m = Map<String, dynamic>.from(res as Map);
    return SlugCheck(
      slug: '${m['slug'] ?? ''}',
      valid: m['valid'] == true,
      available: m['available'] == true,
      suggestion: '${m['suggestion'] ?? ''}',
      reason: '${m['reason'] ?? ''}',
    );
  }

  /// GET /admin/me/bootstrap - ambil fitur tenant aktif untuk menentukan
  /// gating Mode Aplikasi (booking / kasir A / kasir B). Default [AppModeConfig.fallback]
  /// bila gagal (backend lama / offline) agar app tetap penuh, bukan tiba-tiba
  /// kehilangan booking/kasir.
  /// Slug tenant yang sedang aktif di sesi ini.
  String get activeSlug => _api.tenantSlug ?? '';

  Future<BootstrapResult> fetchBootstrap() async {
    try {
      final res = await _api.get('/admin/me/bootstrap');
      final features = (res is Map && res['features'] is Map) ? res['features'] as Map : const {};
      final tenant = (res is Map && res['tenant'] is Map) ? res['tenant'] as Map : const {};
      final user = (res is Map && res['user'] is Map) ? res['user'] as Map : const {};
      return BootstrapResult(
        appMode: AppModeConfig.fromFeatures(features),
        grace: GraceState.fromTenant(tenant),
        plan: '${tenant['plan'] ?? ''}'.toLowerCase(),
        planFeatures: (features['plan_features'] is List)
            ? (features['plan_features'] as List).map((e) => '$e').toList()
            : const [],
        role: '${user['role'] ?? ''}'.toLowerCase(),
        permissionKeys: (user['permission_keys'] is List)
            ? (user['permission_keys'] as List).map((e) => '$e').toList()
            : const [],
        businessCategory: '${tenant['business_category'] ?? ''}'.toLowerCase(),
        // offers_self_order = efektif (backend sudah hitung default kategori +
        // override). Absen (backend lama) → default true agar tak mengunci.
        offersSelfOrder: tenant['offers_self_order'] == null ? true : tenant['offers_self_order'] == true,
        selfOrderEnabled: tenant['self_order_enabled'] is bool ? tenant['self_order_enabled'] as bool : null,
        timezone: '${tenant['timezone'] ?? ''}',
      );
    } catch (_) {
      // Backend lama / offline → jangan menghukum tenant: app penuh & tanpa grace.
      return const BootstrapResult(appMode: AppModeConfig.fallback, grace: GraceState.none);
    }
  }

  Future<RestoredSession?> restore() async {
    final saved = await _store.read();
    if (saved == null) return null;
    _api.setToken(saved['token']);
    _api.setTenant((saved['ws_slug'] ?? '').isEmpty ? null : saved['ws_slug']);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    final account = Account(id: '', name: saved['name'] ?? 'Admin', email: saved['email'] ?? '');
    final slug = saved['ws_slug'] ?? '';
    final workspace = slug.isEmpty
        ? null
        : Workspace(id: '', slug: slug, name: saved['ws_name'] ?? slug, role: saved['ws_role'] ?? 'staff', plan: '', status: '');
    return RestoredSession(account, workspace);
  }

  /// Keluar dari workspace (kembali ke pemilihan), sesi account tetap.
  Future<void> leaveWorkspace() async {
    _api.setTenant(null);
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
    await _store.clearWorkspace();
  }

  /// Best-effort: cabut refresh token di server. Hanya untuk logout yang
  /// diinisiasi user (bukan force-logout 401, yang harus bebas-jaringan). Semua
  /// error didiamkan - logout lokal tak boleh gagal karena server.
  Future<void> revokeServerSession() async {
    final rt = await _store.refreshToken();
    if (rt == null || rt.isEmpty) return;
    try {
      await _api.post('/auth/logout', body: {'refresh_token': rt});
    } catch (_) {/* diamkan */}
  }

  Future<void> logout() async {
    await _store.clear();
    _api.clearAuth();
    RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
  }
}
