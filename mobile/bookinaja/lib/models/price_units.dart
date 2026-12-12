// Satuan harga paket (resource_items.price_unit) - satu sumber untuk mobile.
// Paritas dengan web: frontend/src/lib/price-units.ts. Ubah keduanya bersamaan.

/// Satuan inter-hari: booking melintasi hari, mulai di jam buka tenant.
const kInterdayUnits = ['day', 'week', 'month', 'year'];

bool isInterdayUnit(String unit) =>
    kInterdayUnits.contains(unit.trim().toLowerCase());

/// Batas jumlah unit sekali booking untuk satuan inter-hari.
int maxInterdayUnits(String unit) {
  switch (unit.trim().toLowerCase()) {
    case 'day':
      return 30;
    case 'week':
      return 12;
    case 'month':
      return 12;
    case 'year':
      return 5;
    default:
      return 12;
  }
}

// Teks jadwal inter-hari - sama persis dengan web (lib/price-units.ts):
// customer_booking_flow + create_booking. Ubah bersamaan.
String interdayStartCopy(String unitLabel, String openTime) =>
    'Sewa per $unitLabel mulai jam $openTime di tanggal terpilih. Tidak perlu pilih jam.';
const kInterdayPastCopy = 'Jam mulai hari ini sudah lewat. Pilih tanggal lain.';
const kRangeConflictCopy =
    'Jadwal ini bentrok dengan booking lain. Ganti tanggal atau kurangi durasi.';
