import 'package:flutter/foundation.dart';

/// Notifier ringan untuk memindah tab [CustomerHomeShell] dari luar tanpa
/// menyimpan referensi state - mis. setelah pembayaran sukses, lompat ke
/// "Booking Saya" agar customer langsung melihat booking yang baru dibuat.
class CustomerShellTab {
  CustomerShellTab._();

  static final ValueNotifier<int> index = ValueNotifier<int>(discover);

  // Feed Jelajah kini gabungan (booking + makan) → tab Makan dihapus.
  // Scan (self-order QR) BUKAN tab (tak punya halaman di IndexedStack) - ia aksi
  // FAB tengah di nav yang membuka TableScanScreen, jadi tak diberi index di sini.
  static const int discover = 0; // Jelajah (booking + makan)
  static const int bookings = 1; // Aktivitas (booking & pesanan saya)
  static const int favorites = 2; // Tempat (Langganan · Favorit · Jelajahi)
  /// Sub-tab aktif di tab Tempat: 0 Langganan, 1 Favorit, 2 Jelajahi.
  static final ValueNotifier<int> placesTab = ValueNotifier<int>(0);
  static const int profile = 3;

  static void go(int i) => index.value = i;
}
