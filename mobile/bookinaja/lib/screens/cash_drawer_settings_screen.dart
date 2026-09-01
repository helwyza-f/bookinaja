import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../services/thermal_printer.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';

/// Setelan Cash Drawer & Sesi Kas. Sepenuhnya opt-in — default MATI. Ditemukan
/// lewat Setelan, bukan dipaksakan; tak muncul di mana-mana kalau tak diaktifkan.
class CashDrawerSettingsScreen extends StatefulWidget {
  const CashDrawerSettingsScreen({super.key});

  @override
  State<CashDrawerSettingsScreen> createState() => _CashDrawerSettingsScreenState();
}

class _CashDrawerSettingsScreenState extends State<CashDrawerSettingsScreen> {
  late CashController _ctrl;
  CashSettings _draft = const CashSettings();
  bool _loading = true;
  bool _saving = false;
  bool _testing = false;

  @override
  void initState() {
    super.initState();
    _ctrl = context.read<CashController>();
    _load();
  }

  Future<void> _load() async {
    await _ctrl.ensureLoaded(force: true);
    if (!mounted) return;
    setState(() {
      _draft = _ctrl.settings;
      _loading = false;
    });
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await _ctrl.saveSettings(_draft);
      if (!mounted) return;
      BkToast.success(context, 'Setelan cash drawer disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _testDrawer() async {
    setState(() => _testing = true);
    try {
      final ok = await ThermalPrinter.instance.openDrawer(pin: _draft.drawerPin);
      if (!mounted) return;
      ok
          ? BkToast.success(context, 'Perintah buka laci terkirim')
          : BkToast.error(context, 'Printer belum terhubung',
              subtitle: 'Hubungkan printer di menu Nota/Struk dulu.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Cash Drawer',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
      ),
      body: _loading
          ? const BKSettingsSkeleton()
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              children: [
                _intro(),
                const SizedBox(height: 16),
                _label('LACI KAS (HARDWARE)'),
                _drawerCard(),
                const SizedBox(height: 18),
                _label('SESI KAS / SHIFT'),
                _sessionCard(),
              ],
            ),
      bottomNavigationBar: _loading
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15)),
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(
                          width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
    );
  }

  Widget _intro() => Container(
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.radius)),
        child: const Row(children: [
          Icon(Icons.info_outline_rounded, size: 18, color: BK.ink3),
          SizedBox(width: 10),
          Expanded(
            child: Text(
              'Fitur opsional untuk bisnis yang punya laci kas. Kalau tak diaktifkan, '
              'kasir berjalan seperti biasa tanpa perubahan apa pun.',
              style: TextStyle(fontSize: 11.5, color: BK.ink3, height: 1.35, fontWeight: FontWeight.w600),
            ),
          ),
        ]),
      );

  Widget _drawerCard() {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: Column(children: [
        _switch(
          icon: Icons.point_of_sale_outlined,
          title: 'Aktifkan laci kas',
          subtitle: 'Laci terhubung ke printer thermal (kabel RJ11).',
          value: _draft.drawerEnabled,
          onChanged: (v) => setState(() => _draft = _draft.copyWith(drawerEnabled: v)),
        ),
        if (_draft.drawerEnabled) ...[
          _divider(),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(children: [
              const Icon(Icons.settings_input_component_outlined, size: 20, color: BK.ink3),
              const SizedBox(width: 12),
              const Expanded(
                child: Text('Pin sinyal laci',
                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
              ),
              _pinChip(2),
              const SizedBox(width: 6),
              _pinChip(5),
            ]),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(52, 0, 16, 8),
            child: Text('Kebanyakan laci pakai pin 2. Ganti ke 5 kalau tak terbuka.',
                style: TextStyle(fontSize: 11, color: BK.ink3)),
          ),
          _divider(),
          _switch(
            icon: Icons.payments_outlined,
            title: 'Buka otomatis saat bayar tunai',
            subtitle: 'Laci pop begitu pembayaran tunai selesai.',
            value: _draft.drawerOpenOnCash,
            onChanged: (v) => setState(() => _draft = _draft.copyWith(drawerOpenOnCash: v)),
          ),
          _divider(),
          _switch(
            icon: Icons.receipt_long_outlined,
            title: 'Buka otomatis saat cetak struk',
            subtitle: 'Laci pop tiap struk dicetak.',
            value: _draft.drawerOpenOnPrint,
            onChanged: (v) => setState(() => _draft = _draft.copyWith(drawerOpenOnPrint: v)),
          ),
          _divider(),
          Padding(
            padding: const EdgeInsets.all(12),
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.accent, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(44)),
              onPressed: _testing ? null : _testDrawer,
              icon: _testing
                  ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.lock_open_rounded, size: 18),
              label: const Text('Tes buka laci'),
            ),
          ),
        ],
      ]),
    );
  }

  Widget _sessionCard() {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: Column(children: [
        _switch(
          icon: Icons.inventory_2_outlined,
          title: 'Aktifkan sesi kas (shift)',
          subtitle: 'Catat modal awal, kas masuk/keluar, dan selisih saat tutup shift.',
          value: _draft.sessionEnabled,
          onChanged: (v) => setState(() => _draft = _draft.copyWith(sessionEnabled: v)),
        ),
        if (_draft.sessionEnabled) ...[
          _divider(),
          _switch(
            icon: Icons.event_repeat_outlined,
            title: 'Wajib tutup buku tiap hari',
            subtitle: 'Kasir diingatkan menutup sesi bila terlewat ganti hari, '
                'sehingga tiap hari punya laporan tutup buku.',
            value: _draft.requireDailyClose,
            onChanged: (v) => setState(() => _draft = _draft.copyWith(requireDailyClose: v)),
          ),
        ],
      ]),
    );
  }

  Widget _pinChip(int pin) {
    final active = _draft.drawerPin == pin;
    return GestureDetector(
      onTap: () => setState(() => _draft = _draft.copyWith(drawerPin: pin)),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: active ? BK.accent : BK.card2,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: active ? BK.accent : BK.line),
        ),
        child: Text('Pin $pin',
            style: TextStyle(
                fontSize: 12.5, fontWeight: FontWeight.w800, color: active ? Colors.white : BK.ink3)),
      ),
    );
  }

  Widget _divider() => const Divider(height: 1, thickness: 1, color: BK.line, indent: 12, endIndent: 12);

  Widget _switch({
    required IconData icon,
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) {
    return SwitchListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
      activeThumbColor: BK.accent,
      value: value,
      onChanged: onChanged,
      secondary: Icon(icon, size: 20, color: value ? BK.accent : BK.ink3),
      title: Text(title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
      subtitle: Text(subtitle, style: const TextStyle(fontSize: 11, color: BK.ink3)),
    );
  }

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8, left: 2),
        child: Text(t,
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3)),
      );
}
