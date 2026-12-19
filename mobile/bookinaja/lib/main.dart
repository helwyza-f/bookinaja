import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/services.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:provider/provider.dart';

import 'api/api_client.dart';
import 'data/token_store.dart';
import 'data/session_refresher.dart';
import 'data/feedback_settings.dart';
import 'data/app_runtime_config.dart';
import 'ui/deep_link_service.dart';
import 'ui/analytics.dart';
import 'ui/sound.dart';
import 'ui/app_update_service.dart';
import 'ui/app_version_info.dart';
import 'repositories/auth_repository.dart';
import 'repositories/billing_repository.dart';
import 'repositories/customer_auth_repository.dart';
import 'repositories/booking_repository.dart';
import 'repositories/pos_repository.dart';
import 'repositories/customers_repository.dart';
import 'repositories/pos_feed_repository.dart';
import 'repositories/catalog_repository.dart';
import 'repositories/settings_repository.dart';
import 'repositories/cash_repository.dart';
import 'screens/cash_pin_sheet.dart' show promptManagerPin, managerPinActionPrompt;
import 'ui/nav_key.dart';
import 'repositories/inventory_repository.dart';
import 'dart:async';
import 'dart:io' show Platform;

import 'state/cash_controller.dart';
import 'state/inventory_controller.dart';
import 'repositories/fnb_repository.dart';
import 'repositories/dinein_repository.dart';
import 'repositories/tables_admin_repository.dart';
import 'repositories/expense_repository.dart';
import 'repositories/reports_repository.dart';
import 'repositories/resource_admin_repository.dart';
import 'repositories/discovery_repository.dart';
import 'repositories/customer_booking_repository.dart';
import 'repositories/customer_reservation_repository.dart';
import 'repositories/favorites_repository.dart';
import 'repositories/notifications_repository.dart';
import 'repositories/admin_notifications_repository.dart';
import 'repositories/reviews_repository.dart';
import 'repositories/loyalty_repository.dart';
import 'repositories/membership_repository.dart';
import 'state/notifications_controller.dart';
import 'state/admin_notifications_controller.dart';
import 'repositories/customer_payment_repository.dart';
import 'realtime/realtime_channels.dart';
import 'realtime/realtime_client.dart';
import 'models/permissions.dart';
import 'state/auth_controller.dart';
import 'state/bookings_controller.dart';
import 'state/dashboard_controller.dart';
import 'state/pos_controller.dart';
import 'state/customers_controller.dart';
import 'state/pos_feed_controller.dart';
import 'state/discovery_controller.dart';
import 'state/my_bookings_controller.dart';
import 'package:flutter_native_splash/flutter_native_splash.dart';
import 'theme.dart';
import 'screens/splash_screen.dart';
import 'screens/onboarding_screen.dart';
import 'screens/business_entry_screen.dart';
import 'screens/business_onboarding_screen.dart';
import 'app_policy.dart';
import 'screens/customer/customer_home_shell.dart';
import 'screens/workspace_picker_screen.dart';
import 'ui/app_shell.dart';
import 'ui/push_service.dart';

