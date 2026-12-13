import 'dart:io' show Platform;

import 'package:url_launcher/url_launcher.dart';

import 'config.dart';

/// Kebijakan toko aplikasi PER PLATFORM (keputusan 2026-12-07):
/// - Android: daftar bisnis & bayar langganan (QRIS Xendit) di dalam app.
/// - iOS: tanpa daftar bisnis & tanpa pembelian (Apple 3.1.1/3.1.3(f)) -
///   daftar lewat link web, perpanjang lewat email pengingat.
/// Data & status langganan tetap satu sistem di semua platform.
///
/// Pola "web untuk akuisisi & uang, app untuk operasional":
/// - Daftar bisnis / buat bisnis baru hanya lewat website.
/// - Beli / perpanjang langganan hanya lewat website (Xendit/Midtrans ~0,7%,
///   bukan In-App Purchase 15-30%). App hanya menampilkan STATUS langganan.
/// - Tidak ada link/tombol yang mengarahkan ke pembayaran di luar app
///   (aturan anti-steering Apple 3.1.1 & Google Play Payments).
/// Customer app (booking jasa nyata) tidak terpengaruh.
class AppPolicy {
  AppPolicy._();

  /// App khusus bisnis (2026-12-13): sisi customer (jelajah, booking, akun
  /// pelanggan) dimatikan; pelanggan memesan lewat website tenant. Kode customer
  /// tetap ada - nyalakan lagi dgn --dart-define=CUSTOMER_APP=true.
  static const bool customerApp = bool.fromEnvironment('CUSTOMER_APP', defaultValue: false);

  /// Boleh daftar akun bisnis / buat workspace baru di dalam app. Daftar akun
  /// (gratis, tanpa pembelian) diizinkan Apple, jadi aktif di semua platform.
  static bool get inAppBusinessSignup => true;

  /// Sign in with Apple: wajib di iOS bila ada login Google (Apple 4.8).
  /// Butuh capability "Sign in with Apple" di akun Apple Developer.
  static bool get appleSignIn => Platform.isIOS;

  /// Boleh menampilkan harga paket & checkout langganan di dalam app.
  static bool get inAppSubscriptionPurchase => Platform.isAndroid;

  /// Tampilkan link "Daftar di website" (buka browser ke halaman daftar web).
  /// Link ke pendaftaran akun - BUKAN ke harga/pembayaran.
  static const bool webSignupLink = true;

  /// URL halaman daftar bisnis di web (ikut LINK_HOST → staging/prod).
  static Uri get webSignupUri => Uri.parse('https://${AppConfig.linkHost}/signup?src=app');

  /// Buka halaman daftar di browser luar.
  static Future<void> openWebSignup() =>
      launchUrl(webSignupUri, mode: LaunchMode.externalApplication);

  /// Teks netral (tanpa link) untuk calon owner.
  static const String businessSignupHint =
      'Pendaftaran bisnis baru dilakukan lewat website Bookinaja. Setelah terdaftar, masuk di sini untuk mengelola operasional.';

  /// Teks netral (tanpa link, tanpa harga) soal langganan.
  static const String subscriptionManagedHint =
      'Langganan dikelola lewat akun Bookinaja di website. Status di app diperbarui otomatis.';
}
