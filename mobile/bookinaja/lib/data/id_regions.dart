import 'dart:convert';
import 'package:flutter/services.dart' show rootBundle;

/// Dataset Provinsi + Kota/Kabupaten Indonesia (BPS via emsifa), dibundel sbg
/// aset lokal `assets/data/id_regions.json`. Dimuat sekali & di-cache.
/// Kecamatan menyusul (keputusan: Provinsi + Kota dulu).
class IdRegions {
  IdRegions._();

  static List<String> _provinces = const [];
  static Map<String, List<String>> _cities = const {};
  static bool _loaded = false;

  /// Muat dari aset (idempotent). Best-effort — gagal → daftar kosong.
  static Future<void> ensureLoaded() async {
    if (_loaded) return;
    try {
      final raw = await rootBundle.loadString('assets/data/id_regions.json');
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final provs = (j['provinces'] as List).cast<dynamic>();
      _provinces = provs.map((p) => '${(p as Map)['name']}').toList();
      _cities = {
        for (final p in provs)
          '${(p as Map)['name']}': (p['cities'] as List).map((c) => '$c').toList(),
      };
    } catch (_) {
      // biarkan kosong; pemanggil menyediakan fallback (mis. input teks).
    }
    _loaded = true;
  }

  static List<String> get provinces => _provinces;

  /// Daftar kota/kabupaten untuk sebuah provinsi (kosong bila tak dikenal).
  static List<String> citiesOf(String province) => _cities[province] ?? const [];

  /// Apakah [province] ada di dataset (untuk validasi ringan).
  static bool hasProvince(String province) => _cities.containsKey(province);
}
