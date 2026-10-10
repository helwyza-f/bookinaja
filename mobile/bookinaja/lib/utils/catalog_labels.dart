/// Istilah modul katalog yang adaptif ke jenis bisnis — mirror web
/// `lib/category-taxonomy.ts` (catalogLabels). F&B → "Menu" + kategori
/// Makanan/Minuman/Snack; selain itu → "Produk/Katalog" dengan kategori bebas.
///
/// Kategori bisnis kosong / tak dikenal dianggap F&B supaya tenant lama
/// (mayoritas F&B) tak berubah tak terduga.
library;

// Kategori bisnis F&B kanonik (mirror MAKAN di category-taxonomy.ts /
// _catIsMakan discover_screen.dart).
const _makan = {
  'cafe',
  'restaurant',
  'rumah_makan',
  'fast_food',
  'bakery',
  'kedai_minuman',
  'catering',
  'warung_kopi',
  'food_truck',
};

/// True bila slug kategori memang F&B (keanggotaan murni; kosong = false).
/// Dipakai saat kategori sudah pasti terisi (mis. aksen feed Jelajah).
bool isMakanCategory(String? category) {
  return _makan.contains((category ?? '').trim().toLowerCase());
}

/// True bila kategori bisnis termasuk F&B — atau KOSONG (tenant belum/transient;
/// default F&B agar istilah katalog cafe-friendly). Beda dari [isMakanCategory]
/// pada perlakuan kosong.
bool isFnbCategory(String? businessCategory) {
  final v = (businessCategory ?? '').trim().toLowerCase();
  return v.isEmpty || isMakanCategory(v);
}

// Kategori booking yang punya "tempat duduk" (customer berada di suatu titik:
// station/studio/lapangan/ruang) → relevan untuk self-order mandiri, walau
// bukan F&B. Mirror SEATING_BOOKING web (category-taxonomy.ts).
const _seatingBooking = {
  'gaming_hub',
  'creative_space',
  'sport_center',
  'social_space',
};

/// Bisnis ini masuk akal menawarkan self-order (Pesan di Meja / Mandiri)?
/// F&B (ada meja) ATAU kategori booking ber-tempat-duduk. Kategori tanpa tempat
/// duduk (cuci motor, bengkel, retail, bebas/tak dikenal) → false (disembunyikan).
bool offersSelfOrder(String? businessCategory) {
  final v = (businessCategory ?? '').trim().toLowerCase();
  return isFnbCategory(v) || _seatingBooking.contains(v);
}

/// Nama fitur self-order sesuai jenis bisnis: F&B "Pesan di Meja" (makan di
/// tempat); non-F&B ber-tempat-duduk "Pesan Mandiri" (netral).
String selfOrderBoardLabel(String? businessCategory) =>
    isFnbCategory(businessCategory) ? 'Pesan di Meja' : 'Pesan Mandiri';

/// Kata unit titik self-order: F&B "meja", non-F&B ber-tempat-duduk "titik"
/// (station/studio/lapangan). Huruf kecil; pakai [selfOrderSpotCap] utk kapital.
String selfOrderSpot(String? businessCategory) =>
    isFnbCategory(businessCategory) ? 'meja' : 'titik';

/// Versi kapital dari [selfOrderSpot] ("Meja" / "Titik").
String selfOrderSpotCap(String? businessCategory) {
  final s = selfOrderSpot(businessCategory);
  return '${s[0].toUpperCase()}${s.substring(1)}';
}

/// Nama channel/feed "di tempat": F&B "Makan di tempat"; non-F&B "Di tempat".
String dineInChannelLabel(String? businessCategory) =>
    isFnbCategory(businessCategory) ? 'Makan di tempat' : 'Di tempat';

/// Istilah katalog untuk sebuah kategori bisnis.
class CatalogLabels {
  final bool isFnb;

  /// Kata benda huruf kecil: "menu" | "produk".
  final String noun;

  /// Kata benda kapital: "Menu" | "Produk".
  final String nounCap;

  /// Judul halaman katalog: "Menu" | "Katalog".
  final String title;

  /// Badge/sumber di kasir: "buku Menu" | "Katalog".
  final String book;

  /// Placeholder pencarian: "Cari menu…" | "Cari produk…".
  final String searchHint;

  /// Judul empty-state: "Belum ada menu" | "Belum ada produk".
  final String emptyTitle;

  /// Teks tombol tambah: "Tambah menu" | "Tambah produk".
  final String addLabel;

  const CatalogLabels({
    required this.isFnb,
    required this.noun,
    required this.nounCap,
    required this.title,
    required this.book,
    required this.searchHint,
    required this.emptyTitle,
    required this.addLabel,
  });

  static const _fnb = CatalogLabels(
    isFnb: true,
    noun: 'menu',
    nounCap: 'Menu',
    title: 'Menu',
    book: 'buku Menu',
    searchHint: 'Cari menu…',
    emptyTitle: 'Belum ada menu',
    addLabel: 'Tambah menu',
  );

  static const _produk = CatalogLabels(
    isFnb: false,
    noun: 'produk',
    nounCap: 'Produk',
    title: 'Katalog',
    book: 'Katalog',
    searchHint: 'Cari produk…',
    emptyTitle: 'Belum ada produk',
    addLabel: 'Tambah produk',
  );
}

/// Pilih istilah katalog sesuai kategori bisnis tenant.
CatalogLabels catalogLabels(String? businessCategory) =>
    isFnbCategory(businessCategory) ? CatalogLabels._fnb : CatalogLabels._produk;
