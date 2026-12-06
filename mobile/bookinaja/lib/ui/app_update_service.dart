import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../theme.dart';
import 'nav_key.dart';

/// Kontrol update aplikasi (soft / force). Saat launch, app membandingkan
/// build number-nya dengan registry di backend (diatur platform admin):
///   - build < min_build      → UPDATE WAJIB (dialog blokir, tak bisa ditutup)
///   - build < latest_build   → UPDATE TERSEDIA (dialog bisa ditutup, 1x per build)
///   - selain itu             → tidak ada dialog
class AppUpdateService {
  AppUpdateService._();
  static final AppUpdateService instance = AppUpdateService._();

  bool _checked = false;

  Future<void> check() async {
    if (_checked) return;
    _checked = true;
    try {
      final info = await PackageInfo.fromPlatform();
      final curVersion = info.version.trim(); // mis. "1.0.1"
      final curBuild = int.tryParse(info.buildNumber.trim()) ?? 0;
      if (curVersion.isEmpty && curBuild <= 0) return;

      final platform = Platform.isIOS ? 'ios' : 'android';
      final uri = Uri.parse('${AppConfig.apiBaseUrl}/public/app-version?platform=$platform');
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return;

      final j = jsonDecode(res.body) as Map<String, dynamic>;
      final latestV = '${j['latest_version'] ?? ''}'.trim();
      final minV = '${j['min_version'] ?? ''}'.trim();
      final latestB = (j['latest_build'] as num?)?.toInt() ?? 0;
      final minB = (j['min_build'] as num?)?.toInt() ?? 0;
      final storeUrl = '${j['store_url'] ?? ''}'.trim();
      final message = '${j['message'] ?? ''}'.trim();

      // Older = version lebih rendah; bila version sama (atau version tak
      // dikonfigurasi), build lebih rendah. Field kosong/0 = diabaikan.
      bool older(String cfgV, int cfgB) {
        if (cfgV.isNotEmpty && curVersion.isNotEmpty) {
          final vc = _cmp(curVersion, cfgV);
          if (vc != 0) return vc < 0;
        }
        if (cfgB > 0) return curBuild < cfgB;
        return false;
      }

      if ((minV.isNotEmpty || minB > 0) && older(minV, minB)) {
        _showDialog(forced: true, storeUrl: storeUrl, message: message);
        return;
      }
      if ((latestV.isNotEmpty || latestB > 0) && older(latestV, latestB)) {
        final key = '$latestV/$latestB';
        final prefs = await SharedPreferences.getInstance();
        if (prefs.getString('update_soft_dismissed') == key) return;
        _showDialog(
          forced: false,
          storeUrl: storeUrl,
          message: message,
          softKey: key,
        );
      }
    } catch (_) {
      // best-effort: jangan ganggu boot bila cek gagal
    }
  }

  /// Bandingkan versi "1.0.2" vs "1.0.10" numerik per segmen. -1/0/1.
  int _cmp(String a, String b) {
    final pa = a.split('.').map((s) => int.tryParse(s.trim()) ?? 0).toList();
    final pb = b.split('.').map((s) => int.tryParse(s.trim()) ?? 0).toList();
    final n = pa.length > pb.length ? pa.length : pb.length;
    for (var i = 0; i < n; i++) {
      final d = (i < pa.length ? pa[i] : 0) - (i < pb.length ? pb[i] : 0);
      if (d != 0) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  Future<void> _openStore(String storeUrl) async {
    final u = Uri.tryParse(storeUrl);
    if (u == null) return;
    try {
      await launchUrl(u, mode: LaunchMode.externalApplication);
    } catch (_) {}
  }

  void _showDialog({
    required bool forced,
    required String storeUrl,
    required String message,
    String? softKey,
  }) {
    final nav = appNavigatorKey.currentState;
    final ctx = nav?.overlay?.context;
    if (ctx == null) return;

    final body = message.isNotEmpty
        ? message
        : (forced
            ? 'Versi Anda sudah tidak didukung. Perbarui untuk melanjutkan.'
            : 'Versi baru Bookinaja tersedia.');

    final mascot = forced
        ? 'assets/mascot/force_update.webp'
        : 'assets/mascot/soft_update.webp';

    showDialog(
      context: ctx,
      barrierDismissible: !forced,
      builder: (dctx) => PopScope(
        canPop: !forced,
        child: Dialog(
          backgroundColor: BK.card,
          insetPadding: const EdgeInsets.all(28),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r20)),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(22, 22, 22, 18),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Maskot - soft (ceria) / force (tegas). Fallback ikon bila aset hilang.
                  Image.asset(
                    mascot,
                    height: 132,
                    fit: BoxFit.contain,
                    errorBuilder: (_, _, _) => Icon(
                      forced ? Icons.system_update : Icons.rocket_launch_outlined,
                      size: 84,
                      color: BK.accent,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    forced ? 'Update Diperlukan' : 'Update Tersedia',
                    style: BKText.h2,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 8),
                  Text(body, style: BKText.body, textAlign: TextAlign.center),
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      if (!forced) ...[
                        // "Nanti" lebar-natural (bukan Expanded) → beri ruang lebih
                        // ke tombol utama "Update Sekarang" yang labelnya panjang.
                        TextButton(
                            style: TextButton.styleFrom(
                              foregroundColor: BK.ink2,
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                            ),
                            onPressed: () async {
                              final navigator = Navigator.of(dctx);
                              if (softKey != null) {
                                final prefs = await SharedPreferences.getInstance();
                                await prefs.setString('update_soft_dismissed', softKey);
                              }
                              navigator.pop();
                            },
                            child: const Text('Nanti', style: TextStyle(fontWeight: FontWeight.w700)),
                          ),
                        const SizedBox(width: 10),
                      ],
                      Expanded(
                        child: FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: BK.accent,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                          ),
                          onPressed: () {
                            if (storeUrl.isNotEmpty) _openStore(storeUrl);
                            if (!forced) Navigator.of(dctx).pop();
                          },
                          child: const FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text('Update Sekarang', maxLines: 1, softWrap: false, style: TextStyle(fontWeight: FontWeight.w700)),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