void main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  // Data format tanggal Bahasa Indonesia (nama bulan/hari) untuk kalender & intl.
  await initializeDateFormatting('id_ID', null);
  // Tahan native splash tetap di layar sampai app siap (booting selesai) - jadi
  // TAK ada splash-ganda / kedip: native langsung menyerahkan ke frame app.
  // Dilepas di [_AuthGate] saat booting selesai; ada safety-timeout di bawah
  // supaya tak pernah nyangkut bila bootstrap gagal/lama.
  FlutterNativeSplash.preserve(widgetsBinding: binding);
  Future<void>.delayed(const Duration(seconds: 8), FlutterNativeSplash.remove);
  // Android 15 (targetSdk 35) memaksa edge-to-edge: konten digambar di belakang
  // system bar. Buat kedua bar transparan dengan ikon gelap (tema terang) -
  // inset bawah ditangani global di MaterialApp.builder agar tak ada konten
  // ketutup nav bawah di layar mana pun.
  //
  // Edge-to-edge diaktifkan eksplisit (juga di Android < 15). Warna bar TIDAK
  // diset - setStatusBarColor/setNavigationBarColor usang di Android 15 (Play
  // Console: "layar penuh mungkin tidak ditampilkan"); bar transparan otomatis
  // pada mode edge-to-edge. Cukup atur warna ikon.
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarIconBrightness: Brightness.dark,
      statusBarBrightness: Brightness.light, // iOS: teks status bar gelap
      systemNavigationBarIconBrightness: Brightness.dark,
      systemNavigationBarContrastEnforced: false,
    ),
  );
  await BkFeedbackSettings.instance.load(); // preferensi haptic/suara lokal
  await AppVersionInfo.ensureLoaded(); // versi+build utk ditampilkan di layar (dari pubspec)
  final api = ApiClient();
  if (AppVersionInfo.full.isNotEmpty) {
    api.appVersion = '${Platform.isIOS ? 'ios' : 'android'}/${AppVersionInfo.full}';
  }
  api.onUpdateRequired = AppUpdateService.instance.onRequiredSignal;
  // Keranjang kasir masih terisi → dialog update wajib menunggu dulu.
  AppUpdateService.instance.isBusy = () =>
      (appNavigatorKey.currentContext?.read<PosController>().cartCount ?? 0) > 0;
  final tokenStore = TokenStore();

  // Refresh-on-401: sebelum force-logout, ApiClient coba tukar refresh token
  // (secure storage) → access token baru, lalu ulang request. Gagal → onUnauthorized.
  api.tokenRefresher = SessionRefresher(api, tokenStore).refresh;

  final authController = AuthController(
    AuthRepository(api, tokenStore),
    CustomerAuthRepository(api, tokenStore),
  )..bootstrap();

  // 401 dari sesi yang sedang login (token kedaluwarsa/dicabut) → force-logout
  // terpusat. `_AuthGate` menampilkan LandingScreen alih-alih toast acak.
  api.onUnauthorized = () => authController.forceLogout();

  final notificationsRepo = NotificationsRepository(api);
  final notificationsController = NotificationsController(notificationsRepo);
  final adminNotificationsRepo = AdminNotificationsRepository(api);
  // Badge notifikasi staff hanya untuk sesi bisnis (owner/staff). Saat sesi
  // customer, guard mencegah refresh realtime menembak endpoint AdminOnly (403).
  final adminNotificationsController = AdminNotificationsController(
    adminNotificationsRepo,
    isAdminSession: () =>
        authController.isLoggedIn && !authController.isCustomer,
  );

  // Push notification (FCM) - best-effort; gagal init tak menghentikan app.
  PushService.instance.bindApi(api);
  PushService.instance.onMessageReceived = () {
    // Segarkan HANYA inbox yang sesuai peran sesi aktif. Menyegarkan inbox
    // customer saat login staff (atau sebaliknya) menembak endpoint lintas-peran
    // → 401 sah → jangan sampai memicu alur sesi-berakhir.
    if (authController.isCustomer) {
      notificationsController.refresh();
    } else if (authController.isLoggedIn) {
      // Owner & staff (sesi admin) → badge notifikasi staff.
      adminNotificationsController.refresh();
    }
  };
  // Pemasangan pertama: izin notifikasi baru diminta setelah onboarding.
  final introSeen =
      (await SharedPreferences.getInstance()).getBool('intro_seen') ?? false;
  await PushService.instance.init(askPermission: introSeen);
  unawaited(BkSound.installNotificationSounds());

  // Analytics (best-effort, setelah Firebase.initializeApp di PushService).
  AnalyticsService.instance.init();

  // Deep-link (app_links + FCM) - router terpusat ke layar.
  DeepLinkService.instance.bind(authController);
  await DeepLinkService.instance.init();

  // Cek kontrol update (soft/force) setelah UI siap - best-effort, non-blocking.
  binding.addPostFrameCallback((_) => AppUpdateService.instance.check());
  // Muat config runtime (mis. nomor WA support dari admin panel) - best-effort.
  AppRuntimeConfig.instance.load();

  final cashRepo = CashRepository(api);
  // PIN Manajer: aksi berpelindung (hapus/batal transaksi) → keypad global,
  // PIN diverifikasi server lalu request diulang dgn header X-Manager-Pin.
  api.managerPinPrompter = (action) async {
    final ctx = appNavigatorKey.currentContext;
    if (ctx == null) return null;
    var length = 6;
    try {
      length = (await cashRepo.getManagerPin()).pinLength;
    } catch (_) {}
    if (!ctx.mounted) return null;
    return promptManagerPin(
      ctx,
      length: length,
      subtitle: managerPinActionPrompt(action),
      verify: (pin) async {
        try {
          await cashRepo.verifyManagerPin(pin);
          return null;
        } on ApiException catch (e) {
          return e.statusCode == 400 ? 'PIN salah' : e.message;
        } catch (_) {
          return 'Gagal memverifikasi PIN';
        }
      },
    );
  };

  runApp(
    BookinajaAdmin(
      authController: authController,
      bookingRepo: BookingRepository(api),
      billingRepo: BillingRepository(api),
      posRepo: PosRepository(api),
      customersRepo: CustomersRepository(api),
      posFeedRepo: PosFeedRepository(api),
      catalogRepo: CatalogRepository(api),
      settingsRepo: SettingsRepository(api),
      cashRepo: cashRepo,
      inventoryRepo: InventoryRepository(api),
      fnbRepo: FnbRepository(api),
      dineInRepo: DineInRepository(api),
      tablesAdminRepo: TablesAdminRepository(api),
      reportsRepo: ReportsRepository(api),
      expenseRepo: ExpenseRepository(api),
      resourceAdminRepo: ResourceAdminRepository(api),
      discoveryRepo: DiscoveryRepository(api),
      customerBookingRepo: CustomerBookingRepository(api),
      customerReservationRepo: CustomerReservationRepository(api),
      customerPaymentRepo: CustomerPaymentRepository(api),
      favoritesRepo: FavoritesRepository(api),
      notificationsRepo: notificationsRepo,
      adminNotificationsRepo: adminNotificationsRepo,
      reviewsRepo: ReviewsRepository(api),
      loyaltyRepo: LoyaltyRepository(api),
      membershipRepo: MembershipRepository(api),
      notificationsController: notificationsController,
      adminNotificationsController: adminNotificationsController,
    ),
  );
}

