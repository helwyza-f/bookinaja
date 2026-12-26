import '../models/permissions.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/account.dart';
import '../models/customer_account.dart';
import '../models/subscription_view.dart';
import '../models/workspace.dart';
import '../repositories/auth_repository.dart';
import '../repositories/customer_auth_repository.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../ui/google_auth_service.dart';
import '../ui/push_service.dart';
import '../app_policy.dart';
import '../utils/biz_time.dart';
import 'async_value.dart';

export '../repositories/customer_auth_repository.dart' show GoogleLoginOutcome;
export '../repositories/auth_repository.dart' show SlugCheck;

/// Peran sesi aktif. Satu app melayani dua dunia: staff tenant & pelanggan.
enum AuthRole { none, tenantStaff, customer }

/// Auth account-first untuk staff (login → pilih workspace → operasional) dan
/// auth pelanggan (OTP WA / email → langsung masuk). Dibedakan lewat [role].
class AuthController extends ChangeNotifier {
  AuthController(this._repo, this._customerRepo) {
    _subscriptionRealtime = RealtimeBus.instance.events.listen(
      _onRealtimeEvent,
    );
  }
  final AuthRepository _repo;
  final CustomerAuthRepository _customerRepo;
  StreamSubscription<RealtimeEvent>? _subscriptionRealtime;
  Timer? _subscriptionRefreshDebounce;

  void _onRealtimeEvent(RealtimeEvent event) {
    if (_role != AuthRole.tenantStaff ||
        event.type.toLowerCase() != 'subscription.payment_approved') {
      return;
    }
    _subscriptionRefreshDebounce?.cancel();
    _subscriptionRefreshDebounce = Timer(
      const Duration(milliseconds: 300),
      () => _refreshAppMode(),
    );
  }

  AuthRole _role = AuthRole.none;
  Account? _account;
  Workspace? _workspace;
  CustomerAccount? _customer;
  bool _booting = true;
  bool _submitting = false;
  String? _error;
  AsyncValue<List<Workspace>> _workspaces = const AsyncValue.loading();

  // Mode Aplikasi tenant aktif - menentukan gating booking & dua jenis kasir.
  // Lihat [AppModeConfig].
  AppModeConfig _appMode = AppModeConfig.fallback;

  // Status langganan (grace) tenant aktif. Menentukan boleh/tidak membuat item
  // baru (selaras middleware backend RequireActiveSubscription).
  GraceState _grace = GraceState.none;

  // Tier langganan & fitur efektif tenant aktif (dari bootstrap), untuk paywall
  // & layar langganan.
  String _plan = '';
  List<String> _planFeatures = const [];

  // Kategori bisnis tenant aktif (dari bootstrap) - menyetir istilah katalog
  // (Menu vs Produk). Lihat utils/catalog_labels.dart.
  String _businessCategory = '';

  // Kapabilitas self-order EFEKTIF (override tenant + default kategori, dihitung
  // backend). Gate UI self-order (QR meja, Terima pesanan). Default true agar
  // backend lama tak mengunci.
  bool _offersSelfOrder = true;
  // Override self-order mentah (null = ikut default kategori) - nilai toggle.
  bool? _selfOrderEnabled;

  // Peran + izin efektif user di workspace aktif (dari bootstrap). Sumber
  // kebenaran gating UI sadar-izin (staff vs owner). Owner: role='owner',
  // _permissions kosong tapi can() selalu true (bypass, selaras backend).
  String _bootstrapRole = '';
  Set<String> _permissions = const {};

  AuthRole get role => _role;
  bool get isStaff => _role == AuthRole.tenantStaff;
  bool get isCustomer => _role == AuthRole.customer;

  Account? get account => _account;

  /// Akun belum punya No. WhatsApp. Hanya dipakai form buat bisnis: owner tenant
  /// BARU wajib mengisinya (jalur Google/Apple tak menanyakannya). Staff (akunnya
  /// dibuat owner tanpa nomor) dan tenant lama tidak pernah diminta.
  bool _needsPhone = false;
  bool get needsPhone => _needsPhone && isStaff;

