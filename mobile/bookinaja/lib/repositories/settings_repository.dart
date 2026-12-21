import '../models/bookinaja_pay.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../models/cancellation_policy.dart';
import '../models/payment_gateway.dart';
import '../models/payment_method.dart';
import '../models/pricing_rule.dart';
import '../models/bogo_promo.dart';
import '../models/promo.dart';
import '../models/receipt_settings.dart';
import '../models/staff.dart';
import '../models/activity.dart';

/// Pengaturan tenant (owner-only). Endpoint: /admin/cancellation-settings,
/// /admin/payment-methods.
class SettingsRepository {
  SettingsRepository(this._api);
  final ApiClient _api;

  // --- Profil Google Bisnis (opsional) ---

  Future<Map<String, dynamic>> googlePlaceStatus() async {
    final res = await _api.get('/admin/google-place');
    return res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
  }

  /// [q] kosong = tebak dari nama bisnis + titik pin.
  Future<List<Map<String, dynamic>>> searchGooglePlace([String q = '']) async {
    final path = q.trim().isEmpty
        ? '/admin/google-place/search'
        : '/admin/google-place/search?q=${Uri.encodeQueryComponent(q.trim())}';
    return _places(await _api.get(path));
  }

  Future<List<Map<String, dynamic>>> resolveGooglePlaceLink(String url) async =>
      _places(await _api.post('/admin/google-place/resolve', body: {'url': url.trim()}));

  /// placeId kosong = putuskan sambungan.
  /// [lat]/[lng] diisi → pin tenant ikut dipindah ke lokasi Google.
  Future<void> setGooglePlace({
    String placeId = '',
    String name = '',
    String address = '',
    double? lat,
    double? lng,
  }) async {
    await _api.put('/admin/google-place', body: {
      'place_id': placeId,
      'name': name,
      'address': address,
      if (lat != null && lng != null) ...{'use_location': true, 'lat': lat, 'lng': lng},
    });
  }

