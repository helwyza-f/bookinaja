import '../api/api_client.dart';
import '../realtime/realtime_client.dart';
import 'token_store.dart';

/// Menukar refresh token tersimpan → access token baru saat request kena 401.
/// Dipasang ke [ApiClient.tokenRefresher]. Berhasil → access token baru (client
/// sudah di-setToken & sesi disimpan). Gagal → null (ApiClient lalu memicu
/// force-logout). Bekerja untuk kedua peran: rotasi ditentukan server dari
/// subjek refresh token, bukan dari sisi klien.
class SessionRefresher {
  SessionRefresher(this._api, this._store);
  final ApiClient _api;
  final TokenStore _store;

  Future<String?> refresh() async {
    final rt = await _store.refreshToken();
    if (rt == null || rt.isEmpty) return null; // tak ada refresh token → menyerah
    try {
      final res = await _api.refreshTokens(rt);
      final access = '${res['token'] ?? ''}';
      final newRefresh = '${res['refresh_token'] ?? ''}';
      if (access.isEmpty) return null;
      _api.setToken(access);
      await _store.updateSessionTokens(
        accessToken: access,
        refreshToken: newRefresh.isEmpty ? null : newRefresh,
      );
      RealtimeClient.instance.updateContext(token: _api.token, tenantSlug: _api.tenantSlug);
      return access;
    } catch (_) {
      // 401 (refresh invalid/expired/reused) atau jaringan → gagal, force-logout.
      return null;
    }
  }
}