  /// Hapus akun yang belum punya bisnis lalu keluar.
  Future<void> deleteAccountWithoutWorkspace(String confirmEmail) async {
    await _repo.deleteAccountWithoutWorkspace(confirmEmail);
    await logout();
  }

  /// Langkah WhatsApp dilalui di alur daftar ini (untuk stepper Bisnis).
  bool usedPhoneStep = false;

  Future<void> saveAccountPhone(String phone) async {
    await _repo.updateAccountPhone(phone);
    final a = _account;
    if (a != null) {
      _account = Account(
        id: a.id,
        name: a.name,
        email: a.email,
        phone: phone,
        passwordSetupRequired: a.passwordSetupRequired,
      );
    }
    _needsPhone = false;
    usedPhoneStep = true;
    notifyListeners();
  }

  /// Sesi yang di-restore tak menyimpan nomor: ambil dari server bila kosong.
  /// Server juga tak punya nomor → [needsPhone], form buat bisnis memintanya.
  /// Gagal (offline) diabaikan; dicek ulang saat form dikirim.
  Future<void> loadAccountPhone() async {
    final a = _account;
    if (a == null || isDemo || a.phone.trim().isNotEmpty) return;
    try {
      final fresh = await _repo.fetchAccount();
      // Akun bisa sudah berganti/keluar selama menunggu.
      if (!identical(_account, a) || fresh.id.isEmpty) return;
      if (fresh.phone.trim().isEmpty) {
        _needsPhone = true;
        notifyListeners();
        return;
      }
      _account = Account(
        id: a.id,
        name: a.name,
        email: a.email,
        phone: fresh.phone.trim(),
        passwordSetupRequired: a.passwordSetupRequired,
      );
      notifyListeners();
    } catch (_) {}
  }

  Workspace? get workspace => _workspace;
  CustomerAccount? get customer => _customer;
  bool get isLoggedIn => _role != AuthRole.none;
  bool get hasWorkspace => _workspace != null;
  bool get booting => _booting;
  bool get submitting => _submitting;
  String? get error => _error;
  AsyncValue<List<Workspace>> get workspaces => _workspaces;

  String get appMode => _appMode.appMode;

  /// Booking aktif - tab Booking, dashboard booking & operations booking tampil.
  /// Mati hanya di mode `pos_only` (kasir saja).
  bool get bookingEnabled => _appMode.appMode != 'pos_only';

  /// Mode punya transaksi kasir (semua selain `booking_only`) - sumbu kanal
  /// "Kasir" di laporan & izin per kanal. Paritas web `appMode !== "booking_only"`.
  bool get posModeActive => _appMode.appMode != 'booking_only';

  /// Kasir A (walk-in / customer, berdiri sendiri): quick action dashboard &
  /// tile More hub. Selalu aktif di `pos_only`; di `booking_pos` ikut toggle.
  bool get kasirEnabled =>
      _appMode.appMode == 'pos_only' ||
      (_appMode.appMode == 'booking_pos' && _appMode.posStandalone);

  /// F&B nempel ke sesi: tombol "Tambah F&B" di detail booking. Hanya di
  /// `booking_pos` (ikut toggle). `booking_only` = reservasi murni (mati),
  /// `pos_only` = tak ada sesi (mati).
  bool get sessionFnbEnabled =>
      _appMode.appMode == 'booking_pos' && _appMode.posOnSession;

  /// Add-on/layanan resource nempel ke sesi: tombol "Add-on" di detail booking.
  /// Aturan sama seperti [sessionFnbEnabled].
  bool get sessionAddonEnabled =>
      _appMode.appMode == 'booking_pos' && _appMode.posAddonOnSession;

  /// Ada aktivitas point-of-sale apa pun (kasir standalone / F&B / add-on di
  /// sesi). Dipakai untuk: (a) menampilkan pengelolaan Menu F&B selama F&B boleh
  /// dijual di sesi walau kasir standalone mati, dan (b) memberi label papan
  /// operasional "POS" hanya bila memang ada penjualan - `booking_only` murni
  /// reservasi jadi papannya "Operasi", bukan "POS".
  bool get hasPosActivity =>
      kasirEnabled || sessionFnbEnabled || sessionAddonEnabled;

