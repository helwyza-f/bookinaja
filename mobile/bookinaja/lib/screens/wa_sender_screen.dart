import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';

/// Nomor WhatsApp pengirim - WhatsApp Business resmi (Meta) milik tenant.
/// Proses hubungkan (login Facebook / Embedded Signup) hanya di dashboard web,
/// layar ini menampilkan status, saklar pakai, tes & putuskan. Mirror web
/// /admin/settings/whatsapp-sender.
class WaSenderScreen extends StatefulWidget {
  const WaSenderScreen({super.key});

  @override
  State<WaSenderScreen> createState() => _WaSenderScreenState();
}

class _WaSenderScreenState extends State<WaSenderScreen> with WidgetsBindingObserver {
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
      final res = await _repo.waSenderStatus();
      if (mounted) setState(() => _st = res);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memuat status', subtitle: '$e');
    }
  }

  // Embedded Signup jalan di halaman tetap domain utama (hanya domain itu yg
  // terdaftar di Meta). Tiket sekali pakai mewakili tenant → tak perlu login web.
  Future<void> _openWeb() async {
    try {
      final t = await _repo.waSenderSignupTicket();
      final hash = Uri(queryParameters: {
        't': '${t['ticket'] ?? ''}',
        'app': '${t['app_id'] ?? ''}',
        'cfg': '${t['config_id'] ?? ''}',
      }).query;
      await launchUrl(Uri.parse('https://${AppConfig.linkHost}/connect/whatsapp?mode=coexist#$hash'),
          mode: LaunchMode.inAppBrowserView);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membuka koneksi WhatsApp Business', subtitle: '$e');
    }
  }

  Future<void> _test() async {
    var phone = '';
    final to = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Kirim pesan tes', style: BKText.title),
        content: TextField(
          autofocus: true,
          keyboardType: TextInputType.phone,
          onChanged: (v) => phone = v,
          onSubmitted: (v) => Navigator.pop(d, v),
          decoration: const InputDecoration(labelText: 'Nomor WhatsApp tujuan', hintText: '08123456789'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(d),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Batal')),
          TextButton(onPressed: () => Navigator.pop(d, phone), child: const Text('Kirim')),
        ],
      ),
    );
    if (to == null || to.trim().isEmpty || !mounted) return;
    setState(() => _busy = 'test');
    try {
      await _repo.waSenderTest(to.trim());
      if (mounted) BkToast.success(context, 'Pesan tes terkirim', subtitle: 'Cek WhatsApp di nomor tujuan.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Pesan tes gagal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _toggle(bool on) async {
    setState(() => _busy = 'toggle');
    try {
      final r = await _repo.waSenderSetEnabled(on);
      if (mounted) setState(() => _st = r);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _toggleAuto(bool on) async {
    setState(() => _busy = 'auto');
    try {
      final r = await _repo.waSenderSetCustomerNotif(on);
      if (mounted) {
        setState(() => _st = r);
        BkToast.success(context, on ? 'Notifikasi ke pelanggan dinyalakan' : 'Notifikasi ke pelanggan dimatikan');
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _disconnect() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Putuskan WhatsApp Business?', style: BKText.title),
        content: Text('Notifikasi pelanggan kembali dikirim dari nomor Bookinaja. Kamu bisa menghubungkan lagi kapan saja.',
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
      final r = await _repo.waSenderDisconnect();
      if (mounted) {
        setState(() => _st = r);
        BkToast.success(context, 'WhatsApp Business diputuskan');
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memutuskan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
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
        title: const Text('Nomor WhatsApp', style: BKText.title),
      ),
      body: st == null
          ? const BKSettingsSkeleton()
          : RefreshIndicator(
              onRefresh: _load,
              // Lebar ikut kontainer global (kContentMaxWidth) - jangan cap sendiri,
              // nanti kartu lebih sempit dari app bar di tablet.
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                children: [
                  _autoCard(st),
                  const SizedBox(height: 18),
                  _statusCard(st),
                  const SizedBox(height: 18),
                  _infoCard(),
                ],
              ),
            ),
    );
  }

  Widget _autoCard(Map<String, dynamic> st) {
    final on = st['customer_auto_notif'] != false;
    return BKCard(
      padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
      child: SwitchListTile.adaptive(
        contentPadding: EdgeInsets.zero,
        value: on,
        activeTrackColor: BK.accent,
        onChanged: _busy != null ? null : _toggleAuto,
        title: const Text('Kirim notifikasi WhatsApp otomatis ke pelanggan', style: BKText.bodyN),
        subtitle: Text(
          on
              ? 'Konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.'
              : 'Sedang dimatikan, pelanggan tidak menerima pesan otomatis. Kirim nota manual & broadcast tetap bisa.',
          style: BKText.smallN,
        ),
      ),
    );
  }

  Widget _statusCard(Map<String, dynamic> st) {
    final connected = st['configured'] == true && st['status'] == 'connected';
    final active = st['active'] == true;
    final ready = (st['waba'] is Map) && (st['waba'] as Map)['available'] == true;
    final tmpl = '${st['template_status'] ?? ''}'.toUpperCase();
    final num = '${st['device_number'] ?? ''}';

    return BKCard(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration:
                BoxDecoration(color: active ? BK.liveSoft : BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
            child: Icon(connected ? Icons.verified_outlined : Icons.chat_outlined,
                color: active ? BK.live : BK.ink3, size: 24),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(connected ? 'WhatsApp Business: +$num' : 'Kirim notifikasi dari nomor bisnismu',
                  style: BKText.title),
              const SizedBox(height: 4),
              Text(
                connected
                    ? (active
                        ? 'Konfirmasi booking, pengingat, dan info pembayaran ke pelanggan dikirim dari nomor ini.'
                        : st['enabled'] == false
                            ? 'Nomor tersambung tapi sedang tidak dipakai. Notifikasi dikirim dari nomor Bookinaja.'
                            : 'Nomor sudah tersambung. Notifikasi mulai dikirim dari nomor ini setelah template disetujui Meta.')
                    : 'Saat ini notifikasi ke pelanggan dikirim dari nomor Bookinaja. Hubungkan WhatsApp Business '
                        'resmi supaya pelanggan menerima pesan langsung dari nomor bisnismu.',
                style: BKText.bodySmN.copyWith(height: 1.4),
              ),
            ]),
          ),
        ]),
        if (connected && tmpl != 'APPROVED') ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
            child: Text(
              tmpl == 'REJECTED'
                  ? 'Template pesan ditolak Meta. Tim Bookinaja akan membantu, sementara notifikasi lewat nomor Bookinaja.'
                  : 'Template pesan sedang ditinjau Meta (biasanya beberapa menit, maks. 24 jam). Sementara itu notifikasi tetap lewat nomor Bookinaja.',
              style: BKText.smallN,
            ),
          ),
        ],
        if (connected) ...[
          const SizedBox(height: 8),
          SwitchListTile.adaptive(
            contentPadding: EdgeInsets.zero,
            value: st['enabled'] == true,
            activeTrackColor: BK.accent,
            onChanged: _busy != null ? null : _toggle,
            title: const Text('Pakai nomor ini untuk notifikasi', style: BKText.bodyN),
          ),
          Wrap(spacing: 8, runSpacing: 4, children: [
            OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
              onPressed: _busy != null || tmpl != 'APPROVED' ? null : _test,
              child: Text(_busy == 'test' ? 'Mengirim…' : 'Kirim pesan tes'),
            ),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              onPressed: _busy != null ? null : _disconnect,
              child: const Text('Putuskan'),
            ),
          ]),
        ],
        if (!connected && ready) ...[
          const SizedBox(height: 14),
          const Text(
              'Prosesnya lewat login Facebook di browser (sekitar 10 menit). Setelah selesai, kembali ke aplikasi ini lalu tarik untuk memuat ulang.',
              style: BKText.smallN),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _openWeb,
              icon: const Icon(Icons.open_in_new_rounded, size: 18),
              label: const Text('Hubungkan WhatsApp Business'),
            ),
          ),
        ],
        if (!connected && !ready) ...[
          const SizedBox(height: 10),
          const Text('Fitur ini belum aktif di server. Hubungi tim Bookinaja untuk mengaktifkannya.',
              style: BKText.smallN),
        ],
      ]),
    );
  }

  Widget _infoCard() => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('YANG PERLU DIKETAHUI', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          for (final t in const [
            'Jalur resmi WhatsApp Business dari Meta. Meta tetap bisa meninjau atau memblokir nomor, jadi sebaiknya jangan pakai nomor utama usahamu.',
            'Nomor yang sudah dipakai di aplikasi WhatsApp Business tetap bisa dipakai chat di HP seperti biasa.',
            'Yang dikirim: konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.',
            'Biaya pesan dari Meta ditagih langsung ke akun bisnismu, tanpa biaya bulanan tambahan dari Bookinaja.',
            'Kalau ada kendala pengiriman, notifikasi otomatis lewat nomor Bookinaja, pelanggan tetap menerima.',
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
