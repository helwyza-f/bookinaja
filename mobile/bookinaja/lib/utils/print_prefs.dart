import 'package:shared_preferences/shared_preferences.dart';

/// Preferensi cetak LOKAL per-perangkat (bukan server). Printing bersifat
/// device-bound (printer mana yang tersambung berbeda tiap perangkat), jadi
/// toggle seperti auto-cetak Z-Report juga disimpan lokal. Di-key per workspace
/// agar satu perangkat yang melayani beberapa tenant tak saling menimpa.
class PrintPrefs {
  static String _zKey(String workspaceId) =>
      'autoprint_zreport_${workspaceId.isEmpty ? 'default' : workspaceId}';

  /// Auto-cetak Z-Report saat tutup shift. Default true (perilaku lama agar
  /// perangkat yang sudah terbiasa tak berubah diam-diam).
  static Future<bool> zReportAutoPrint(String workspaceId) async {
    try {
      final p = await SharedPreferences.getInstance();
      return p.getBool(_zKey(workspaceId)) ?? true;
    } catch (_) {
      return true;
    }
  }

  static Future<void> setZReportAutoPrint(String workspaceId, bool value) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setBool(_zKey(workspaceId), value);
    } catch (_) {}
  }
}