  /// Langganan tenant tidak aktif (trial habis / belum bayar) → mode grace:
  /// boleh transaksi, tak boleh buat item baru. Untuk banner & disable tombol.
  bool get graceActive => _grace.graceActive;

  /// Boleh membuat item baru (unit/resource/promo/item F&B). Kebalikan grace.
  bool get canCreate => _grace.canCreate;

  /// Fase eskalasi grace berbasis waktu: 0 aktif | 1 soft | 2 friksi | 3 lock.
  int get gracePhase => _grace.phase;

  /// Umur grace (hari sejak langganan lewat) & ambang hari lock, utk hitung
  /// mundur di banner/interstitial.
  int get graceDays => _grace.days;
  int get graceLockDay => _grace.lockDay;

  /// Boleh membuat transaksi/booking/order baru. False hanya di fase lock.
  bool get transactionsAllowed => _grace.transactionsAllowed;

  /// Tier langganan tenant (free|trial|starter|pro|scale).
  String get plan => _plan;

  /// Status langganan (trial|active|inactive|expired|...).
  String get subscriptionStatus => _grace.status;

  /// Fitur efektif (grace-aware) yang aktif untuk tenant.
  List<String> get planFeatures => _planFeatures;

  /// Fitur [key] termasuk dalam paket efektif tenant? (mis. 'inventory').
  bool hasFeature(String key) => _planFeatures.contains(key);

  /// Kategori bisnis tenant aktif (gaming_hub, cafe, dll). Kosong = belum tahu.
  String get businessCategory => _businessCategory;

  /// Kapabilitas self-order efektif - gate UI (QR meja, Terima pesanan).
  bool get offersSelfOrder => _offersSelfOrder;

  /// Override self-order mentah (null = ikut default kategori). Nilai toggle.
  bool? get selfOrderEnabled => _selfOrderEnabled;

  /// Set override self-order lalu muat ulang bootstrap agar gate UI ter-update.
  Future<void> setSelfOrderEnabled(bool? enabled) async {
    await _repo.setSelfOrderEnabled(enabled);
    await _refreshAppMode();
  }

  /// Owner workspace aktif - hanya owner yang boleh area owner (billing, profil,
  /// pengaturan, staff, publish). Sumber utama = bootstrap (`user.role`), fallback
  /// ke role workspace dari picker sebelum bootstrap selesai.
  bool get isOwner =>
      _bootstrapRole == 'owner' ||
      (_workspace?.role ?? '').toLowerCase() == 'owner';

  /// Punya izin [key]? Owner selalu true (bypass, selaras middleware backend).
  /// Untuk staff, cek daftar izin efektif (sudah di-expand backend).
  bool can(String key) => isOwner || _permissions.contains(key);

  /// Punya salah satu dari [keys]? Owner selalu true.
  bool canAny(Iterable<String> keys) =>
      isOwner || keys.any(_permissions.contains);

  /// Akhir masa berlaku langganan/trial.
  DateTime? get periodEnd => _grace.periodEnd;

  /// Sisa hari trial (null bila bukan trial atau tanpa tanggal). Dipakai chip
  /// nudge di header dashboard.
  int? get trialDaysLeft {
    if (subscriptionStatus != 'trial' || _grace.periodEnd == null) return null;
    final d = _grace.periodEnd!.difference(DateTime.now()).inDays;
    return d < 0 ? 0 : d;
  }

  /// Deskriptor state langganan - sumber kebenaran untuk hero & kartu status.
  SubView get subView => SubView.of(
    grace: graceActive,
    status: subscriptionStatus,
    plan: _plan,
    trialDaysLeft: trialDaysLeft,
    periodEnd: _grace.periodEnd,
    gracePhase: gracePhase,
    daysToLock: (graceLockDay - graceDays).clamp(0, 9999),
    appMode: appMode,
    lifetimeDeal: _grace.lifetimeDeal,
  );

  bool get lifetimeDeal => _grace.lifetimeDeal;