  List<Map<String, dynamic>> _places(dynamic res) {
    final list = res is Map ? res['places'] : null;
    if (list is! List) return const [];
    return list.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  // --- Metode pembayaran ---

  Future<List<PaymentMethod>> getPaymentMethods() async {
    final res = await _api.get('/admin/payment-methods');
    return _parseMethods(res);
  }

  Future<List<PaymentMethod>> savePaymentMethods(
    List<PaymentMethod> items,
  ) async {
    final res = await _api.put(
      '/admin/payment-methods',
      body: {'items': items.map((e) => e.toInput()).toList()},
    );
    final parsed = _parseMethods(res);
    return parsed.isNotEmpty ? parsed : items;
  }

  // --- Promo / voucher ---

  Future<List<Promo>> getPromos({String? search, String? status}) async {
    final q = <String>[];
    if (search != null && search.isNotEmpty) {
      q.add('search=${Uri.encodeQueryComponent(search)}');
    }
    if (status != null && status.isNotEmpty) q.add('status=$status');
    final path = '/admin/settings/promos${q.isEmpty ? '' : '?${q.join('&')}'}';
    final res = await _api.get(path);
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => Promo.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<Promo> getPromo(String id) async {
    final res = await _api.get('/admin/settings/promos/$id');
    return Promo.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<List<PromoRedemption>> getPromoRedemptions(String id) async {
    final res = await _api.get('/admin/settings/promos/$id/redemptions');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => PromoRedemption.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<Promo> createPromo(Promo p) async {
    final res = await _api.post('/admin/settings/promos', body: p.toInput());
    return res is Map ? Promo.fromJson(Map<String, dynamic>.from(res)) : p;
  }

  Future<Promo> updatePromo(String id, Promo p) async {
    final res = await _api.put('/admin/settings/promos/$id', body: p.toInput());
    return res is Map ? Promo.fromJson(Map<String, dynamic>.from(res)) : p;
  }

  Future<void> setPromoStatus(String id, bool isActive) => _api.patch(
    '/admin/settings/promos/$id/status',
    body: {'is_active': isActive},
  );

  /// Hapus promo yang BELUM pernah dipakai (backend menolak 409 bila sudah dipakai).
  Future<void> deletePromo(String id) => _api.delete('/admin/settings/promos/$id');

  /// Ringkasan resource untuk selektor promo (`/admin/resources/summary`).
  Future<List<ResourceOption>> getResourceOptions() async {
    final res = await _api.get('/admin/resources/summary');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => ResourceOption.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  // --- Payment gateway (BYO) ---

  /// GET /admin/payment-gateway → {data: AdminView}. Kalau belum di-setup
  /// server tetap balas objek kosong; kembalikan default agar aman.
  Future<PaymentGateway> getPaymentGateway() async {
    final res = await _api.get('/admin/payment-gateway');
    final data = (res is Map && res['data'] is Map)
        ? Map<String, dynamic>.from(res['data'] as Map)
        : (res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{});
    return PaymentGateway.fromJson(data);
  }

  /// PUT /admin/payment-gateway - simpan kredensial. Kosongkan field rahasia
  /// yang tak diubah (server mempertahankan yang lama).
  Future<PaymentGateway> savePaymentGateway({
    required String provider,
    required String environment,
    required String serverKey,
    required String clientKey,
    required String callbackSecret,
  }) async {
    final res = await _api.put(
      '/admin/payment-gateway',
      body: {
        'provider': provider,
        'environment': environment,
        'server_key': serverKey,
        'client_key': clientKey,
        'callback_secret': callbackSecret,
      },
    );
    final data = (res is Map && res['data'] is Map)
        ? Map<String, dynamic>.from(res['data'] as Map)
        : <String, dynamic>{};
    return PaymentGateway.fromJson(data);
  }

  /// GET /admin/payment-gateway/all → {items:[AdminView], active_provider}.
  /// Semua provider tersimpan (BYO lama; Xendit sudah dipensiunkan) + mana yg aktif.
  Future<({List<PaymentGateway> items, String activeProvider})>
  getPaymentGateways() async {
    final res = await _api.get('/admin/payment-gateway/all');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    final items = list
        .whereType<Map>()
        .map((e) => PaymentGateway.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    final active = (res is Map) ? '${res['active_provider'] ?? ''}' : '';
    return (items: items, activeProvider: active);
  }

  /// POST /admin/payment-gateway/activate - pilih provider aktif tanpa isi ulang.
  Future<void> setActivePaymentGateway(String provider) => _api.post(
    '/admin/payment-gateway/activate',
    body: {'provider': provider},
  );

  /// POST /admin/payment-gateway/test - cek koneksi. [provider] kosong = aktif.
  Future<void> testPaymentGateway({String provider = ''}) => _api.post(
    '/admin/payment-gateway/test${provider.isEmpty ? '' : '?provider=$provider'}',
  );

  /// DELETE /admin/payment-gateway - hapus konfigurasi. [provider] kosong = semua.
  Future<void> deletePaymentGateway({String provider = ''}) => _api.delete(
    '/admin/payment-gateway${provider.isEmpty ? '' : '?provider=$provider'}',
  );

  // --- Pengaturan nota / struk ---

  Future<ReceiptSettings> getReceiptSettings() async {
    final res = await _api.get('/admin/receipt-settings');
    return ReceiptSettings.fromJson(
      res is Map ? Map<String, dynamic>.from(res) : {},
    );
  }

  Future<ReceiptSettings> saveReceiptSettings(ReceiptSettings s) async {
    final res = await _api.put('/admin/receipt-settings', body: s.toJson());
    final data = (res is Map && res['data'] is Map)
        ? Map<String, dynamic>.from(res['data'] as Map)
        : null;
    return data != null ? ReceiptSettings.fromJson(data) : s;
  }

  /// Upload gambar (mis. QR statis QRIS) → URL publik. Reuse endpoint media.
  Future<String> uploadImage(String filePath) async {
    final res = await _api.uploadFile('/admin/upload-media', filePath);
    if (res is Map && res['url'] != null) return '${res['url']}';
    if (res is Map &&
        res['data'] is Map &&
        (res['data'] as Map)['url'] != null) {
      return '${(res['data'] as Map)['url']}';
    }
    throw ApiException(0, 'Upload gagal: URL tidak diterima.');
  }

  List<PaymentMethod> _parseMethods(dynamic res) {
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return list
        .whereType<Map>()
        .map((e) => PaymentMethod.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  // --- Profil tenant (owner) ---

  /// GET /admin/profile → objek Tenant mentah (map). Dipakai untuk setting yang
  /// tersimpan di profil, mis. `booking_form_config.fnb_mode`.
  Future<Map<String, dynamic>> getProfile() async {
    final res = await _api.get('/admin/profile');
    return res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
  }

  /// PUT /admin/profile - endpoint menerima objek Tenant UTUH, jadi kirim balik
  /// map yang sudah dimodifikasi (pola sama seperti web: merge lalu simpan).
  Future<Map<String, dynamic>> saveProfile(Map<String, dynamic> profile) async {
    final res = await _api.put('/admin/profile', body: profile);
    return (res is Map && res['data'] is Map)
        ? Map<String, dynamic>.from(res['data'] as Map)
        : profile;
  }

  /// PUT /admin/legal - simpan Syarat Layanan & Kebijakan Privasi tenant.
  /// Endpoint khusus (bukan /admin/profile) agar tak perlu kirim objek Tenant
  /// utuh & tak berisiko menol-kan field lain. Nilai dibaca dari getProfile().
  Future<void> saveLegal({required String terms, required String privacy}) async {
    await _api.put('/admin/legal', body: {
      'terms_content': terms,
      'privacy_content': privacy,
    });
  }

  // --- Jam operasional per-hari + hari libur ---

  /// GET /admin/operating-hours → {per_day_enabled, weekly:[7], overrides:[...]}.
  Future<
    ({
      bool perDayEnabled,
      List<Map<String, dynamic>> weekly,
      List<Map<String, dynamic>> overrides,
    })
  >
  getOperatingHours() async {
    final res = await _api.get('/admin/operating-hours');
    final map = res is Map ? res : const {};
    List<Map<String, dynamic>> pick(String key) {
      final list = map[key];
      if (list is! List) return <Map<String, dynamic>>[];
      return list
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }

    return (
      perDayEnabled: map['per_day_enabled'] == true,
      weekly: pick('weekly'),
      overrides: pick('overrides'),
    );
  }

  /// PUT /admin/operating-hours - aktifkan/nonaktifkan jadwal per-hari.
  /// enabled=false → hapus jadwal per-hari (kembali ke jam tetap global).
  Future<void> saveWeeklyHours(bool enabled, List<Map<String, dynamic>> weekly) async {
    await _api.put('/admin/operating-hours', body: {
      'per_day_enabled': enabled,
      'weekly': weekly,
    });
  }

  /// POST /admin/operating-hours/overrides - simpan/timpa pengecualian tanggal.
  Future<void> saveDateOverride(Map<String, dynamic> override) async {
    await _api.post('/admin/operating-hours/overrides', body: override);
  }

  /// DELETE /admin/operating-hours/overrides/:date.
  Future<void> deleteDateOverride(String date) async {
    await _api.delete('/admin/operating-hours/overrides/$date');
  }

  // --- Page builder (landing) ---

  /// GET /admin/page-builder → {profile, page{version,sections[]}, theme,
  /// booking_form, preview_url, preview_mobile}. Dikembalikan mentah.
  Future<Map<String, dynamic>> getPageBuilder() async {
    final res = await _api.get('/admin/page-builder');
    return res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
  }

  /// PUT /admin/page-builder - kirim page (section terurut) + theme + booking_form.
  /// Theme & form dipertahankan apa adanya dari state; hanya page yang berubah.
  Future<void> savePageBuilder({
    required Map<String, dynamic> page,
    required dynamic theme,
    required dynamic bookingForm,
  }) async {
    await _api.put(
      '/admin/page-builder',
      body: {
        'page': page,
        'theme': theme ?? const {},
        'booking_form': bookingForm ?? const {},
      },
    );
  }

  // Simpan sementara untuk mode demo (biar perubahan terlihat dalam sesi).
  static CancellationPolicy _demo = CancellationPolicy.initial;

  Future<CancellationPolicy> getCancellation() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return _demo;
    }
    final res = await _api.get('/admin/cancellation-settings');
    return CancellationPolicy.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<CancellationPolicy> saveCancellation(CancellationPolicy p) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      _demo = p;
      return p;
    }
    final res = await _api.put(
      '/admin/cancellation-settings',
      body: p.toJson(),
    );
    final data = (res is Map && res['data'] is Map)
        ? Map<String, dynamic>.from(res['data'] as Map)
        : null;
    return data != null ? CancellationPolicy.fromJson(data) : p;
  }

  // --- Kebijakan DP (Down Payment) ---

  static dynamic _demoDpPolicy = {
    'dp_enabled': false,
    'dp_percentage': 0,
    'resource_configs': [],
  };

  /// GET /deposit-settings → global DP policy dari backend.
  /// Response: {dp_enabled, dp_percentage, resource_configs[]}
  Future<dynamic> getBookingDpPolicy() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return _demoDpPolicy;
    }
    try {
      final res = await _api.get('/admin/deposit-settings');
      return res is Map
          ? res
          : {'dp_enabled': false, 'dp_percentage': 0, 'resource_configs': []};
    } catch (_) {
      return {'dp_enabled': false, 'dp_percentage': 0, 'resource_configs': []};
    }
  }

  /// PUT /deposit-settings → simpan global DP policy.
  /// Body: {dp_enabled, dp_percentage, resource_configs[]}
  Future<void> saveBookingDpPolicy(Map<String, dynamic> policy) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      _demoDpPolicy = policy;
      return;
    }
    await _api.put('/admin/deposit-settings', body: policy);
  }

  // --- Owner Account Settings ---

  /// GET /admin/account → data akun owner (name, email, password status, google link).
  Future<Map<String, dynamic>> getOwnerAccount() async {
    try {
      final res = await _api.get('/admin/account');
      return res is Map ? Map<String, dynamic>.from(res) : {};
    } catch (_) {
      return {};
    }
  }

  /// POST /admin/account/password/change → ubah password (ada password lama)
  /// atau POST /admin/account/password/setup → setup password pertama kali.
  Future<void> updateOwnerPassword({
    String? oldPassword,
    required String newPassword,
  }) async {
    if (oldPassword == null || oldPassword.isEmpty) {
      // Setup pertama kali (no old password)
      await _api.post(
        '/admin/account/password/setup',
        body: {'new_password': newPassword},
      );
    } else {
      // Change (ada old password)
      await _api.post(
        '/admin/account/password/change',
        body: {'old_password': oldPassword, 'new_password': newPassword},
      );
    }
  }

  /// PUT /admin/account/identity → ubah nama & email owner.
  Future<void> updateOwnerIdentity({
    required String name,
    required String email,
  }) async {
    await _api.put(
      '/admin/account/identity',
      body: {'name': name.trim(), 'email': email.trim()},
    );
  }

  /// POST /admin/account/google/link → hubungkan akun Google owner.
  /// [idToken] didapat dari GoogleAuthService (audience = Web client ID).
  Future<void> linkOwnerGoogle(String idToken) async {
    await _api.post('/admin/account/google/link', body: {'id_token': idToken});
  }

  /// DELETE /admin/account → hapus (soft-delete) akun owner & workspace.
  /// Backend wajib: confirm_text = slug workspace; current_password bila owner
  /// punya password. Gagal bila masih ada staff aktif.
  Future<void> deleteOwnerAccount({
    required String confirmText,
    String? currentPassword,
  }) async {
    await _api.delete(
      '/admin/account',
      body: {
        'confirm_text': confirmText,
        if (currentPassword != null && currentPassword.isNotEmpty)
          'current_password': currentPassword,
      },
    );
  }

  // --- Onboarding Progress ---

  /// GET /admin/tenant/onboarding-summary → langkah setup + status publikasi.
  /// Response: {steps:[{id,label,description,href,complete,required}],
  ///            is_published, can_publish, progress_percent}
  Future<Map<String, dynamic>> getOnboardingProgress() async {
    try {
      final res = await _api.get('/admin/tenant/onboarding-summary');
      return res is Map ? Map<String, dynamic>.from(res) : {'steps': []};
    } catch (_) {
      return {'steps': []};
    }
  }

  /// POST /admin/tenant/publish → terbitkan bisnis ke customer. Melempar
  /// ApiException (400 code=setup_incomplete + blocking) bila belum siap.
  Future<void> publishTenant() => _api.post('/admin/tenant/publish');

  /// POST /admin/tenant/unpublish → sembunyikan bisnis dari customer.
  Future<void> unpublishTenant() => _api.post('/admin/tenant/unpublish');

  /// POST /admin/tenant/onboarding/guided-done → tandai Guided Setup Flow
  /// selesai/ditutup (done=true) atau tampilkan ulang (done=false). Server-side.
  Future<void> markGuidedSetupDone({bool done = true}) =>
      _api.post('/admin/tenant/onboarding/guided-done', body: {'done': done});

  /// POST /admin/tenant/onboarding/tour-done → tandai First-run Product Tour
  /// (Lapis B) selesai/ditutup. Server-side (lintas device).
  Future<void> markTourDone({bool done = true}) =>
      _api.post('/admin/tenant/onboarding/tour-done', body: {'done': done});

  /// GET /admin/tenant/dinein-readiness → {published, ready, blocking[], warnings[]}.
  /// Kesiapan tayang "Makan di tempat" (dine-in) untuk tenant kasir/F&B.
  Future<Map<String, dynamic>> dineInReadiness() async {
    final res = await _api.get('/admin/tenant/dinein-readiness');
    return res is Map ? Map<String, dynamic>.from(res) : const {};
  }

  /// POST /admin/tenant/fnb-publish {published} → tayang/sembunyikan di "Makan di
  /// tempat". Melempar ApiException (422 code=dinein_not_ready + blocking).
  Future<void> setFnbPublished(bool published) =>
      _api.post('/admin/tenant/fnb-publish', body: {'published': published});

  /// PUT /admin/tenant/takeaway-enabled {enabled} → izinkan pesanan bawa pulang
  /// (tanpa meja) dari halaman publik. Terpisah dari fnb_published.
  Future<void> setTakeawayEnabled(bool enabled) =>
      _api.put('/admin/tenant/takeaway-enabled', body: {'enabled': enabled});

  /// POST /admin/tenant/discover-listed {listed} → tampil/sembunyikan bisnis dari
  /// Jelajah Bookinaja (unlisted). Halaman & link booking tetap aktif.
  Future<void> setDiscoverListed(bool listed) =>
      _api.post('/admin/tenant/discover-listed', body: {'listed': listed});

  /// POST /admin/tenant/menu-public {public} → tampil/sembunyikan section
  /// menu/produk di halaman publik (terpisah dari fnb_published & is_published).
  Future<void> setMenuPublic(bool public) =>
      _api.post('/admin/tenant/menu-public', body: {'public': public});

  /// GET /admin/tenant/self-order-timing → {self_order_payment_timing}.
  /// Alur bayar self-order: 'pay_first' (bayar dulu) | 'pay_later' (bayar nanti).
  Future<String> getSelfOrderTiming() async {
    final res = await _api.get('/admin/tenant/self-order-timing');
    final m = res is Map ? Map<String, dynamic>.from(res) : const {};
    return '${m['self_order_payment_timing'] ?? 'pay_first'}';
  }

  /// PUT /admin/tenant/self-order-timing {timing}.
  Future<void> setSelfOrderTiming(String timing) =>
      _api.put('/admin/tenant/self-order-timing', body: {'timing': timing});

  // --- Payment Setup Wizard ---

  // --- Staff & akses (roles + staff) ---
  // Endpoint owner-only & gated fitur (RolePermissions/StaffAccounts): backend
  // membalas 403 pada paket yang tak mendukung - biarkan ApiException naik agar
  // UI bisa tampilkan upsell.

  /// GET /admin/settings/staff → {items:[User]}.
  Future<List<StaffMember>> getStaff() async {
    final res = await _api.get('/admin/settings/staff');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => StaffMember.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// GET /admin/settings/roles → {items:[StaffRole]}.
  Future<List<StaffRole>> getRoles() async {
    final res = await _api.get('/admin/settings/roles');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => StaffRole.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// POST /admin/settings/staff → buat staff baru (name, email, password, role_id).
  Future<void> createStaff({
    required String name,
    required String email,
    required String password,
    required String roleId,
  }) => _api.post(
    '/admin/settings/staff',
    body: {
      'name': name,
      'email': email,
      'password': password,
      'role_id': roleId,
    },
  );

  /// PUT /admin/settings/staff/:id → ubah nama/email/peran (password tak diubah di sini).
  Future<void> updateStaff({
    required String id,
    required String name,
    required String email,
    required String roleId,
  }) => _api.put(
    '/admin/settings/staff/$id',
    body: {'name': name, 'email': email, 'role_id': roleId},
  );

  /// DELETE /admin/settings/staff/:id.
  Future<void> deleteStaff(String id) =>
      _api.delete('/admin/settings/staff/$id');

  /// POST /admin/settings/roles → buat peran (name, description, permission_keys, is_default).
  Future<StaffRole> createRole(StaffRole r) async {
    final res = await _api.post(
      '/admin/settings/roles',
      body: {
        'name': r.name,
        'description': r.description,
        'permission_keys': r.permissionKeys,
        'is_default': r.isDefault,
      },
    );
    return res is Map ? StaffRole.fromJson(Map<String, dynamic>.from(res)) : r;
  }

  /// PUT /admin/settings/roles/:id → ubah peran.
  Future<StaffRole> updateRole(StaffRole r) async {
    final res = await _api.put(
      '/admin/settings/roles/${r.id}',
      body: {
        'name': r.name,
        'description': r.description,
        'permission_keys': r.permissionKeys,
        'is_default': r.isDefault,
      },
    );
    return res is Map ? StaffRole.fromJson(Map<String, dynamic>.from(res)) : r;
  }

  /// DELETE /admin/settings/roles/:id.
  Future<void> deleteRole(String id) =>
      _api.delete('/admin/settings/roles/$id');

  /// GET /admin/settings/activity → {items:[AuditLogEntry]} (owner-only).
  /// Log aktivitas: siapa mengubah apa (staff/role/settings/publish).
  Future<List<ActivityEntry>> getActivity() async {
    final res = await _api.get('/admin/settings/activity');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => ActivityEntry.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// GET /admin/payment-setup/status → kesiapan pembayaran. Backend membungkus
  /// di `data`: {gateway_usable, manual_usable, has_online, needs_setup, ...}.
  Future<Map<String, dynamic>> getPaymentSetupStatus() async {
    try {
      final res = await _api.get('/admin/payment-setup/status');
      if (res is Map && res['data'] is Map) {
        return Map<String, dynamic>.from(res['data'] as Map);
      }
      return res is Map ? Map<String, dynamic>.from(res) : {};
    } catch (_) {
      return {};
    }
  }

  // --- Aturan harga fleksibel (Pro) ---
  // Melempar ApiException(403) bila plan tak berhak → caller tampilkan paywall.

  Future<List<PricingRule>> pricingRules() async {
    final res = await _api.get('/admin/pricing-rules');
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => PricingRule.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<PricingRule> createPricingRule(PricingRule rule) async {
    final res = await _api.post('/admin/pricing-rules', body: rule.toInput());
    return PricingRule.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<PricingRule> updatePricingRule(String id, PricingRule rule) async {
    final res = await _api.put('/admin/pricing-rules/$id', body: rule.toInput());
    return PricingRule.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<void> deletePricingRule(String id) =>
      _api.delete('/admin/pricing-rules/$id');

  // --- Promo BOGO (beli 1 gratis 1 lintas-booking, Pro) ---
  // Melempar ApiException(403) bila plan tak berhak → caller tampilkan paywall.

  Future<List<BogoPromo>> bogoPromos() async {
    final res = await _api.get('/admin/bogo-promos');
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => BogoPromo.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<BogoPromo> createBogoPromo(BogoPromo promo) async {
    final res = await _api.post('/admin/bogo-promos', body: promo.toInput());
    return BogoPromo.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<BogoPromo> updateBogoPromo(String id, BogoPromo promo) async {
    final res = await _api.put('/admin/bogo-promos/$id', body: promo.toInput());
    return BogoPromo.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<void> deleteBogoPromo(String id) =>
      _api.delete('/admin/bogo-promos/$id');

  // ---- Bookinaja Pay (QRIS otomatis akun platform) ----

  Future<BPayOverview> bpayOverview() async {
    final res = await _api.get('/admin/bookinaja-pay');
    return BPayOverview.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<void> bpaySetChannels({required bool online, required bool kasir}) async {
    await _api.put('/admin/bookinaja-pay/channels', body: {'online_enabled': online, 'kasir_enabled': kasir});
  }

  Future<void> bpayAcceptTerms() async {
    await _api.post('/admin/bookinaja-pay/terms/accept', body: const {});
  }

  Future<void> bpaySaveAccount(Map<String, dynamic> body) async {
    await _api.put('/admin/bookinaja-pay/account', body: body);
  }

  Future<List<BPayLedgerItem>> bpayLedger({int limit = 50}) async {
    final res = await _api.get('/admin/bookinaja-pay/ledger?limit=$limit');
    final items = res is Map && res['items'] is List ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) => BPayLedgerItem.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  Future<List<BPayLedgerItem>> bpayPayoutTransactions(String id) async {
    final res = await _api.get('/admin/bookinaja-pay/payouts/$id/transactions');
    final items = res is Map && res['items'] is List ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) => BPayLedgerItem.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  Future<List<BPayWithdrawal>> bpayWithdrawals() async {
    final res = await _api.get('/admin/bookinaja-pay/withdrawals');
    final items = res is Map && res['items'] is List ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) => BPayWithdrawal.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  Future<void> bpayRequestWithdrawal(int amount) async {
    await _api.post('/admin/bookinaja-pay/withdrawals', body: {'amount': amount});
  }

  Future<void> bpayCancelWithdrawal(String id) async {
    await _api.post('/admin/bookinaja-pay/withdrawals/$id/cancel', body: const {});
  }

  Future<void> bpayRefund({required String ledgerId, required int amount, required String reason}) async {
    await _api.post('/admin/bookinaja-pay/refunds', body: {'ledger_id': ledgerId, 'amount': amount, 'reason': reason});
  }

  // --- Integrasi Google Calendar (/admin/integrations/google-calendar) ---

  Map<String, dynamic> _map(dynamic r) => r is Map ? Map<String, dynamic>.from(r) : <String, dynamic>{};

  Future<Map<String, dynamic>> googleCalendarStatus() async =>
      _map(await _api.get('/admin/integrations/google-calendar'));

  /// URL persetujuan Google (dibuka di browser eksternal).
  Future<String> googleCalendarConnectUrl() async {
    final r = _map(await _api.post('/admin/integrations/google-calendar/connect',
        // Setelah izin Google, callback membuka app lagi via deep link ini.
        body: const {'return_to': 'bookinaja://gcal'}));
    return '${r['auth_url'] ?? ''}';
  }

  Future<Map<String, dynamic>> googleCalendarSync() async =>
      _map(await _api.post('/admin/integrations/google-calendar/sync', body: const {}));

  Future<void> googleCalendarDisconnect() async {
    await _api.post('/admin/integrations/google-calendar/disconnect', body: const {});
  }

  // ── Nomor WhatsApp pengirim per tenant ──
  Future<Map<String, dynamic>> waSenderStatus() async => _map(await _api.get('/admin/wa-sender'));

  Future<Map<String, dynamic>> waSenderSetEnabled(bool on) async =>
      _map(await _api.put('/admin/wa-sender/enabled', body: {'enabled': on}));

  Future<Map<String, dynamic>> waSenderSetCustomerNotif(bool on) async =>
      _map(await _api.put('/admin/wa-sender/customer-notif', body: {'enabled': on}));

  Future<void> waSenderTest(String phone) async {
    await _api.post('/admin/wa-sender/test', body: {'phone': phone});
  }

  /// Tiket utk halaman Embedded Signup tetap (bookinaja.com/connect/whatsapp):
  /// {ticket, app_id, config_id}.
  Future<Map<String, dynamic>> waSenderSignupTicket() async =>
      _map(await _api.post('/admin/wa-sender/waba/ticket', body: const {}));

  Future<Map<String, dynamic>> waSenderDisconnect() async =>
      _map(await _api.post('/admin/wa-sender/disconnect', body: const {}));
}
