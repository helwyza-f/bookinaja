import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../services/thermal_printer.dart';
import '../state/auth_controller.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../utils/print_prefs.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'cash_pin_sheet.dart';
import 'cash_session_sheet.dart' show CashScreen;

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
  bool _locked = false; // PIN aktif & belum di-unlock saat buka layar
  bool _zAutoPrint = true; // auto-cetak Z-Report saat tutup shift (lokal/perangkat)

  @override
  void initState() {
    super.initState();
    _ctrl = context.read<CashController>();
    _load();
    _loadZAutoPrint();
  }

  Future<void> _load() async {
    await _ctrl.ensureLoaded(force: true);
    if (!mounted) return;
    setState(() {
      _draft = _ctrl.settings;
      _loading = false;
      _locked = _ctrl.settings.hasPin; // minta PIN sebelum tampilkan setelan
    });
    if (_locked) WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
  }

  /// Gerbang masuk: PIN aktif → verifikasi sebelum setelan bisa dilihat/diubah.
  /// Batal/salah-berulang → keluar dari layar.
  Future<void> _unlock() async {
    final ok = await promptCashPin(context,
        title: 'PIN laci kas', subtitle: 'Masukkan PIN untuk membuka setelan.');
    if (!mounted) return;
    if (ok == true) setState(() => _locked = false);
    // Batal → tetap di layar terkunci (ada opsi coba lagi / lupa PIN). Keluar
    // lewat tombol kembali di AppBar.
  }

  /// Lupa PIN (owner): verifikasi password akun → hapus PIN → buka kunci.
  Future<void> _forgotPin() async {
    final ctrl = TextEditingController();
    final pw = await showDialog<String>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Reset PIN laci', style: BKText.title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Masukkan password akun pemilik untuk menghapus PIN laci. '
              'Setelah direset, buka laci & setelan tak lagi minta PIN.',
              style: BKText.bodySmN.copyWith(height: 1.4)),
          const SizedBox(height: 14),
          TextField(
            controller: ctrl,
            obscureText: true,
            autofocus: true,
            decoration: const InputDecoration(labelText: 'Password akun', border: OutlineInputBorder()),
            onSubmitted: (v) => Navigator.pop(dctx, v),
          ),
        ]),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx),
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, ctrl.text),
            child: const Text('Reset PIN'),
          ),
        ],
      ),
    );
    if (pw == null || pw.trim().isEmpty || !mounted) return;
    try {
      await _ctrl.forgotDrawerPin(pw.trim());
      if (!mounted) return;
      setState(() {
        _draft = _ctrl.settings;
        _locked = false;
      });
      BkToast.success(context, 'PIN direset');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal reset', subtitle: 'Password salah atau tak diizinkan.');
    }
  }

  // Auto-cetak Z-Report = preferensi PERANGKAT (lokal), bukan setelan server —
  // printing device-bound & tiap tenant/perangkat beda printer. Dipisah dari
  // _save() CashSettings.
  Future<void> _loadZAutoPrint() async {
    final wsId = context.read<AuthController>().workspace?.id ?? '';
    final v = await PrintPrefs.zReportAutoPrint(wsId);
    if (mounted) setState(() => _zAutoPrint = v);
  }

  Future<void> _setZAutoPrint(bool v) async {
    setState(() => _zAutoPrint = v);
    final wsId = context.read<AuthController>().workspace?.id ?? '';
    await PrintPrefs.setZReportAutoPrint(wsId, v);
  }

  Future<void> _save() async {
    // Matikan Sesi Kas saat masih ada shift terbuka → konfirmasi dulu. User bisa
    // "Tutup kas dulu" (buka layar Kas untuk tutup buku) atau "Matikan saja".
    final turningOffSession = !_draft.sessionEnabled && _ctrl.settings.sessionEnabled;
    if (turningOffSession && _ctrl.session != null) {
      final choice = await showDialog<String>(
        context: context,
        builder: (dctx) => AlertDialog(
          backgroundColor: BK.card,
          title: const Text('Masih ada sesi kas berjalan', style: BKText.title),
          content: Text(
            'Sebuah shift kas masih terbuka. Kalau Sesi Kas dimatikan sekarang, '
            'shift itu tak akan tampil lagi & tak menghasilkan laporan tutup buku. '
            'Sebaiknya tutup kas dulu.',
            style: BKText.bodyN.copyWith(height: 1.4),
          ),
          actionsOverflowButtonSpacing: 8,
          actionsOverflowAlignment: OverflowBarAlignment.end,
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dctx),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Batal'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () => Navigator.pop(dctx, 'close'),
              child: const Text('Tutup kas dulu'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(dctx, 'disable'),
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              child: const Text('Matikan saja'),
            ),
          ],
        ),
      );
      if (choice == null || !mounted) return; // batal → jangan simpan
      if (choice == 'close') {
        // Buka layar Kas untuk tutup shift. Toggle "off" di draft dipertahankan;
        // sepulang dari sana (session sudah null) tekan Simpan lagi → tanpa warn.
        await Navigator.of(context).push(adaptiveRoute(const CashScreen()));
        return;
      }
      // choice == 'disable' → lanjut simpan (shift terbuka dibiarkan di server).
    }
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
    // PIN aktif → minta PIN tiap tes buka laci (gerbang terpisah dari masuk layar).
    if (_ctrl.settings.hasPin) {
      final ok = await promptCashPin(context,
          subtitle: 'Masukkan PIN untuk tes buka laci.');
      if (ok != true || !mounted) return;
    }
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

  Future<void> _persistPin(String pin) async {
    try {
      await _ctrl.setDrawerPin(pin);
      if (!mounted) return;
      setState(() => _draft = _draft.copyWith(pinCode: _ctrl.settings.pinCode));
      BkToast.success(context, pin.isEmpty ? 'PIN dihapus' : 'PIN disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  Future<void> _createPin() async {
    final pin = await inputCashPin(context);
    if (pin == null || !mounted) return;
    await _persistPin(pin);
  }

  Future<void> _removePin() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus PIN laci?', style: BKText.title),
        content: Text(
          'Setelah dihapus, buka laci & setelan tak lagi minta PIN.',
          style: BKText.bodyN.copyWith(height: 1.4),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx, false),
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            child: const Text('Batal'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (yes == true) await _persistPin('');
  }

  Widget _lockedView() => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.lock_outline_rounded, size: 40, color: BK.ink3),
            const SizedBox(height: 14),
            const Text('Setelan terkunci PIN', style: BKText.title),
            const SizedBox(height: 6),
            Text('Masukkan PIN laci kas untuk membuka setelan ini.',
                style: BKText.bodySmN, textAlign: TextAlign.center),
            const SizedBox(height: 18),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _unlock,
              icon: const Icon(Icons.lock_open_rounded, size: 18),
              label: const Text('Masukkan PIN'),
            ),
            if (context.read<AuthController>().isOwner) ...[
              const SizedBox(height: 4),
              TextButton(
                onPressed: _forgotPin,
                style: TextButton.styleFrom(foregroundColor: BK.ink3),
                child: const Text('Lupa PIN?'),
              ),
            ],
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Cash Drawer',
            style: BKText.title),
      ),
      body: _loading
          ? const BKSettingsSkeleton()
          : _locked
              ? _lockedView()
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                  children: [
                    _intro(),
                    const SizedBox(height: 16),
                    _label('LACI KAS (HARDWARE)'),
                    _drawerCard(),
                    const SizedBox(height: 18),
                    _label('KEAMANAN'),
                    _pinCard(),
                    const SizedBox(height: 18),
                    _label('SESI KAS / SHIFT'),
                    _sessionCard(),
                  ],
                ),
      bottomNavigationBar: _loading || _locked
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
        child: Row(children: [
          Icon(Icons.info_outline_rounded, size: 18, color: BK.ink3),
          SizedBox(width: 10),
          Expanded(
            child: Text(
              'Fitur opsional untuk bisnis yang punya laci kas. Kalau tak diaktifkan, '
              'kasir berjalan seperti biasa tanpa perubahan apa pun.',
              style: BKText.hint.copyWith(height: 1.35),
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
                    style: BKText.bodyStrong),
              ),
              _pinChip(2),
              const SizedBox(width: 6),
              _pinChip(5),
            ]),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(52, 0, 16, 8),
            child: Text('Kebanyakan laci pakai pin 2. Ganti ke 5 kalau tak terbuka.',
                style: BKText.smallN),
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

  Widget _pinCard() {
    final hasPin = _draft.hasPin;
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: Column(children: [
        _switch(
          icon: Icons.password_rounded,
          title: 'Kunci dengan PIN',
          subtitle: 'Buka laci (kasir & tes) dan setelan ini butuh PIN. '
              'Keypad angka di aplikasi, aman dari sembarang staf.',
          value: hasPin,
          onChanged: (v) => v ? _createPin() : _removePin(),
        ),
        if (hasPin) ...[
          _divider(),
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
            leading: const Icon(Icons.pin_rounded, size: 20, color: BK.ink3),
            title: const Text('Ubah PIN', style: BKText.bodyStrong),
            subtitle: const Text('Ganti PIN laci kas dengan yang baru.', style: BKText.smallN),
            trailing: const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            onTap: _createPin,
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
          _divider(),
          _switch(
            icon: Icons.receipt_long_rounded,
            title: 'Auto-cetak Z-Report saat tutup shift',
            subtitle: 'Cetak laporan tutup buku otomatis tiap menutup shift. '
                'Pengaturan ini khusus perangkat ini.',
            value: _zAutoPrint,
            onChanged: _setZAutoPrint,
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
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: active ? Colors.white : BK.ink3)),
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
      title: Text(title, style: BKText.bodyStrong),
      subtitle: Text(subtitle, style: BKText.smallN),
    );
  }

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8, left: 2),
        child: Text(t,
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );
}