  /// Pakai zona waktu tenant aktif untuk semua jam di app. Disimpan per tenant
  /// supaya tetap benar saat bootstrap gagal (offline).
  Future<void> _applyTimezone(String timezone) async {
    final slug = _repo.activeSlug;
    try {
      final p = await SharedPreferences.getInstance();
      final key = 'biz_tz_$slug';
      if (timezone.isEmpty) {
        setBizTimezone(p.getString(key) ?? '');
        return;
      }
      setBizTimezone(timezone);
      await p.setString(key, timezone);
    } catch (_) {
      setBizTimezone(timezone);
    }
  }

  Future<void> _refreshAppMode({bool notify = true}) async {
    final res = await _repo.fetchBootstrap();
    _appMode = res.appMode;
    _grace = res.grace;
    _plan = res.plan;
    _planFeatures = res.planFeatures;
    if (res.role.isNotEmpty) _bootstrapRole = res.role;
    _permissions = Perm.expand(res.permissionKeys);
    if (res.businessCategory.isNotEmpty) _businessCategory = res.businessCategory;
    _offersSelfOrder = res.offersSelfOrder;
    _selfOrderEnabled = res.selfOrderEnabled;
    await _applyTimezone(res.timezone);
    if (notify) notifyListeners();
  }

  /// Muat ulang Mode Aplikasi (mis. setelah owner mengubahnya di pengaturan)
  /// agar gating booking/kasir/nav ikut ter-update tanpa login ulang.
  Future<void> refreshAppMode() => _refreshAppMode();

  // Intro sekali-tampil untuk pemasangan pertama (SharedPreferences).
  static const _kIntroSeen = 'intro_seen';
  bool _introSeen =
      true; // aman-default: jangan tampilkan intro sampai flag dibaca

  /// True bila user sudah pernah melihat onboarding intro (atau sudah login).
  bool get introSeen => _introSeen;

  /// Tandai intro sudah dilihat lalu pindah ke landing. Best-effort persist.
  Future<void> markIntroSeen() async {
    _introSeen = true;
    notifyListeners();
    // Izin notifikasi diminta tepat setelah slide onboarding selesai.
    unawaited(PushService.instance.requestPermission());
    try {
      final p = await SharedPreferences.getInstance();
      await p.setBool(_kIntroSeen, true);
    } catch (_) {
      /* diamkan - cukup untuk sesi ini */
    }
  }

  Future<void> bootstrap() async {
    // Baca flag intro dulu (murah); menentukan onboarding vs langsung landing.
    try {
      final p = await SharedPreferences.getInstance();
      _introSeen = p.getBool(_kIntroSeen) ?? false;
    } catch (_) {
      _introSeen = true; // gagal baca → jangan blokir dengan intro
    }
    // Coba restore sesi customer dulu; kalau bukan, baru sesi staff.
    final cust = await _customerRepo.restore();
    if (cust != null && !AppPolicy.customerApp) {
      // App khusus bisnis: sesi customer lama di perangkat dibersihkan.
      try {
        await _repo.logout();
      } catch (_) {}
    } else if (cust != null) {
      _customer = cust;
      _role = AuthRole.customer;
      _booting = false;
      notifyListeners();
      return;
    }
    final restored = await _repo.restore();
    if (restored != null) {
      _account = restored.account;
      _workspace = restored.workspace;
      _role = AuthRole.tenantStaff;
    }
    // Resolve Mode Aplikasi (booking/pos) + izin SEBELUM melepas splash - supaya
    // appshell langsung render dengan nav/menu yang benar, bukan mode fallback
    // yang lalu "berkedip" ke mode asli. Dijaga timeout: jaringan lambat/gagal
    // tak boleh menahan splash selamanya - fallback appMode dipakai lalu boot
    // tetap lanjut (mode ter-update saat berikutnya fetch berhasil).
    if (_workspace != null) {
      try {
        await _refreshAppMode().timeout(const Duration(seconds: 6));
      } catch (_) {
        // Biarkan _appMode = fallback; boot tetap lanjut.
      }
      // Muat setelan kas dulu (bila hook sudah terpasang) - HomeShell mendarat
      // dengan gating kas benar tanpa gate splash tambahan.
      await _runWorkspaceReady(_workspace!.slug);
    }
    _booting = false;
    notifyListeners();
  }

  // ---------------- Staff (account-first) ----------------