class BookinajaAdmin extends StatelessWidget {
  final AuthController authController;
  final BookingRepository bookingRepo;
  final BillingRepository billingRepo;
  final PosRepository posRepo;
  final CustomersRepository customersRepo;
  final PosFeedRepository posFeedRepo;
  final CatalogRepository catalogRepo;
  final SettingsRepository settingsRepo;
  final CashRepository cashRepo;
  final InventoryRepository inventoryRepo;
  final FnbRepository fnbRepo;
  final DineInRepository dineInRepo;
  final TablesAdminRepository tablesAdminRepo;
  final ReportsRepository reportsRepo;
  final ExpenseRepository expenseRepo;
  final ResourceAdminRepository resourceAdminRepo;
  final DiscoveryRepository discoveryRepo;
  final CustomerBookingRepository customerBookingRepo;
  final CustomerReservationRepository customerReservationRepo;
  final CustomerPaymentRepository customerPaymentRepo;
  final FavoritesRepository favoritesRepo;
  final NotificationsRepository notificationsRepo;
  final AdminNotificationsRepository adminNotificationsRepo;
  final ReviewsRepository reviewsRepo;
  final LoyaltyRepository loyaltyRepo;
  final MembershipRepository membershipRepo;
  final NotificationsController notificationsController;
  final AdminNotificationsController adminNotificationsController;
  const BookinajaAdmin({
    super.key,
    required this.authController,
    required this.bookingRepo,
    required this.billingRepo,
    required this.posRepo,
    required this.customersRepo,
    required this.posFeedRepo,
    required this.catalogRepo,
    required this.settingsRepo,
    required this.cashRepo,
    required this.inventoryRepo,
    required this.fnbRepo,
    required this.dineInRepo,
    required this.tablesAdminRepo,
    required this.reportsRepo,
    required this.expenseRepo,
    required this.resourceAdminRepo,
    required this.discoveryRepo,
    required this.customerBookingRepo,
    required this.customerReservationRepo,
    required this.customerPaymentRepo,
    required this.favoritesRepo,
    required this.notificationsRepo,
    required this.adminNotificationsRepo,
    required this.reviewsRepo,
    required this.loyaltyRepo,
    required this.membershipRepo,
    required this.notificationsController,
    required this.adminNotificationsController,
  });

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<BookingRepository>.value(value: bookingRepo),
        Provider<BillingRepository>.value(value: billingRepo),
        Provider<CatalogRepository>.value(value: catalogRepo),
        Provider<PosRepository>.value(value: posRepo),
        Provider<CustomersRepository>.value(value: customersRepo),
        Provider<SettingsRepository>.value(value: settingsRepo),
        Provider<CashRepository>.value(value: cashRepo),
        Provider<InventoryRepository>.value(value: inventoryRepo),
        Provider<FnbRepository>.value(value: fnbRepo),
        Provider<DineInRepository>.value(value: dineInRepo),
        Provider<TablesAdminRepository>.value(value: tablesAdminRepo),
        Provider<ReportsRepository>.value(value: reportsRepo),
        Provider<ExpenseRepository>.value(value: expenseRepo),
        Provider<ResourceAdminRepository>.value(value: resourceAdminRepo),
        Provider<DiscoveryRepository>.value(value: discoveryRepo),
        Provider<CustomerBookingRepository>.value(value: customerBookingRepo),
        Provider<CustomerReservationRepository>.value(
          value: customerReservationRepo,
        ),
        Provider<CustomerPaymentRepository>.value(value: customerPaymentRepo),
        Provider<FavoritesRepository>.value(value: favoritesRepo),
        Provider<NotificationsRepository>.value(value: notificationsRepo),
        Provider<AdminNotificationsRepository>.value(
          value: adminNotificationsRepo,
        ),
        Provider<ReviewsRepository>.value(value: reviewsRepo),
        Provider<LoyaltyRepository>.value(value: loyaltyRepo),
        Provider<MembershipRepository>.value(value: membershipRepo),
        ChangeNotifierProvider.value(value: notificationsController),
        ChangeNotifierProvider.value(value: adminNotificationsController),
        ChangeNotifierProvider.value(value: authController),
        ChangeNotifierProvider(
          create: (_) => DiscoveryController(discoveryRepo),
        ),
        ChangeNotifierProvider(
          create: (_) => MyBookingsController(customerBookingRepo),
        ),
        ChangeNotifierProvider(create: (_) => BookingsController(bookingRepo)),
        ChangeNotifierProvider(
          create: (_) => DashboardController(
            bookingRepo,
            posRepo: posRepo,
            reportsRepo: reportsRepo,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => PosController(
            posRepo,
            pricingFeatureEnabled: () =>
                authController.hasFeature('pricing_rules_flexible'),
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => CustomersController(customersRepo),
        ),
        ChangeNotifierProvider(create: (_) => PosFeedController(posFeedRepo)),
        ChangeNotifierProvider(create: (_) => CashController(cashRepo)),
        ChangeNotifierProvider(
          create: (_) => InventoryController(inventoryRepo),
        ),
      ],
      child: MaterialApp(
        title: 'Bookinaja',
        debugShowCheckedModeBanner: false,
        navigatorKey: PushService.instance.navigatorKey,
        navigatorObservers: [
          if (AnalyticsService.instance.observer != null)
            AnalyticsService.instance.observer!,
        ],
        theme: BK.theme(),
        // Tutup keyboard saat tap di area kosong (penting di iOS yang tak
        // menyediakan tombol "done" bawaan pada keyboard).
        builder: (context, child) => Listener(
          // Sentuhan apa pun menghentikan dering pesanan masuk (musik lanjut).
          behavior: HitTestBehavior.translucent,
          onPointerDown: (_) {
            if (BkSound.isAlerting) BkSound.stopAlert();
          },
          child: GestureDetector(
          behavior: HitTestBehavior.translucent,
          onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
          // Inset bawah global: edge-to-edge (Android 15) menaruh konten di
          // belakang nav bar. SafeArea bawah di sini melindungi SEMUA layar
          // sekali jalan - tanpa menyentuh status bar/kamera cutout (top/kiri/
          // kanan dibiarkan agar AppBar & layar full-bleed atas tetap normal).
          // SafeArea bersarang di dalam layar (mis. pill nav, pay bar) tidak
          // dobel karena inset sudah dikonsumsi di sini.
          child: ColoredBox(
            color: BK.bg,
            child: SafeArea(
              top: false,
              left: false,
              right: false,
              child: child ?? const SizedBox.shrink(),
            ),
          ),
        ),
        ),
        home: const _AuthGate(),
      ),
    );
  }
}

