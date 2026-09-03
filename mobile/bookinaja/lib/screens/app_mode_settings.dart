import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../repositories/settings_repository.dart';
import '../state/auth_controller.dart';
import '../state/dashboard_controller.dart';

/// Pengaturan **Mode Aplikasi** (owner). Menentukan apakah app menjalankan
/// booking, kasir, atau keduanya. Tersimpan di profil tenant pada
/// `booking_form_config` sebagai `app_mode` + `pos_standalone`/`pos_on_session`.
///
/// - `booking_pos`  → booking + kasir. Dua toggle mengatur dua jenis kasir:
///   Kasir A (walk-in/customer, berdiri sendiri) & Kasir B (F&B nempel ke sesi).
/// - `booking_only` → hanya booking; kedua kasir mati.
/// - `pos_only`     → hanya kasir; booking hilang dari aplikasi.
///
/// Nilai `fnb_mode` legacy tetap ditulis untuk backend lama yang membaca field
/// itu di bootstrap (`integrated`/`standalone`/`off`).
class AppModeSettingsScreen extends StatefulWidget {
  const AppModeSettingsScreen({super.key});

  @override
  State<AppModeSettingsScreen> createState() => _AppModeSettingsScreenState();
}

class _AppModeSettingsScreenState extends State<AppModeSettingsScreen> {
  static const _options = [
    (
      value: 'booking_pos',
      label: 'Reservasi + Kasir',
      desc: 'Booking dan kasir jalan bersamaan.',
      icon: Icons.dashboard_customize_rounded,
    ),
    (
      value: 'booking_only',
      label: 'Reservasi saja',
      desc: 'Booking murni — tanpa kasir, F&B, atau add-on.',
      icon: Icons.event_available_rounded,
    ),
    (
      value: 'pos_only',
      label: 'Kasir saja',
      desc: 'Hanya kasir/POS. Booking hilang dari aplikasi.',
      icon: Icons.point_of_sale_rounded,
    ),
  ];