  /// Sesi demo (tombol "Coba demo"): tanpa akun Bookinaja.
  bool get isDemo => _account?.email == AuthRepository.demoEmail;

  Future<List<Map<String, dynamic>>> demoTenants() => _repo.demoTenants();

  /// Masuk tenant demo tanpa password, langsung ke operasional.
  Future<bool> loginDemo(String slug, String name) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      final (acct, ws) = await _repo.demoLogin(slug, name);
      _account = acct;
      _needsPhone = false;
      _role = AuthRole.tenantStaff;
      try {
        await _refreshAppMode(notify: false).timeout(const Duration(seconds: 6));
      } catch (_) {}
      await _runWorkspaceReady(slug);
      _workspace = ws;
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Langkah 1: login account.
  Future<bool> login({required String email, required String password}) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      _account = await _repo.login(email: email, password: password);
      _needsPhone = _account!.phone.trim().isEmpty;
      _role = AuthRole.tenantStaff;
      await _autoSelectLastWorkspace(); // langsung masuk kalau last workspace masih valid
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Login Google (staff/account). idToken dari GoogleAuthService. Sama seperti
  /// [login]: sukses → auto-pilih last workspace bila ada.
  Future<bool> loginStaffGoogle(String idToken) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      _account = await _repo.loginWithGoogle(idToken);
      _needsPhone = _account!.phone.trim().isEmpty;
      _role = AuthRole.tenantStaff;
      await _autoSelectLastWorkspace();
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Login Apple (staff/account), sama seperti [loginStaffGoogle].
  Future<bool> loginStaffApple(String idToken, {String name = ''}) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      _account = await _repo.loginWithApple(idToken, name: name);
      _needsPhone = _account!.phone.trim().isEmpty;
      _role = AuthRole.tenantStaff;
      await _autoSelectLastWorkspace();
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Daftar akun staff/owner. Verifikasi email DITUNDA: sukses → langsung masuk
  /// (backend menerbitkan token) dan auto-pilih last workspace bila ada.
  /// Mengembalikan true bila langsung masuk; false bila backend tak menerbitkan
  /// token (fallback: layar verifikasi). Melempar bila gagal (mis. email sudah
  /// terdaftar) agar pemanggil menampilkan error.
  Future<bool> signupStaff({
    required String name,
    required String email,
    required String password,
    String phone = '',
  }) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      final acct = await _repo.signup(
        name: name,
        email: email,
        password: password,
        phone: phone,
      );
      if (acct == null) {
        _submitting = false;
        notifyListeners();
        return false;
      }
      _account = acct;
      _needsPhone = _account!.phone.trim().isEmpty;
      _role = AuthRole.tenantStaff;
      await _autoSelectLastWorkspace();
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      rethrow;
    }
  }

  /// Kirim ulang email verifikasi akun.
  Future<void> resendStaffEmailVerification(String email) =>
      _repo.resendEmailVerification(email);

  /// Minta reset password akun (owner & staff) - kirim link ke email.
  Future<void> requestPasswordReset(String email) =>
      _repo.requestPasswordReset(email);

  /// Deep-link: set password akun baru dari token link email.
  Future<void> verifyPasswordReset({
    required String token,
    required String newPassword,
  }) => _repo.verifyPasswordReset(token: token, newPassword: newPassword);

  /// Deep-link: verifikasi email dari token link ([owner] = link admin).
  Future<void> verifyEmailToken(String token, {required bool owner}) =>
      owner ? _repo.verifyOwnerEmail(token) : _repo.verifyAccountEmail(token);

  /// Hook: resolve side-effect per-tenant (mis. muat setelan kas) saat sebuah
  /// workspace menjadi aktif. Di-set app-level ([_AuthGate]) karena butuh
  /// CashController. Ditunggu SEBELUM notify transisi supaya HomeShell mendarat
  /// dengan state benar TANPA splash (login/boot), selaras dgn ganti-workspace.
  Future<void> Function(String slug)? onWorkspaceReady;

  Future<void> _runWorkspaceReady(String slug) async {
    final cb = onWorkspaceReady;
    if (cb == null || slug.isEmpty) return;
    try {
      await cb(slug).timeout(const Duration(seconds: 6));
    } catch (_) {
      /* jangan tahan transisi bila gagal */
    }
  }

  /// Setelah login: kalau ada last workspace & masih ada di daftar, pilih otomatis
  /// (skip layar pemilihan). Kalau tidak, biarkan picker yang tampil.
  Future<void> _autoSelectLastWorkspace() async {
    try {
      final list = await _repo.workspaces();
      _workspaces = AsyncValue.data(list);
      final last = await _repo.lastWorkspaceSlug();
      if (last == null) return;
      final match = list.where((w) => w.slug == last).toList();
      if (match.isNotEmpty) {
        await _repo.selectWorkspace(match.first);
        _workspace = match.first;
        await _refreshAppMode();
        // Muat setelan kas dulu (biar gate _AuthGate tak berkedip splash).
        await _runWorkspaceReady(match.first.slug);
      }
    } catch (_) {
      // Gagal ambil workspace di sini bukan fatal - picker akan coba lagi.
    }
  }

  /// Langkah 2: muat daftar workspace untuk dipilih.
  /// [silent]: data lama tetap tampil selama memuat; gagal → data lama dipertahankan.
  Future<void> loadWorkspaces({bool silent = false}) async {
    if (!silent) {
      _workspaces = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      _workspaces = AsyncValue.data(await _repo.workspaces());
    } catch (e) {
      if (!silent) _workspaces = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Arsipkan workspace (owner) lalu segarkan daftar picker.
  Future<void> archiveWorkspace(Workspace w, String confirmName) async {
    await _repo.archiveWorkspace(w.id, confirmName);
    await loadWorkspaces(silent: true);
  }

  /// Langkah 3: pilih workspace → masuk operasional.
  Future<void> selectWorkspace(Workspace w) async {
    await _repo.selectWorkspace(w);
    _workspace = w;
    notifyListeners();
    await _refreshAppMode();
  }

  /// Masuk workspace secara MULUS (dipakai pemilih workspace): aktifkan di server
  /// → muat app_mode → [onReady] (mis. muat setelan kas tenant baru) - SEMUA tanpa
  /// mengubah `_workspace`/notify dulu, supaya UI tetap di picker (bukan lompat ke
  /// splash). Baru setelah semua siap, `_workspace` di-set & satu notify memicu
  /// transisi tunggal ke HomeShell yang sudah benar. Bandingkan [selectWorkspace]
  /// yang flip lebih awal (untuk jalur boot/create yang memang lewat splash).
  Future<void> enterWorkspace(
    Workspace w, {
    Future<void> Function()? onReady,
  }) async {
    await _repo.selectWorkspace(w); // aktif di server (konteks app_mode & kas)
    try {
      await _refreshAppMode(notify: false).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Gagal/timeout → pakai app_mode yang ada; jangan menahan masuk.
    }
    if (onReady != null) {
      try {
        await onReady();
      } catch (_) {
        // Muat kas gagal tak boleh membatalkan masuk workspace.
      }
    }
    _workspace = w;
    notifyListeners();
  }

  /// Buat workspace baru lalu langsung pilih → masuk operasional (dashboard
  /// akan menuntun lengkapi setup lewat gerbang publikasi). Melempar exception
  /// dengan pesan backend bila gagal (mis. slug sudah dipakai) agar UI tampil.
  Future<void> createWorkspace(
    String name, {
    String appMode = 'booking_pos',
    String? slug,
    String? businessCategory,
    String? referralCode,
    String? whatsappNumber,
  }) async {
    final createdSlug = await _repo.createWorkspace(
      name,
      appMode: appMode,
      slug: slug,
      businessCategory: businessCategory,
      referralCode: referralCode,
      whatsappNumber: whatsappNumber,
    );
    final list = await _repo.workspaces();
    _workspaces = AsyncValue.data(list);
    final match = list.where((w) => w.slug == createdSlug).toList();
    final chosen = match.isNotEmpty
        ? match.first
        : (list.isNotEmpty ? list.last : null);
    if (chosen != null) {
      await selectWorkspace(chosen); // notify + refresh app mode
    } else {
      notifyListeners();
    }
  }

  /// Cek ketersediaan alamat (slug) workspace untuk pratinjau live.
  Future<SlugCheck> checkWorkspaceSlug(String slug) => _repo.checkSlug(slug);

  /// Ganti password akun (owner/staff). Melempar exception dgn pesan backend
  /// bila gagal (mis. password lama salah) agar UI bisa menampilkannya.
  Future<void> changeAccountPassword({
    required String oldPassword,
    required String newPassword,
  }) => _repo.changeAccountPassword(
    oldPassword: oldPassword,
    newPassword: newPassword,
  );

  /// Kembali ke pemilihan workspace (sesi account tetap).
  Future<void> switchWorkspace() async {
    await _repo.leaveWorkspace();
    _workspace = null;
    _appMode = AppModeConfig.fallback;
    _grace = GraceState.none;
    _bootstrapRole = '';
    _permissions = const {};
    notifyListeners();
  }

  // ---------------- Customer (pelanggan) ----------------

  /// Kirim OTP login WhatsApp. Lempar exception bila gagal (mis. nomor bisnis).
  Future<void> requestCustomerLoginOtp(String phone) =>
      _customerRepo.requestLoginOtp(phone);

  /// Verifikasi OTP login customer → masuk.
  Future<bool> verifyCustomerOtp({
    required String phone,
    required String code,
  }) {
    return _runCustomerAuth(
      () => _customerRepo.verifyOtp(phone: phone, code: code),
    );
  }

  /// Login customer via email + password.
  Future<bool> loginCustomerEmail({
    required String email,
    required String password,
  }) {
    return _runCustomerAuth(
      () => _customerRepo.loginEmail(email: email, password: password),
    );
  }

  /// Mulai pendaftaran customer (kirim OTP aktivasi). Tidak langsung masuk -
  /// UI lanjut ke layar verifikasi OTP. Lempar exception bila gagal.
  Future<void> startCustomerRegistration({
    required String name,
    required String phone,
    String? email,
    String? password,
  }) {
    return _customerRepo.startRegistration(
      name: name,
      phone: phone,
      email: email,
      password: password,
    );
  }

  Future<void> resendCustomerRegistrationOtp(String phone) =>
      _customerRepo.resendRegistrationOtp(phone);

  /// Lupa password customer (WA OTP) - minta kode.
  Future<void> requestCustomerPasswordReset(String phone) =>
      _customerRepo.requestPasswordResetOtp(phone);

  /// Lupa password customer (WA OTP) - verifikasi + set password baru.
  Future<void> verifyCustomerPasswordReset({
    required String phone,
    required String code,
    required String newPassword,
  }) => _customerRepo.verifyPasswordResetOtp(
    phone: phone,
    code: code,
    newPassword: newPassword,
  );

  /// Login Google (customer). Bila langsung terautentikasi, set sesi & masuk.
  /// Bila belum tertaut, kembalikan outcome `needsPhone` (claimToken) untuk UI
  /// meminta nomor WA → [customerGoogleClaim]. Melempar bila gagal.
  Future<GoogleLoginOutcome> customerGoogleLogin(String idToken) async {
    final outcome = await _customerRepo.loginWithGoogle(idToken);
    if (outcome.isAuthenticated) {
      _customer = outcome.account;
      _role = AuthRole.customer;
      notifyListeners();
    }
    return outcome;
  }

  /// Tautkan Google ke nomor WA → backend kirim OTP. Lanjut [verifyCustomerOtp].
  Future<void> customerGoogleClaim({
    required String claimToken,
    required String phone,
    String? name,
  }) => _customerRepo.claimGoogle(
    claimToken: claimToken,
    phone: phone,
    name: name,
  );

  Future<bool> _runCustomerAuth(
    Future<CustomerAccount> Function() action,
  ) async {
    _submitting = true;
    _error = null;
    notifyListeners();
    try {
      _customer = await action();
      _role = AuthRole.customer;
      _submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Terapkan profil customer terbaru ke sesi (setelah edit akun). Repo sudah
  /// menyimpan ke storage; di sini hanya menyegarkan cache + UI.
  void applyCustomer(CustomerAccount updated) {
    _customer = updated;
    notifyListeners();
  }

  /// Edit profil customer (nama/email). Melempar bila gagal (dipakai layar akun).
  Future<void> updateCustomerProfile({String? name, String? email}) async {
    applyCustomer(await _customerRepo.updateProfile(name: name, email: email));
  }

  Future<Map<String, dynamic>> customerSettings() => _customerRepo.settings();

  Future<void> uploadCustomerAvatar(String filePath) async {
    applyCustomer(await _customerRepo.uploadAvatar(filePath));
  }

  Future<void> linkCustomerGoogle(String idToken) async {
    applyCustomer(await _customerRepo.linkGoogle(idToken));
  }

  /// Ganti password customer.
  Future<void> updateCustomerPassword({
    required String current,
    required String next,
  }) async {
    applyCustomer(
      await _customerRepo.updatePassword(current: current, next: next),
    );
  }

  /// Minta OTP ganti nomor WhatsApp.
  Future<void> requestCustomerPhoneChange(String newPhone) =>
      _customerRepo.requestPhoneChange(newPhone);

  /// Verifikasi OTP ganti nomor WhatsApp.
  Future<void> verifyCustomerPhoneChange({
    required String newPhone,
    required String code,
  }) async {
    applyCustomer(
      await _customerRepo.verifyPhoneChange(newPhone: newPhone, code: code),
    );
  }

  /// Hapus akun customer lalu keluar. Backend membebaskan nomor/email sehingga
  /// bisa dipakai mendaftar akun baru. Melempar bila gagal (sesi tetap utuh).
  Future<void> deleteCustomerAccount() async {
    await _customerRepo.deleteAccount();
    await logout();
  }

  // ---------------- Umum ----------------

  Future<void> logout() async {
    // Feedback instan: bersihkan sesi & lempar ke landing DULU (notifyListeners
    // → _AuthGate rebuild), baru pembersihan jaringan di belakang. Sebelumnya UI
    // menunggu 3 round-trip (revoke server + unregister FCM + Google) → terasa
    // "loading" tanpa feedback saat ditekan.
    _clearSessionState();
    notifyListeners();
    // Token store & ApiClient masih utuh sampai _repo.logout() → revoke server
    // tetap bisa memakai refresh token. Semua best-effort (jaringan mati/lambat
    // tak menghalangi keluar).
    try {
      await _repo.revokeServerSession(); // cabut refresh token di server
      await PushService.instance.unregister(); // lepas token FCM perangkat ini
      await GoogleAuthService.signOut(); // lepas sesi Google lokal bila ada
    } catch (_) {
      // Diabaikan: sesi lokal sudah dibersihkan; pembersihan server best-effort.
    }
    await _repo.logout();
  }

  bool _forcingLogout = false;

  /// Force-logout terpusat saat server menolak 401 (token kedaluwarsa/dicabut).
  /// Berbeda dari [logout] biasa: TIDAK memanggil unregister FCM (panggilan
  /// jaringan yang bisa 401 lagi & memicu re-entrancy) dan di-guard agar hanya
  /// jalan sekali bila banyak request gagal berbarengan. Setelah state bersih,
  /// `_AuthGate` otomatis menampilkan LandingScreen. Aman dipanggil dari callback
  /// sinkron ApiClient.onUnauthorized (fire-and-forget).
  Future<void> forceLogout() async {
    if (_forcingLogout || _role == AuthRole.none) return;
    _forcingLogout = true;
    try {
      await GoogleAuthService.signOut();
      await _repo.logout(); // pembersihan lokal (secure storage + ApiClient)
      _clearSessionState();
      notifyListeners();
    } finally {
      _forcingLogout = false;
    }
  }

  void _clearSessionState() {
    _account = null;
    _needsPhone = false;
    _workspace = null;
    _customer = null;
    _role = AuthRole.none;
    _appMode = AppModeConfig.fallback;
    _grace = GraceState.none;
    _bootstrapRole = '';
    _permissions = const {};
  }

  @override
  void dispose() {
    _subscriptionRefreshDebounce?.cancel();
    _subscriptionRealtime?.cancel();
    super.dispose();
  }
}