/// Menentukan layar awal: booting → splash, install pertama → onboarding,
/// belum login → Landing, sudah → HomeShell.
class _AuthGate extends StatefulWidget {
  const _AuthGate();
  @override
  State<_AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<_AuthGate> {
  // Durasi minimum splash branded ditampilkan, supaya tidak sekadar berkedip
  // saat boot cepat (sesi ter-restore instan). Native splash OS (Android 12+
  // cuma ikon) dilepas setelah frame pertama → splash Flutter branded muncul
  // & bertahan minimal ini sebelum transisi ke tujuan.
  static const _minSplash = Duration(milliseconds: 1600);
  bool _minSplashDone = false;

  @override
  void initState() {
    super.initState();
    // Frame pertama _AuthGate = SplashScreen (booting=true) yang identik native.
    // Lepas native splash begitu tergambar → handoff mulus, splash app terlihat.
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => FlutterNativeSplash.remove(),
    );
    Future<void>.delayed(_minSplash, () {
      if (mounted) setState(() => _minSplashDone = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    // Pasang hook resolve-per-tenant sekali: saat workspace aktif (login/boot),
    // AuthController memuat setelan kas SEBELUM transisi → HomeShell mendarat
    // tanpa gate splash (selaras dgn ganti-workspace). Idempoten.
    auth.onWorkspaceReady ??= (slug) async {
      final cash = context.read<CashController>();
      // Setelan inventory (opt-in) - best-effort, tak menggate splash. Dibaca
      // sebelum await agar tak menyentuh context lintas async gap.
      final inv = context.read<InventoryController>();
      cash.bindTenant(slug);
      inv.bindTenant(slug);
      unawaited(inv.ensureLoaded(force: true));
      await cash.ensureLoaded(force: true);
    };
    // Tahan splash sampai boot selesai DAN durasi minimum terlewati.
    if (auth.booting || !_minSplashDone) return const SplashScreen();
    // Pemasangan pertama (belum pernah lihat intro & belum login) → onboarding.
    // App khusus bisnis: tanpa onboarding & jelajah customer → landing bisnis.
    if (!AppPolicy.customerApp && !auth.isLoggedIn) {
      if (!auth.introSeen) {
        return BusinessOnboardingScreen(onDone: auth.markIntroSeen);
      }
      return const BusinessEntryScreen();
    }
    if (!auth.isLoggedIn && !auth.introSeen) {
      return OnboardingScreen(onDone: auth.markIntroSeen);
    }
    // Cold-open langsung ke browse (shell customer mode guest) - tanpa tembok
    // Landing. Login customer via tab Profil/aksi; login tenant/staff juga di
    // tab Profil ("Punya bisnis?"). Onboarding tetap tampil sekali di atas.
    if (!auth.isLoggedIn) return const CustomerHomeShell(guest: true);
    if (auth.isCustomer) return const CustomerHomeShell();
    // Staff tenant (account-first): pilih workspace dulu, lalu operasional.
    if (!auth.hasWorkspace) return const WorkspacePickerScreen();
    // Resolve setelan kas SEBELUM HomeShell tampil - supaya gating menu Kas &
    // tombol kasir sudah benar di frame pertama (tak "berkedip" muncul/hilang).
    // Splash Flutter identik native, jadi handoff tetap mulus. ensureLoaded aman
    // dari gagal/menggantung (menandai termuat walau error → pakai default).
    final cash = context.watch<CashController>();
    final slug = auth.workspace?.slug ?? '';
    if (slug.isNotEmpty && !cash.settingsLoaded) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        cash
          ..bindTenant(slug)
          ..ensureLoaded();
      });
      return const SplashScreen();
    }
    return const HomeShell();
  }
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  @override
  void initState() {
    super.initState();
    // Muat data awal setelah frame pertama. Booking di-skip saat mode pos_only.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthController>();
      // HomeShell dibuat ulang tiap masuk workspace → buang cache kasir tenant lama.
      context.read<PosController>().resetForWorkspace();
      final bookingEnabled = auth.bookingEnabled;
      // Selaraskan mode dulu supaya load() dashboard tak memanggil endpoint
      // booking di tenant pos_only (setBookingMode(true) tak memicu reload).
      final dash = context.read<DashboardController>();
      // Sadar-izin: staff dengan peran terbatas tetap dapat Home yang degrade
      // (bukan "Gagal memuat") - fetch yang tak berizin dilewati.
      dash.setPermissions(
        bookings: auth.can(Perm.bookingsRead),
        // Ringkasan booking beranda (paritas backend RequireBookingInsight):
        // analitik, atau beranda selama tak terkunci ke laporan kasir saja.
        analytics: auth.can(Perm.analyticsRead) ||
            (auth.can(Perm.dashboardRead) &&
                !(auth.can(Perm.reportsCashier) && !auth.can(Perm.reportsBooking))),
        // Data /reports/* = izin laporan penjualan kanal mana pun (backend kunci kanal).
        reports: auth.canAny(const [Perm.reportsBooking, Perm.reportsCashier]),
        pos: auth.can(Perm.posRead),
      );
      dash.setKasirActive(auth.kasirEnabled); // POS-aware sebelum load pertama
      dash.setBookingMode(bookingEnabled);
      if (bookingEnabled && auth.can(Perm.bookingsRead)) {
        context.read<BookingsController>().load();
      }
      context.read<DashboardController>().load();
      context
          .read<AdminNotificationsController>()
          .refresh(); // badge lonceng staff
      PushService.instance.syncToken(); // daftarkan token FCM staff
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    // Selaraskan mode dashboard saat owner mengubah Mode Aplikasi (tanpa mutasi
    // provider di tengah build). setBookingMode no-op bila mode tak berubah.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final dash = context.read<DashboardController>();
      dash.setPermissions(
        bookings: auth.can(Perm.bookingsRead),
        // Ringkasan booking beranda (paritas backend RequireBookingInsight):
        // analitik, atau beranda selama tak terkunci ke laporan kasir saja.
        analytics: auth.can(Perm.analyticsRead) ||
            (auth.can(Perm.dashboardRead) &&
                !(auth.can(Perm.reportsCashier) && !auth.can(Perm.reportsBooking))),
        // Data /reports/* = izin laporan penjualan kanal mana pun (backend kunci kanal).
        reports: auth.canAny(const [Perm.reportsBooking, Perm.reportsCashier]),
        pos: auth.can(Perm.posRead),
      );
      dash.setKasirActive(auth.kasirEnabled);
      dash.setBookingMode(auth.bookingEnabled);
    });
    final workspaceSlug = auth.workspace?.slug ?? '';
    if (workspaceSlug.isNotEmpty) {
      RealtimeClient.instance.setChannels([
        // Channel booking hanya relevan saat booking aktif.
        if (auth.bookingEnabled) tenantBookingsChannel(workspaceSlug),
        // Event order kasir dibutuhkan lintas-screen: dashboard pos_only,
        // daftar bon terbuka, dan detail order tidak boleh bergantung pada
        // layar Operations untuk menyalakan subscription ini.
        tenantOrdersChannel(workspaceSlug),
        tenantDashboardChannel(workspaceSlug),
        tenantFinanceChannel(workspaceSlug),
        tenantDevicesChannel(workspaceSlug),
      ], source: 'shell');
    }
    // Chrome navigasi (floating pill di HP / rail + master-detail di tablet)
    // ditangani AdminShell - sumber tunggal destinasi & aksi utama per mode.
    return const AdminShell();
  }
}
