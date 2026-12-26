import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../utils/biz_time.dart';

/// Integrasi Google Calendar - sinkron booking ke kalender "Bookinaja – nama bisnis"
/// di akun Google owner. Mirror web /admin/settings/google-calendar. Koneksi
/// dibuka di browser eksternal; saat kembali ke app status dimuat ulang.
class GoogleCalendarScreen extends StatefulWidget {
  const GoogleCalendarScreen({super.key});

  @override
  State<GoogleCalendarScreen> createState() => _GoogleCalendarScreenState();
}

class _GoogleCalendarScreenState extends State<GoogleCalendarScreen> with WidgetsBindingObserver {
  late final SettingsRepository _repo = context.read<SettingsRepository>();
  Map<String, dynamic>? _st;
  String? _busy;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  Future<void> _load() async {
    try {
      final res = await _repo.googleCalendarStatus();
      if (mounted) setState(() => _st = res);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memuat status', subtitle: '$e');
    }
  }

  Future<void> _connect() async {
    setState(() => _busy = 'connect');
    try {
      final url = await _repo.googleCalendarConnectUrl();
      if (url.isEmpty) throw Exception('URL koneksi kosong');
      // Android: Custom Tabs (pakai browser default + sesinya). iOS: Safari View
      // selalu pakai cookie Safari, bukan browser default - akun Google user
      // yg login di Chrome tak terbawa. Jadi iOS dibuka di browser default.
      // Kembali ke app via bookinaja://gcal (callback juga punya tombol cadangan).
      final isIOS = defaultTargetPlatform == TargetPlatform.iOS;
      await launchUrl(Uri.parse(url),
          mode: isIOS ? LaunchMode.externalApplication : LaunchMode.inAppBrowserView);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memulai koneksi', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _sync() async {
    setState(() => _busy = 'sync');
    try {
      final res = await _repo.googleCalendarSync();
      if (mounted) {
        setState(() => _st = res);
        BkToast.success(context, 'Sinkron selesai');
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Sinkron gagal', subtitle: '$e');
      await _load();
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _disconnect() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Putuskan Google Calendar?', style: BKText.title),
        content: Text('Booking baru tak lagi dikirim. Kalender & event yang sudah ada di Google tidak dihapus.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(d, false),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Batal')),
          TextButton(
              onPressed: () => Navigator.pop(d, true),
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              child: const Text('Putuskan')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    setState(() => _busy = 'disconnect');
    try {
      await _repo.googleCalendarDisconnect();
      await _load();
      if (mounted) BkToast.success(context, 'Google Calendar diputuskan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  String _fmt(dynamic v) {
    final d = DateTime.tryParse('${v ?? ''}');
    if (d == null) return 'belum pernah';
    final l = d.biz;
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(l.day)}/${two(l.month)}/${l.year} ${two(l.hour)}:${two(l.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final st = _st;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Google Calendar', style: BKText.title),
      ),
      body: st == null
          ? const BKSettingsSkeleton()
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                children: [_statusCard(st), const SizedBox(height: 18), _howCard()],
              ),
            ),
    );
  }

  Widget _statusCard(Map<String, dynamic> st) {
    final connected = st['connected'] == true;
    final available = st['available'] == true;
    final hasError = connected && st['status'] == 'error';
    final ok = connected && !hasError;
    final email = '${st['google_email'] ?? ''}';
    return BKCard(
      padding: const EdgeInsets.all(16),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: ok ? BK.liveSoft : BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
          child: Icon(connected ? Icons.event_available_rounded : Icons.event_busy_outlined,
              color: ok ? BK.live : BK.ink3, size: 24),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(connected ? 'Google Calendar terhubung' : 'Hubungkan Google Calendar', style: BKText.title),
            const SizedBox(height: 4),
            Text(
              connected
                  ? 'Booking disinkronkan otomatis ke kalender "Bookinaja" di akun Google di bawah. '
                      'Bagikan kalender itu ke staf dari Google Calendar supaya semua bisa melihat jadwal.'
                  : 'Setiap booking baru, jadwal ulang, atau batal langsung muncul di Google Calendar dalam '
                      'hitungan detik. Bookinaja membuat kalender khusus, kalender pribadimu tidak disentuh.',
              style: BKText.bodySmN.copyWith(height: 1.4),
            ),
            if (connected && email.isNotEmpty) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(BK.radius),
                  border: Border.all(color: BK.line),
                ),
                child: Row(children: [
                  CircleAvatar(
                    radius: 17,
                    backgroundColor: BK.accent,
                    child: Text(email[0].toUpperCase(), style: BKText.title.copyWith(color: Colors.white, fontSize: 15)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('AKUN GOOGLE TERHUBUNG', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 0.8)),
                      const SizedBox(height: 2),
                      Text(email, style: BKText.title.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ]),
                  ),
                ]),
              ),
            ],
            if (hasError) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.warning_amber_rounded, size: 18, color: BK.pend),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${st['last_error'] ?? 'Sinkron bermasalah.'}', style: BKText.smallN)),
                ]),
              ),
            ],
            if (connected) ...[
              const SizedBox(height: 8),
              Text('Sinkron terakhir: ${_fmt(st['last_synced_at'])}', style: BKText.smallN),
            ],
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 4, children: [
              if (!connected || hasError)
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: !available || _busy != null ? null : _connect,
                  child: Text(connected ? 'Hubungkan ulang' : 'Hubungkan'),
                ),
              if (connected) ...[
                OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                  onPressed: _busy != null ? null : _sync,
                  child: Text(_busy == 'sync' ? 'Menyinkron…' : 'Sinkron sekarang'),
                ),
                if ('${st['calendar_url'] ?? ''}'.isNotEmpty)
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                    // Eksternal: buka app Google Calendar bila terpasang, else browser.
                    onPressed: () => launchUrl(Uri.parse('${st['calendar_url']}'), mode: LaunchMode.externalApplication),
                    icon: const Icon(Icons.open_in_new_rounded, size: 16),
                    label: const Text('Buka kalender'),
                  ),
                TextButton(
                  style: TextButton.styleFrom(foregroundColor: BK.crit),
                  onPressed: _busy != null ? null : _disconnect,
                  child: const Text('Putuskan'),
                ),
              ],
            ]),
            if ((!connected || hasError) && available) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.radius)),
                child: Text(
                  'Di layar Google nanti, centang izin "Make secondary Google Calendars…" lalu tekan Continue. '
                  'Tanpa centang itu, kalender tidak bisa dibuat.',
                  style: BKText.smallN.copyWith(color: BK.accentDeep, height: 1.4),
                ),
              ),
            ],
            if (!available) ...[
              const SizedBox(height: 6),
              const Text('Integrasi belum tersedia di server ini.', style: BKText.smallN),
            ],
          ]),
        ),
      ]),
    );
  }

  Widget _howCard() => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('CARA KERJA', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          for (final t in const [
            'Booking yang akan datang (hingga 4 bulan) muncul sebagai event: [resource] nama pelanggan.',
            'Jadwal ulang ikut berpindah; booking batal atau dihapus otomatis hilang dari kalender.',
            'Ubah booking dari Bookinaja, bukan dari Google, perubahan di Google akan tertimpa.',
            'Pelanggan juga bisa menyimpan jadwalnya lewat tombol "Simpan ke Google Calendar".',
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('•  ', style: BKText.bodySmN),
                Expanded(child: Text(t, style: BKText.bodySmN.copyWith(height: 1.4))),
              ]),
            ),
        ]),
      );
}
