/// Konfigurasi aplikasi.
class AppConfig {
  /// Base URL REST API Go (production).
  /// Override lewat: --dart-define=API_BASE_URL=http://IP:8080/api/v1
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://bookinaja.com/api/v1',
  );

  /// Data (booking, kasir, customer) kini memakai API asli by default.
  /// Set true untuk balik ke data demo: flutter run --dart-define=DEMO_DATA=true
  static const bool useDemoData = bool.fromEnvironment(
    'DEMO_DATA',
    defaultValue: false,
  );

  static const Duration requestTimeout = Duration(seconds: 20);

  /// Domain apex untuk App/Universal Links. QR meja memakai host apex
  /// (bukan subdomain per-tenant) karena auto-verify App Links hanya andal pada
  /// satu host terverifikasi; token me-resolve tenant di server. Override dev:
  /// --dart-define=LINK_HOST=bookinaja.local:3000
  static const String linkHost = String.fromEnvironment('LINK_HOST', defaultValue: 'bookinaja.com');

  /// URL QR "Pesan di Meja" (https universal link, apex). App terpasang → buka
  /// app; tak ada → web `/table/<token>` → redirect ke landing tenant + konteks
  /// meja. Token cukup - tenant di-resolve server-side.
  static String tableQrUrl(String token) => 'https://$linkHost/table/$token';

  /// Host CDN aset (Cloudflare custom domain di depan R2), mis. "cdn.bookinaja.com".
  /// Dipakai [cdnImage] untuk membatasi rewrite `/cdn-cgi/image/` hanya ke aset
  /// kita. Kosong → helper jatuh ke penanda path `/tenants/`.
  /// Default = custom domain R2 produksi (Cloudflare Transformations sudah
  /// aktif untuk zona bookinaja.com → *.bookinaja.com). Kosongkan untuk
  /// menonaktifkan transform: --dart-define=CDN_HOST=
  static const String cdnHost = String.fromEnvironment('CDN_HOST', defaultValue: 'cdn.bookinaja.com');

  /// Google Sign-In - Web client ID (dari Firebase/Google Cloud). Dipakai
  /// sebagai `serverClientId` agar idToken ber-audience yang divalidasi backend
  /// (GOOGLE_CLIENT_ID_WEB). Isi lewat:
  ///   --dart-define=GOOGLE_WEB_CLIENT_ID=xxxx.apps.googleusercontent.com
  static const String googleWebClientId = String.fromEnvironment(
    'GOOGLE_WEB_CLIENT_ID',
    // Web client ID (publik, bukan rahasia) - jadi default agar `flutter run`
    // biasa langsung mengaktifkan Google Sign-In tanpa --dart-define.
    // HARUS = Web client (client_type 3) di google-services.json & backend
    // GOOGLE_CLIENT_ID_WEB - audience idToken divalidasi ke sini.
    defaultValue:
        '39127355505-5jgdqha8s8tmp35gs7bns2kam5vt7ds9.apps.googleusercontent.com',
  );

  /// Google Sign-In - iOS client ID (dari GoogleService-Info.plist). Opsional;
  /// bila kosong, plugin membaca dari plist.
  ///   --dart-define=GOOGLE_IOS_CLIENT_ID=xxxx.apps.googleusercontent.com
  static const String googleIosClientId = String.fromEnvironment(
    'GOOGLE_IOS_CLIENT_ID',
    defaultValue: '',
  );

  /// True bila Google Sign-In dikonfigurasi (tombol Google ditampilkan).
  static bool get googleEnabled => googleWebClientId.isNotEmpty;

  /// Google Maps Platform API key - dipakai untuk panggilan HTTP Places
  /// Autocomplete (New) & Geocoding di [LocationPickerScreen]. Key SDK peta
  /// (render map) dipasang terpisah di native: AndroidManifest.xml
  /// (com.google.android.geo.API_KEY) & iOS AppDelegate (GMSServices).
  ///
  /// GANTI nilai di bawah dengan API key kamu (atau override lewat
  /// --dart-define=MAPS_API_KEY=...). Restrict key ini di Cloud Console
  /// (Android apps / iOS bundle) + batasi ke Places API (New) & Geocoding API.
  static const String mapsApiKey = String.fromEnvironment(
    'MAPS_API_KEY',
    defaultValue: 'AIzaSyDG4GOTnR5vrsSedYA865lB7zBpjdaOYNs',
  );

  static bool get mapsEnabled => mapsApiKey.isNotEmpty && mapsApiKey != 'PASTE_YOUR_GOOGLE_MAPS_API_KEY';

  // --- Kontak & tautan bantuan (Help & Support) --------------------------------

  /// Email support platform. Override: --dart-define=SUPPORT_EMAIL=...
  static const String supportEmail = String.fromEnvironment(
    'SUPPORT_EMAIL',
    defaultValue: 'support@bookinaja.com',
  );

  /// Nomor WhatsApp support (format internasional tanpa +, mis. 62812xxxx).
  /// Kosong = baris WhatsApp disembunyikan. Isi lewat:
  /// --dart-define=SUPPORT_WHATSAPP=62812xxxxxxx
  static const String supportWhatsapp = String.fromEnvironment(
    'SUPPORT_WHATSAPP',
    defaultValue: '6282164630383',
  );

  /// URL dokumentasi/panduan (marketing web).
  static const String docsUrl = String.fromEnvironment(
    'DOCS_URL',
    defaultValue: 'https://bookinaja.com/documentation',
  );
  static const String privacyUrl = String.fromEnvironment(
    'PRIVACY_URL',
    defaultValue: 'https://bookinaja.com/privacy',
  );
  static const String termsUrl = String.fromEnvironment(
    'TERMS_URL',
    defaultValue: 'https://bookinaja.com/terms',
  );

  /// Package id Android untuk deep-link Play Store (Rate app).
  static const String androidPackageId = String.fromEnvironment(
    'ANDROID_PACKAGE_ID',
    defaultValue: 'id.bookinaja.app',
  );

  /// App Store ID iOS (angka). Kosong = fallback ke openStoreListing plugin.
  static const String iosAppStoreId = String.fromEnvironment(
    'IOS_APP_STORE_ID',
    defaultValue: '',
  );

  static bool get supportWhatsappEnabled => supportWhatsapp.trim().isNotEmpty;
}
