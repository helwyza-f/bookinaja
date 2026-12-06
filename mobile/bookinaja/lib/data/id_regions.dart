import 'dart:convert';
import 'package:flutter/services.dart' show rootBundle;

/// Dataset Provinsi + Kota/Kabupaten + Kecamatan Indonesia (BPS via
/// edwardsamuel/Wilayah-Administratif-Indonesia), dibundel sbg aset lokal
/// `assets/data/id_regions.json`. Nama dinormalisasi Title Case. Dimuat sekali
/// & di-cache. Struktur: provinces[] → cities[{name, districts[]}].
class IdRegions {
  IdRegions._();

  static List<String> _provinces = const [];
  static Map<String, List<String>> _cities = const {};
  // Kecamatan per "Provinsi|Kota".
  static Map<String, List<String>> _districts = const {};
  static bool _loaded = false;

  static String _dk(String province, String city) => '$province|$city';

  /// Muat dari aset (idempotent). Best-effort - gagal → daftar kosong.
  static Future<void> ensureLoaded() async {
    if (_loaded) return;
    try {
      final raw = await rootBundle.loadString('assets/data/id_regions.json');
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final provs = (j['provinces'] as List).cast<dynamic>();
      _provinces = provs.map((p) => '${(p as Map)['name']}').toList();
      final cities = <String, List<String>>{};
      final districts = <String, List<String>>{};
      for (final p in provs) {
        final pName = '${(p as Map)['name']}';
        final cs = (p['cities'] as List?) ?? const [];
        cities[pName] = cs.map((c) => '${(c as Map)['name']}').toList();
        for (final c in cs) {
          final cName = '${(c as Map)['name']}';
          districts[_dk(pName, cName)] =
              ((c['districts'] as List?) ?? const []).map((d) => '$d').toList();
        }
      }
      _cities = cities;
      _districts = districts;
    } catch (_) {
      // biarkan kosong; pemanggil menyediakan fallback (mis. input teks).
    }
    _loaded = true;
  }

  static List<String> get provinces => _provinces;

  /// Daftar kota/kabupaten untuk sebuah provinsi (kosong bila tak dikenal).
  static List<String> citiesOf(String province) => _cities[province] ?? const [];

  /// Daftar kecamatan untuk sebuah provinsi+kota (kosong bila tak dikenal).
  static List<String> districtsOf(String province, String city) =>
      _districts[_dk(province, city)] ?? const [];

  /// Apakah [province] ada di dataset (untuk validasi ringan).
  static bool hasProvince(String province) => _cities.containsKey(province);
}