  Map<String, dynamic>? _profile; // objek Tenant mentah (untuk PUT utuh)
  String _mode = 'booking_pos';
  bool _posStandalone = true; // Kasir A (walk-in / customer)
  bool _posOnSession = true; // F&B nempel ke sesi
  bool _posAddonOnSession = true; // Add-on nempel ke sesi
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await context.read<SettingsRepository>().getProfile();
      final cfg = p['booking_form_config'];
      final map = (cfg is Map) ? cfg : const {};
      var mode = '${map['app_mode'] ?? ''}';
      var standalone = map['pos_standalone'] != false;
      var onSession = map['pos_on_session'] != false;
      var addonOnSession = map['pos_addon_on_session'] != false;
      // Fallback ke fnb_mode legacy bila app_mode belum ada.
      if (mode != 'booking_pos' && mode != 'booking_only' && mode != 'pos_only') {
        switch ('${map['fnb_mode'] ?? ''}') {
          case 'standalone':
            mode = 'booking_pos';
            standalone = true;
            onSession = false;
          case 'off':
            mode = 'booking_only';
            standalone = false;
            onSession = false;
          default: // integrated / kosong
            mode = 'booking_pos';
            standalone = true;
            onSession = true;
        }
      }
      setState(() {
        _profile = p;
        _mode = mode;
        _posStandalone = standalone;
        _posOnSession = onSession;
        _posAddonOnSession = addonOnSession;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  /// Turunkan `fnb_mode` legacy dari state agar backend lama tetap konsisten.
  String get _legacyFnbMode {
    if (_mode == 'booking_only') return 'off';
    if (_mode == 'pos_only') return 'standalone'; // kasir aktif, tanpa booking
    return _posOnSession ? 'integrated' : 'standalone';
  }

  Future<void> _save() async {
    final profile = _profile;
    if (profile == null) return;
    // Downgrade ke pos_only mematikan booking: tab Booking & seluruh akses data
    // booking hilang dari aplikasi (data tetap aman di server). Bila tenant masih
    // punya booking berjalan/mendatang, minta konfirmasi eksplisit dulu.
    final auth = context.read<AuthController>();
    if (_mode == 'pos_only' && auth.appMode != 'pos_only') {
      final dash = context.read<DashboardController>();
      final n = dash.activeCount + dash.upcomingCount;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          icon: const Icon(Icons.warning_amber_rounded, color: BK.pend),
          title: const Text('Matikan booking?'),
          content: Text(
            n > 0
                ? 'Mode Kasir-saja menyembunyikan tab Booking dan semua akses booking dari aplikasi. '
                    'Kamu masih punya $n booking berjalan/mendatang yang tak akan bisa dikelola dari sini '
                    '(datanya tetap tersimpan). Lanjutkan?'
                : 'Mode Kasir-saja menyembunyikan tab Booking dan semua akses booking dari aplikasi. '
                    'Kamu bisa mengaktifkannya lagi kapan saja. Lanjutkan?',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.pend),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Ya, matikan booking'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _saving = true);
    // Merge ke booking_form_config tanpa membuang field lain.
    final cfg = (profile['booking_form_config'] is Map)
        ? Map<String, dynamic>.from(profile['booking_form_config'] as Map)
        : <String, dynamic>{};
    cfg['app_mode'] = _mode;
    cfg['pos_standalone'] = _posStandalone;
    cfg['pos_on_session'] = _posOnSession;
    cfg['pos_addon_on_session'] = _posAddonOnSession;
    cfg['fnb_mode'] = _legacyFnbMode; // backward-compat
    profile['booking_form_config'] = cfg;
    try {
      await context.read<SettingsRepository>().saveProfile(profile);
      if (!mounted) return;
      // Segarkan gating booking/kasir/nav agar perubahan langsung terasa.
      await context.read<AuthController>().refreshAppMode();
      if (!mounted) return;
      BkToast.success(context, 'Mode aplikasi disimpan');
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Mode Aplikasi',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
      ),
      body: _loading
          ? const BKSettingsSkeleton()
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: BK.crit)),
                      const SizedBox(height: 12),
                      OutlinedButton(onPressed: _load, child: const Text('Coba lagi')),
                    ]),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                  children: [
                    const Text('Pilih bagaimana aplikasi bekerja. Kamu bisa nyalakan booking, kasir, atau keduanya.',
                        style: TextStyle(fontSize: 13, color: BK.ink2, height: 1.4)),
                    const SizedBox(height: 16),
                    for (final o in _options) ...[
                      _optionCard(o),
                      const SizedBox(height: 10),
                    ],
                  ],
                ),
      bottomNavigationBar: _loading || _error != null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                onPressed: _saving ? null : _save,
                child: Text(_saving ? 'Menyimpan…' : 'Simpan', style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
    );
  }

  Widget _optionCard(({String value, String label, String desc, IconData icon}) o) {
    final on = _mode == o.value;
    final showToggles = on && o.value == 'booking_pos';
    return GestureDetector(
      onTap: () => setState(() => _mode = o.value),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Column(children: [
          Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                  color: on ? BK.accent : BK.card2, borderRadius: BorderRadius.circular(11)),
              child: Icon(o.icon, size: 20, color: on ? Colors.white : BK.ink3),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(o.label,
                    style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: on ? BK.accent : BK.ink)),
                const SizedBox(height: 2),
                Text(o.desc, style: const TextStyle(fontSize: 12, color: BK.ink3, height: 1.35)),
              ]),
            ),
            const SizedBox(width: 8),
            Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
                size: 20, color: on ? BK.accent : BK.ink3),
          ]),
          if (showToggles) ...[
            const SizedBox(height: 12),
            const Divider(height: 1, color: BK.line),
            const SizedBox(height: 8),
            _groupLabel('KASIR MANDIRI'),
            _toggleRow(
              title: 'Walk-in / customer',
              subtitle: 'Transaksi kasir berdiri sendiri',
              value: _posStandalone,
              onChanged: (v) => setState(() => _posStandalone = v),
            ),
            const SizedBox(height: 6),
            _groupLabel('SAAT SESI BERJALAN'),
            _toggleRow(
              title: 'Jual F&B',
              subtitle: 'Tombol “Tambah F&B” di detail booking',
              value: _posOnSession,
              onChanged: (v) => setState(() => _posOnSession = v),
            ),
            _toggleRow(
              title: 'Tawarkan add-on',
              subtitle: 'Tombol “Add-on” (layanan tambahan) di detail booking',
              value: _posAddonOnSession,
              onChanged: (v) => setState(() => _posAddonOnSession = v),
            ),
            // E1: booking_pos tapi semua kasir mati = mode "kasir" tanpa apa pun
            // untuk dijual. Ingatkan owner (mungkin maksudnya "Reservasi saja").
            if (!_posStandalone && !_posOnSession && !_posAddonOnSession) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(11),
                decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(10)),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: const [
                  Icon(Icons.info_outline_rounded, size: 16, color: BK.pend),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Semua kasir dimatikan — mode ini praktis jadi reservasi saja. '
                      'Pilih “Reservasi saja” bila memang tak butuh kasir.',
                      style: TextStyle(fontSize: 11.5, color: BK.ink2, height: 1.35),
                    ),
                  ),
                ]),
              ),
            ],
          ],
        ]),
      ),
    );
  }

  Widget _groupLabel(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 2, left: 2),
        child: Text(text,
            style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .8, color: BK.ink3)),
      );

  Widget _toggleRow({
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) {
    // Seluruh baris bisa diketuk untuk toggle (bukan cuma switch mungil).
    return InkWell(
      onTap: () => onChanged(!value),
      borderRadius: BorderRadius.circular(8),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.ink)),
              const SizedBox(height: 1),
              Text(subtitle, style: const TextStyle(fontSize: 11, color: BK.ink3, height: 1.3)),
            ]),
          ),
          const SizedBox(width: 8),
          IgnorePointer(
            child: Switch.adaptive(
              value: value,
              activeThumbColor: BK.accent,
              onChanged: onChanged,
            ),
          ),
        ]),
      ),
    );
  }
}
