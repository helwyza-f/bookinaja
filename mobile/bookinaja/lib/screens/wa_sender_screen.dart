import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../state/auth_controller.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';

/// Nomor WhatsApp pengirim — notifikasi booking pelanggan dikirim dari nomor
/// bisnis tenant (scan QR sebagai perangkat tertaut). Terputus → otomatis
/// fallback ke nomor Bookinaja. Mirror web /admin/settings/whatsapp-sender.
class WaSenderScreen extends StatefulWidget {
  const WaSenderScreen({super.key});

  @override
  State<WaSenderScreen> createState() => _WaSenderScreenState();
}

class _WaSenderScreenState extends State<WaSenderScreen> {
  late final SettingsRepository _repo = context.read<SettingsRepository>();
  final _number = TextEditingController();
  Map<String, dynamic>? _st;
  String? _qr;
  String? _busy;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _number.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final res = await _repo.waSenderStatus();
      if (!mounted) return;
      setState(() => _st = res);
      final n = '${res['device_number'] ?? ''}';
      if (_number.text.isEmpty && n.isNotEmpty) _number.text = n;
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memuat status', subtitle: '$e');
    }
  }

  void _stopPoll() {
    _poll?.cancel();
    _poll = null;
  }

  void _startPoll() {
    _stopPoll();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) async {
      try {
        final r = await _repo.waSenderQr();
        if (!mounted) return;
        if (r['connected'] == true) {
          _stopPoll();
          setState(() => _qr = null);
          BkToast.success(context, 'Nomor WhatsApp tersambung');
          await _load();
        } else if ('${r['qr'] ?? ''}'.isNotEmpty) {
          setState(() => _qr = '${r['qr']}');
        }
      } catch (_) {}
    });
  }

  Future<void> _connect() async {
    setState(() => _busy = 'connect');
    try {
      final r = await _repo.waSenderConnect(_number.text.trim());
      if (!mounted) return;
      if (r['connected'] == true) {
        BkToast.success(context, 'Nomor WhatsApp tersambung');
        await _load();
      } else {
        setState(() => _qr = '${r['qr'] ?? ''}');
        _startPoll();
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyiapkan nomor', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _test() async {
    setState(() => _busy = 'test');
    try {
      await _repo.waSenderTest();
      if (mounted) BkToast.success(context, 'Pesan tes terkirim', subtitle: 'Cek chat WhatsApp di nomor ini.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Pesan tes gagal', subtitle: '$e');
      await _load();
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

  Future<void> _disconnect() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Putuskan nomor WhatsApp?', style: BKText.title),
        content: Text('Notifikasi pelanggan kembali dikirim dari nomor Bookinaja. Kamu bisa scan ulang kapan saja.',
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
        BkToast.success(context, 'Nomor diputuskan');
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
              child: Center(
                heightFactor: 1,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 640),
                  child: ListView(
                    shrinkWrap: true,
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                    children: [_statusCard(st), const SizedBox(height: 18), _infoCard()],
                  ),
                ),
              ),
            ),
    );
  }

  Widget _statusCard(Map<String, dynamic> st) {
    final configured = st['configured'] == true;
    final connected = configured && st['status'] == 'connected';
    final active = st['active'] == true;
    final isWaba = st['provider'] == 'waba';
    final wabaReady = (st['waba'] is Map) && (st['waba'] as Map)['available'] == true;
    final tmpl = '${st['template_status'] ?? ''}'.toUpperCase();
    final canSetup = st['available'] == true || (configured && !isWaba);
    final num = '${st['device_number'] ?? ''}';
    final digits = _number.text.replaceAll(RegExp(r'\D'), '');

    return BKCard(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration:
                BoxDecoration(color: active ? BK.liveSoft : BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
            child: Icon(Icons.chat_outlined, color: active ? BK.live : BK.ink3, size: 24),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(connected ? '${isWaba ? 'WhatsApp Business resmi' : 'Terhubung'}: +$num' : 'Kirim notifikasi dari nomor bisnismu',
                  style: BKText.title),
              const SizedBox(height: 4),
              Text(
                connected
                    ? (active
                        ? 'Konfirmasi booking, pengingat, dan info pembayaran ke pelanggan dikirim dari nomor ini.'
                        : 'Nomor tersambung tapi sedang tidak dipakai. Notifikasi dikirim dari nomor Bookinaja.')
                    : 'Saat ini notifikasi ke pelanggan dikirim dari nomor Bookinaja. Sambungkan nomor WhatsApp '
                        'bisnismu supaya pelanggan menerima pesan langsung dari kamu.',
                style: BKText.bodySmN.copyWith(height: 1.4),
              ),
            ]),
          ),
        ]),
        if (configured && st['status'] == 'disconnected') ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.warning_amber_rounded, size: 18, color: BK.pend),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                    'Nomor +$num terputus. Notifikasi sementara dikirim dari nomor Bookinaja — scan ulang QR untuk menyambungkan lagi.',
                    style: BKText.smallN),
              ),
            ]),
          ),
        ],
        if (connected && isWaba && tmpl != 'APPROVED') ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
            child: Text(
              tmpl == 'REJECTED'
                  ? 'Template pesan ditolak Meta. Tim Bookinaja akan membantu — sementara notifikasi lewat nomor Bookinaja.'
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
              onPressed: _busy != null ? null : _test,
              child: Text(_busy == 'test' ? 'Mengirim…' : 'Kirim pesan tes'),
            ),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              onPressed: _busy != null ? null : _disconnect,
              child: const Text('Putuskan'),
            ),
          ]),
        ],
        if (!connected && canSetup && _qr == null) ...[
          const SizedBox(height: 14),
          TextField(
            controller: _number,
            keyboardType: TextInputType.phone,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(hintText: 'Nomor WhatsApp, mis. 0812xxxx', isDense: true),
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _busy != null || digits.length < 9 ? null : _connect,
              child: Text(_busy == 'connect' ? 'Menyiapkan…' : (configured ? 'Sambungkan ulang' : 'Sambungkan')),
            ),
          ),
        ],
        if (!connected && wabaReady && _qr == null) ...[
          const SizedBox(height: 16),
          const Text('Atau: WhatsApp Business resmi (Meta)', style: BKText.bodyN),
          const SizedBox(height: 4),
          const Text(
              'Jalur resmi, aman dari blokir. Prosesnya lewat login Facebook, jadi dibuka di dashboard web (sekitar 10 menit).',
              style: BKText.smallN),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
            onPressed: _openWeb,
            icon: const Icon(Icons.open_in_new_rounded, size: 18),
            label: const Text('Hubungkan di web'),
          ),
        ],
        if (!canSetup && !wabaReady) ...[
          const SizedBox(height: 10),
          const Text('Fitur ini belum aktif di server. Hubungi tim Bookinaja untuk mengaktifkannya.',
              style: BKText.smallN),
        ],
        if (_qr != null && !connected) ..._qrBlock(digits),
      ]),
    );
  }

  Future<void> _openWeb() async {
    final slug = context.read<AuthController>().workspace?.slug.trim() ?? '';
    if (slug.isEmpty) return;
    await launchUrl(Uri.parse('https://$slug.${AppConfig.linkHost}/admin/settings/whatsapp-sender'),
        mode: LaunchMode.externalApplication);
  }

  List<Widget> _qrBlock(String digits) {
    final shown = digits.startsWith('0') ? '62${digits.substring(1)}' : digits;
    Widget img;
    try {
      img = Image.memory(base64Decode(_qr!), width: 220, height: 220, gaplessPlayback: true);
    } catch (_) {
      img = const SizedBox(width: 220, height: 220, child: Center(child: CircularProgressIndicator()));
    }
    return [
      const SizedBox(height: 16),
      Center(
        child: Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(BK.radius)),
          child: img,
        ),
      ),
      const SizedBox(height: 12),
      const Text('Scan dari WhatsApp di HP', style: BKText.title),
      const SizedBox(height: 6),
      Text(
        '1. Buka WhatsApp dengan nomor +$shown\n'
        '2. Ketuk ⋮ / Pengaturan → Perangkat tertaut\n'
        '3. Ketuk Tautkan perangkat, lalu arahkan kamera ke QR ini',
        style: BKText.bodySmN.copyWith(height: 1.5),
      ),
      const SizedBox(height: 6),
      const Text('Menunggu scan… QR diperbarui otomatis. Kalau QR di HP ini, scan dari HP lain atau buka di web.',
          style: BKText.smallN),
      TextButton(
        style: TextButton.styleFrom(foregroundColor: BK.ink3, padding: EdgeInsets.zero),
        onPressed: () {
          _stopPoll();
          setState(() => _qr = null);
        },
        child: const Text('Batal'),
      ),
    ];
  }

  Widget _infoCard() => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('YANG PERLU DIKETAHUI', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(height: 8),
          for (final t in const [
            'Nomor tetap bisa dipakai chat di HP seperti biasa — Bookinaja tersambung sebagai perangkat tertaut.',
            'Yang dikirim: konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.',
            'Kalau nomor terputus, notifikasi otomatis lewat nomor Bookinaja — pelanggan tetap menerima.',
            'Hindari mengirim pesan massal dari nomor ini agar tidak dibatasi WhatsApp.',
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
