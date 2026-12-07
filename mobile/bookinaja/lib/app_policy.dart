/// Kebijakan toko aplikasi - SAMA untuk Android & iOS (konsistensi).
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

  /// Boleh daftar akun bisnis / buat workspace baru di dalam app.
  static const bool inAppBusinessSignup = false;

  /// Boleh menampilkan harga paket & checkout langganan di dalam app.
  static const bool inAppSubscriptionPurchase = false;

  /// Teks netral (tanpa link) untuk calon owner.
  static const String businessSignupHint =
      'Pendaftaran bisnis baru dilakukan lewat website Bookinaja. Setelah terdaftar, masuk di sini untuk mengelola operasional.';

  /// Teks netral (tanpa link, tanpa harga) soal langganan.
  static const String subscriptionManagedHint =
      'Langganan dikelola lewat akun Bookinaja di website. Status di app diperbarui otomatis.';
}
