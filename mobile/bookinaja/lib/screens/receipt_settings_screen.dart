import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../state/auth_controller.dart';
import '../utils/receipt_logo.dart';
import '../models/receipt_settings.dart';
import '../repositories/settings_repository.dart';
import '../services/thermal_printer.dart';
import '../theme.dart';
import '../ui/receipt_actions.dart' show clearReceiptSettingsCache;
import '../ui/toast.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';
import 'subscription_screen.dart';

/// Pengaturan nota/struk: branding (judul/subjudul/footer), template cetak,
/// preview, dan printer thermal Bluetooth (Android + iOS).
class ReceiptSettingsScreen extends StatefulWidget {
  const ReceiptSettingsScreen({super.key});

  @override
  State<ReceiptSettingsScreen> createState() => _ReceiptSettingsScreenState();
}

class _ReceiptSettingsScreenState extends State<ReceiptSettingsScreen> {
  late final SettingsRepository _repo;
  final _printer = ThermalPrinter.instance;
  final _picker = ImagePicker();
  // Mode kasir-saja: struk order-style, tanpa konsep booking (DP/add-on).
  bool get _posOnly => context.read<AuthController>().appMode == 'pos_only';

  ReceiptSettings _s = const ReceiptSettings();
  bool _loading = true;
  bool _saving = false;
  bool _locked = false; // plan tenant belum mendukung branding nota
  String? _error;
  bool _connecting = false;
  bool _printing = false;

  final _title = TextEditingController();
  final _subtitle = TextEditingController();
  final _footer = TextEditingController();
  final _waText = TextEditingController();
  final _address = TextEditingController();
  bool _uploadingLogo = false;

  @override
  void initState() {
    super.initState();
    _repo = context.read<SettingsRepository>();
    _load();
  }

  @override
  void dispose() {
    for (final c in [_title, _subtitle, _footer, _waText, _address]) {
      c.dispose();
    }
    super.dispose();
  }

  void _bind(ReceiptSettings s) {
    _s = s;
    _title.text = s.title;
    _subtitle.text = s.subtitle;
    _footer.text = s.footer;
    _waText.text = s.whatsappText;
    _address.text = s.address;
  }

  ReceiptSettings _collect() => _s.copyWith(
        title: _title.text,
        subtitle: _subtitle.text,
        footer: _footer.text,
        whatsappText: _waText.text,
        address: _address.text,
      );

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _locked = false;
    });
    try {
      final s = await _repo.getReceiptSettings();
      if (!mounted) return;
      setState(() {
        _bind(s);
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      // 403 = fitur branding nota belum aktif di plan tenant. Tetap tampilkan
      // default agar bisa lihat preview & atur printer secara lokal.
      if (e.statusCode == 403) {
        setState(() {
          _bind(const ReceiptSettings(
            title: 'Struk Bookinaja',
            subtitle: 'Bukti transaksi resmi',
            footer: 'Terima kasih sudah berkunjung',
          ));
          _locked = true;
          _loading = false;
        });
      } else {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    if (_locked) {
      BkToast.warning(context, 'Belum tersedia di plan ini',
          subtitle: 'Upgrade untuk menyimpan branding nota. Printer tetap bisa dipakai.');
      return;
    }
    setState(() => _saving = true);
    try {
      final saved = await _repo.saveReceiptSettings(_collect());
      clearReceiptSettingsCache(); // setelan berubah → cache auto-print basi
      if (!mounted) return;
      setState(() {
        _bind(saved);
        _saving = false;
      });
      BkToast.success(context, 'Pengaturan nota disimpan');
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    }
  }

  /// Simpan senyap untuk perubahan toggle (tanpa tombol Simpan & tanpa toast
  /// sukses). Tidak me-rebind controller teks agar edit branding yang belum
  /// disimpan tak hilang. Saat plan terkunci → cukup update lokal utk preview.
  Future<void> _autoSaveToggle() async {
    if (_locked) return;
    try {
      final saved = await _repo.saveReceiptSettings(_collect());
      clearReceiptSettingsCache(); // setelan berubah → cache auto-print basi
      if (!mounted) return;
      // Ambil hanya field non-teks dari hasil server; controller teks dibiarkan.
      setState(() => _s = _s.copyWith(
            showCashier: saved.showCashier,
            showDeposit: saved.showDeposit,
            showPayment: saved.showPayment,
            showAddons: saved.showAddons,
            hideWordmark: saved.hideWordmark,
            showWordmark: saved.showWordmark,
          ));
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    }
  }

  // --- Printer ---

  Future<void> _connectPrinter() async {
    setState(() => _connecting = true);
    try {
      final granted = await _printer.ensurePermissions();
      if (!granted) {
        if (mounted) BkToast.error(context, 'Izin Bluetooth ditolak', subtitle: 'Aktifkan izin di setelan HP.');
        return;
      }
      if (!await _printer.bluetoothEnabled) {
        if (mounted) BkToast.error(context, 'Bluetooth mati', subtitle: 'Nyalakan Bluetooth lalu coba lagi.');
        return;
      }
      final printers = await _printer.pairedPrinters();
      if (!mounted) return;
      if (printers.isEmpty) {
        BkToast.info(context, 'Belum ada printer paired',
            subtitle: 'Pasangkan printer di Setelan > Bluetooth dulu.');
        return;
      }
      final picked = await _pickPrinter(printers);
      if (picked == null) return;
      final ok = await _printer.connect(picked.mac);
      if (!mounted) return;
      if (ok) {
        // Simpan MAC+nama agar bisa sambung-ulang otomatis tiap cetak.
        await _printer.rememberPrinter(picked.mac, picked.name);
        if (!mounted) return;
        setState(() => _s = _s.copyWith(
            printerEnabled: true, printerName: picked.name, printerStatus: 'connected'));
        BkToast.success(context, 'Printer terhubung', subtitle: picked.name);
        if (!_locked) await _save();
      } else {
        BkToast.error(context, 'Gagal menghubungkan', subtitle: picked.name);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal koneksi printer', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _connecting = false);
    }
  }

  Future<BtPrinter?> _pickPrinter(List<BtPrinter> printers) {
    return showModalBottomSheet<BtPrinter>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(
            padding: EdgeInsets.fromLTRB(20, 18, 20, 8),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text('Pilih printer',
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
            ),
          ),
          ...printers.map((p) => ListTile(
                leading: const Icon(Icons.print_rounded, color: BK.accent),
                title: Text(p.name, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                subtitle: Text(p.mac, style: BKText.smallN),
                onTap: () => Navigator.pop(ctx, p),
              )),
          const SizedBox(height: 8),
        ]),
      ),
    );
  }

  Future<void> _printTest() async {
    setState(() => _printing = true);
    try {
      if (!await _printer.ensureConnected()) {
        if (mounted) BkToast.error(context, 'Printer belum terhubung');
        return;
      }
      final s = _collect();
      final ok = await _printer.printReceipt(
        tenantName: s.showTenantName ? s.tenantName : '',
        title: s.showTitle ? s.title : '',
        subtitle: s.showSubtitle ? s.subtitle : '',
        address: s.showAddress ? s.address : '',
        body: s.renderBody(posOnly: _posOnly),
        footer: s.showFooter ? s.footer : '',
        logoUrl: s.logoUrl,
        paperSize: s.paperSize,
        headerAlign: s.headerAlign,
        footerAlign: s.footerAlign,
      );
      if (!mounted) return;
      ok
          ? BkToast.success(context, 'Struk tes tercetak')
          : BkToast.error(context, 'Gagal mencetak');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  Future<void> _disconnectPrinter() async {
    await _printer.disconnect();
    await _printer.forgetPrinter();
    if (!mounted) return;
    setState(() => _s = _s.copyWith(printerEnabled: false, printerStatus: 'disconnected'));
    if (!_locked) await _save();
    if (mounted) BkToast.info(context, 'Printer diputus');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Nota / Struk',
            style: BKText.title),
      ),
      body: _loading
          ? const LoadingList()
          : _error != null
              ? StateView(
                  mascot: MascotPose.error,
                  icon: Icons.wifi_off_rounded,
                  color: BK.crit,
                  title: 'Gagal memuat',
                  hint: _error,
                  action: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: _load,
                    child: const Text('Coba lagi'),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                  children: [
                    if (_locked) _lockedBanner(),
                    _label('TAMPILAN STRUK'),
                    _preview(),
                    const SizedBox(height: 18),
                    _label('CETAK OTOMATIS'),
                    _autoPrintCard(),
                    const SizedBox(height: 18),
                    _label('LOGO NOTA'),
                    _logoCard(),
                    const SizedBox(height: 18),
                    _label('BRANDING'),
                    _tenantNameRow(),
                    const SizedBox(height: 10),
                    _wordmarkRow(),
                    const SizedBox(height: 10),
                    _field('Judul nota', _title, hint: 'Struk Bookinaja', onChanged: _touch,
                        show: _s.showTitle, onToggle: (v) => setState(() => _s = _s.copyWith(showTitle: v))),
                    const SizedBox(height: 10),
                    _field('Subjudul', _subtitle, hint: 'Bukti transaksi resmi', onChanged: _touch,
                        show: _s.showSubtitle, onToggle: (v) => setState(() => _s = _s.copyWith(showSubtitle: v))),
                    const SizedBox(height: 10),
                    _field('Alamat', _address,
                        hint: 'Alamat yang tampil di struk', maxLines: 3, onChanged: _touch,
                        show: _s.showAddress, onToggle: (v) => setState(() => _s = _s.copyWith(showAddress: v))),
                    const SizedBox(height: 10),
                    _field('Footer', _footer, hint: 'Terima kasih sudah berkunjung', maxLines: 4, onChanged: _touch,
                        show: _s.showFooter, onToggle: (v) => setState(() => _s = _s.copyWith(showFooter: v))),
                    const SizedBox(height: 10),
                    _field('Teks WhatsApp', _waText,
                        hint: 'Pesan pengiring saat struk dikirim via WhatsApp', maxLines: 3, onChanged: _touch),
                    const SizedBox(height: 18),
                    _label('TATA LETAK'),
                    _layoutCard(),
                    const SizedBox(height: 18),
                    Row(children: [
                      _label('YANG DITAMPILKAN'),
                      const Icon(Icons.bolt_rounded, size: 13, color: BK.ink3),
                      Text('otomatis tersimpan',
                          style: BKText.micro.copyWith(fontWeight: FontWeight.w600)),
                    ]),
                    _togglesCard(),
                    const SizedBox(height: 18),
                    _label('PRINTER'),
                    _printerCard(),
                  ],
                ),
      bottomNavigationBar: _loading || _error != null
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
                          width: 18, height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
    );
  }

  void _touch() => setState(() {}); // refresh preview live

  Widget _lockedBanner() => Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.radius)),
        child: Row(children: [
          const Icon(Icons.lock_outline_rounded, size: 18, color: BK.pend),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
                'Branding nota termasuk fitur plan lanjutan. Kamu tetap bisa atur & pakai printer; perubahan branding belum bisa disimpan sampai upgrade.',
                style: BKText.hint.copyWith(color: BK.pend, height: 1.35)),
          ),
        ]),
      );

  /// Toggle auto-print — preferensi tersimpan, tampil di atas (mudah ditemukan)
  /// & tak lagi bergantung printer sudah terhubung. Berlaku begitu ada printer.
  Widget _autoPrintCard() {
    final connected = _s.printerEnabled && _s.printerStatus == 'connected';
    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          activeThumbColor: BK.accent,
          value: _s.printerAutoPrint,
          onChanged: (v) {
            setState(() => _s = _s.copyWith(printerAutoPrint: v));
            if (!_locked) _save();
          },
          secondary: Container(
            width: 44, height: 44,
            decoration: BoxDecoration(
                color: _s.printerAutoPrint ? BK.accentSoft : BK.card2,
                borderRadius: BorderRadius.circular(BK.rSm)),
            child: Icon(Icons.print_rounded,
                color: _s.printerAutoPrint ? BK.accent : BK.ink3),
          ),
          title: const Text('Auto-print saat lunas', style: BKText.t145),
          subtitle: const Text('Cetak struk otomatis setelah pembayaran lunas.',
              style: BKText.smallN),
        ),
        if (_s.printerAutoPrint && !connected) ...[
          const SizedBox(height: 4),
          Row(children: [
            const Icon(Icons.info_outline_rounded, size: 15, color: BK.pend),
            const SizedBox(width: 8),
            Expanded(
              child: Text('Aktif setelah printer terhubung (atur di bawah).',
                  style: BKText.smallN.copyWith(color: BK.pend)),
            ),
          ]),
        ],
      ]),
    );
  }

  Widget _printerCard() {
    final connected = _s.printerEnabled && _s.printerStatus == 'connected';
    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            width: 44, height: 44,
            decoration: BoxDecoration(
                color: connected ? BK.liveSoft : BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Icon(Icons.print_rounded, color: connected ? BK.live : BK.ink3),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(connected ? 'Printer terhubung' : 'Printer thermal',
                  style: BKText.t145),
              const SizedBox(height: 2),
              Text(
                connected
                    ? (_s.printerName.isEmpty ? 'Siap mencetak' : _s.printerName)
                    : 'Hubungkan printer Bluetooth untuk cetak struk.',
                style: BKText.hintN,
              ),
            ]),
          ),
          if (connected) Pill.live('Aktif') else Pill.mut('Nonaktif'),
        ]),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                  foregroundColor: BK.accent,
                  side: const BorderSide(color: BK.line),
                  padding: const EdgeInsets.symmetric(vertical: 11)),
              onPressed: _connecting ? null : _connectPrinter,
              icon: _connecting
                  ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.bluetooth_rounded, size: 17),
              label: Text(connected ? 'Ganti' : 'Hubungkan'),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: FilledButton.icon(
              style: FilledButton.styleFrom(
                  backgroundColor: connected ? BK.accent : BK.ink3,
                  padding: const EdgeInsets.symmetric(vertical: 11)),
              onPressed: connected && !_printing ? _printTest : null,
              icon: _printing
                  ? const SizedBox(
                      width: 15, height: 15,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.receipt_long_rounded, size: 17),
              label: const Text('Cetak tes'),
            ),
          ),
        ]),
        if (connected) ...[
          const SizedBox(height: 6),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero),
            onPressed: _disconnectPrinter,
            icon: const Icon(Icons.link_off_rounded, size: 16),
            label: const Text('Putuskan printer'),
          ),
        ],
      ]),
    );
  }

  /// Toggle manusiawi yang menggantikan editor template mentah. Setiap ubahan
  /// langsung memperbarui preview & template yang akan dikirim ke backend.
  Widget _togglesCard() {
    // Mode kasir-saja: DP & add-on adalah konsep booking → sembunyikan agar
    // tak membingungkan (tak berpengaruh ke struk kasir).
    final rows = <Widget>[
      _toggleRow(
        icon: Icons.badge_outlined,
        title: 'Nama kasir',
        subtitle: 'Tampilkan siapa yang melayani transaksi.',
        value: _s.showCashier,
        onChanged: (v) => _onToggle(_s.copyWith(showCashier: v)),
      ),
      if (!_posOnly)
        _toggleRow(
          icon: Icons.account_balance_wallet_outlined,
          title: 'Rincian DP & sisa',
          subtitle: 'Baris DP, sudah dibayar, dan sisa tagihan.',
          value: _s.showDeposit,
          onChanged: (v) => _onToggle(_s.copyWith(showDeposit: v)),
        ),
      if (!_posOnly)
        _toggleRow(
          icon: Icons.add_shopping_cart_outlined,
          title: 'Detail add-on',
          subtitle: 'Rincian item tambahan (mis. sewa bola).',
          value: _s.showAddons,
          onChanged: (v) => _onToggle(_s.copyWith(showAddons: v)),
        ),
      _toggleRow(
        icon: Icons.payments_outlined,
        title: 'Metode & status bayar',
        subtitle: 'Baris metode pembayaran dan status lunas.',
        value: _s.showPayment,
        onChanged: (v) => _onToggle(_s.copyWith(showPayment: v)),
      ),
    ];
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: Column(children: [
        for (int i = 0; i < rows.length; i++) ...[
          if (i > 0) _divider(),
          rows[i],
        ],
      ]),
    );
  }

  /// Terapkan perubahan toggle langsung ke UI lalu simpan senyap.
  void _onToggle(ReceiptSettings next) {
    setState(() => _s = next);
    _autoSaveToggle();
  }

  Widget _divider() => const Divider(height: 1, thickness: 1, color: BK.line, indent: 12, endIndent: 12);

  Widget _toggleRow({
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
      title: Text(title,
          style: BKText.bodyStrong),
      subtitle: Text(subtitle, style: BKText.smallN),
    );
  }

  // --- Logo nota ---
  // Lebar/tinggi maksimum logo struk (piksel). 360px ≈ hampir lebar penuh 58mm
  // (384px @203dpi) — cukup besar & tajam tanpa menyentuh tepi kertas.
  static const _kLogoMaxW = 360;
  static const _kLogoMaxH = 240;

  Future<void> _pickLogo() async {
    try {
      final x = await _picker.pickImage(source: ImageSource.gallery, maxWidth: 1200);
      if (x == null) return;
      setState(() => _uploadingLogo = true);
      // Proses saat upload: flatten ke putih (buang transparansi yang jadi blok
      // hitam di thermal), grayscale, kecilkan, lalu threshold ke hitam-putih
      // murni. Yang tersimpan sudah siap cetak → preview & print konsisten.
      final bwPath = await _prepareLogo(x.path);
      final url = await _repo.uploadImage(bwPath);
      if (!mounted) return;
      setState(() {
        _s = _s.copyWith(logoUrl: url);
        _uploadingLogo = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _uploadingLogo = false);
      BkToast.error(context, 'Gagal mengunggah logo', subtitle: '$e');
    }
  }

  /// Ubah file gambar [srcPath] menjadi logo hitam-putih siap cetak thermal,
  /// tulis ke file PNG sementara, dan kembalikan path-nya.
  Future<String> _prepareLogo(String srcPath) async {
    final bytes = await File(srcPath).readAsBytes();
    final decoded = img.decodeImage(bytes);
    if (decoded == null) throw Exception('Format gambar tidak didukung');
    final bw = toThermalLogo(decoded, maxW: _kLogoMaxW, maxH: _kLogoMaxH);
    final out = File('${Directory.systemTemp.path}/receipt_logo_${DateTime.now().millisecondsSinceEpoch}.png');
    await out.writeAsBytes(img.encodePng(bw));
    return out.path;
  }

  Widget _logoCard() {
    final hasLogo = _s.logoUrl.isNotEmpty;
    return BKCard(
      child: Row(children: [
        Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            color: BK.card2,
            borderRadius: BorderRadius.circular(BK.r10),
            border: Border.all(color: BK.line),
            image: (!_uploadingLogo && hasLogo)
                ? DecorationImage(image: NetworkImage(_s.logoUrl), fit: BoxFit.contain)
                : null,
          ),
          child: _uploadingLogo
              ? const Center(child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)))
              : (hasLogo ? null : const Icon(Icons.image_outlined, color: BK.ink3)),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Logo di struk',
                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text('Otomatis dicetak hitam-putih agar tajam di printer thermal.',
                style: BKText.hintN.copyWith(height: 1.3)),
            const SizedBox(height: 8),
            Row(children: [
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                    foregroundColor: BK.accent,
                    side: const BorderSide(color: BK.line),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                onPressed: _uploadingLogo ? null : _pickLogo,
                icon: const Icon(Icons.upload_rounded, size: 16),
                label: Text(hasLogo ? 'Ganti' : 'Unggah', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
              ),
              if (hasLogo) ...[
                const SizedBox(width: 8),
                TextButton.icon(
                  style: TextButton.styleFrom(foregroundColor: BK.crit, padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8)),
                  onPressed: _uploadingLogo ? null : () => setState(() => _s = _s.copyWith(logoUrl: '')),
                  icon: const Icon(Icons.delete_outline_rounded, size: 16),
                  label: Text('Hapus', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
                ),
              ],
            ]),
          ]),
        ),
      ]),
    );
  }

  // --- Tata letak: ukuran kertas + perataan blok ---
  Widget _layoutCard() {
    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Ukuran kertas', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        _segment<String>(
          value: _s.paperSize,
          options: const [('58', '58 mm'), ('80', '80 mm')],
          onChanged: (v) => setState(() => _s = _s.copyWith(paperSize: v)),
        ),
        const SizedBox(height: 16),
        Text('Perataan header', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 2),
        const Text('Logo, judul, subjudul & alamat.', style: BKText.smallN),
        const SizedBox(height: 8),
        _segment<String>(
          value: _s.headerAlign,
          options: const [('left', 'Kiri'), ('center', 'Tengah'), ('right', 'Kanan')],
          onChanged: (v) => setState(() => _s = _s.copyWith(headerAlign: v)),
        ),
        const SizedBox(height: 16),
        Text('Perataan footer', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        _segment<String>(
          value: _s.footerAlign,
          options: const [('left', 'Kiri'), ('center', 'Tengah'), ('right', 'Kanan')],
          onChanged: (v) => setState(() => _s = _s.copyWith(footerAlign: v)),
        ),
        const SizedBox(height: 6),
        Text('Rincian transaksi selalu rata kiri agar kolom angka rapi.',
            style: BKText.smallN.copyWith(height: 1.3)),
      ]),
    );
  }

  /// Segmented control ringkas untuk memilih satu dari beberapa opsi.
  Widget _segment<T>({
    required T value,
    required List<(T, String)> options,
    required ValueChanged<T> onChanged,
  }) {
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
      child: Row(children: [
        for (final o in options)
          Expanded(
            child: GestureDetector(
              onTap: () => onChanged(o.$1),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 120),
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: BoxDecoration(
                  color: value == o.$1 ? BK.accent : Colors.transparent,
                  borderRadius: BorderRadius.circular(BK.r8),
                ),
                child: Text(o.$2,
                    textAlign: TextAlign.center,
                    style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: value == o.$1 ? Colors.white : BK.ink2)),
              ),
            ),
          ),
      ]),
    );
  }

  CrossAxisAlignment _crossFor(String align) {
    switch (align) {
      case 'left':
        return CrossAxisAlignment.start;
      case 'right':
        return CrossAxisAlignment.end;
      default:
        return CrossAxisAlignment.center;
    }
  }

  TextAlign _textAlignFor(String align) {
    switch (align) {
      case 'left':
        return TextAlign.left;
      case 'right':
        return TextAlign.right;
      default:
        return TextAlign.center;
    }
  }

  /// Preview terstruktur (WYSIWYG): logo + header (mengikuti perataan), rincian
  /// monospace rata kiri, lalu footer (perataan sendiri). Lebar menyesuaikan
  /// ukuran kertas (58/80mm) agar owner paham proporsi cetak.
  Widget _preview() {
    final s = _collect();
    final width = s.paperSize == '80' ? 300.0 : 220.0;
    const ink = Color(0xFF1A1A1A); // design-ok: aksen varian one-off
    final headerCross = _crossFor(s.headerAlign);
    final headerText = _textAlignFor(s.headerAlign);

    Widget dashed() => const Padding(
          padding: EdgeInsets.symmetric(vertical: 6),
          child: Text('--------------------------------',
              maxLines: 1,
              overflow: TextOverflow.clip,
              style: TextStyle(fontSize: 9, fontFamily: 'monospace', color: Color(0xFF9AA0A6))), // design-ok: aksen varian one-off
        );

    return Center(
      child: Container(
        width: width,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(BK.r6),
          border: Border.all(color: BK.line),
          boxShadow: [
            BoxShadow(color: Colors.black.withValues(alpha: 0.06), blurRadius: 12, offset: const Offset(0, 4)),
          ],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          // Header block (mengikuti perataan).
          Column(crossAxisAlignment: headerCross, children: [
            if (s.logoUrl.isNotEmpty) ...[
              // Pratinjau grayscale meniru hasil cetak hitam-putih.
              ColorFiltered(
                colorFilter: const ColorFilter.matrix(<double>[
                  0.2126, 0.7152, 0.0722, 0, 0,
                  0.2126, 0.7152, 0.0722, 0, 0,
                  0.2126, 0.7152, 0.0722, 0, 0,
                  0, 0, 0, 1, 0,
                ]),
                child: Image.network(_s.logoUrl, height: 72, fit: BoxFit.contain,
                    errorBuilder: (_, _, _) => const SizedBox.shrink()),
              ),
              const SizedBox(height: 6),
            ],
            if (s.showTenantName && s.tenantName.trim().isNotEmpty)
              Text(s.tenantName.trim(), textAlign: headerText,
                  style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w900, color: ink)),
            if (s.showTitle && s.title.isNotEmpty)
              Text(s.title, textAlign: headerText,
                  style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w900, color: ink)),
            if (s.showSubtitle && s.subtitle.isNotEmpty)
              Text(s.subtitle, textAlign: headerText,
                  style: const TextStyle(fontSize: 10, color: ink)),
            if (s.showAddress && s.address.isNotEmpty)
              Text(s.address, textAlign: headerText,
                  style: const TextStyle(fontSize: 9.5, color: ink, height: 1.3)),
          ]),
          dashed(),
          // Body rincian (selalu kiri, monospace). Gaya menyesuaikan mode.
          Text(s.renderBody(posOnly: _posOnly),
              style: const TextStyle(fontSize: 9.5, fontFamily: 'monospace', color: ink, height: 1.5)),
          if (s.showFooter && s.footer.isNotEmpty) ...[
            dashed(),
            Text(s.footer,
                textAlign: _textAlignFor(s.footerAlign),
                style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: ink, height: 1.3)),
          ],
          if (!(s.hideWordmark && _isPro)) ...[
            const SizedBox(height: 10),
            const Center(
              child: Text(ReceiptSettings.wordmark,
                  style: TextStyle(fontSize: 8.5, color: Color(0xFF9AA0A6))), // design-ok: nota selalu putih
            ),
          ],
        ]),
      ),
    );
  }

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8, left: 2),
        child: Text(t,
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );

  /// Paket Pro boleh menyembunyikan wordmark Bookinaja di bawah nota.
  bool get _isPro => context.read<AuthController>().hasFeature('advanced_receipt_branding');

  /// Toggle "Sembunyikan wordmark Bookinaja" — fitur Pro (non-Pro: gembok + upgrade).
  Widget _wordmarkRow() {
    final pro = _isPro;
    return BKCard(
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Flexible(
                child: Text('Sembunyikan wordmark Bookinaja',
                    style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
              ),
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(6)),
                child: Text('PRO', style: BKText.micro.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
              ),
            ]),
            const SizedBox(height: 3),
            Text(
              pro
                  ? 'Baris "${ReceiptSettings.wordmark}" di bawah nota.'
                  : 'Upgrade ke Pro untuk menghapus "${ReceiptSettings.wordmark}" dari nota.',
              style: BKText.hintN,
            ),
          ]),
        ),
        const SizedBox(width: 8),
        if (pro)
          Switch(
            value: _s.hideWordmark,
            activeThumbColor: BK.accent,
            onChanged: (v) {
              setState(() => _s = _s.copyWith(hideWordmark: v));
              _autoSaveToggle();
            },
          )
        else
          TextButton.icon(
            onPressed: () => Navigator.of(context).push(adaptiveRoute(const SubscriptionScreen())),
            icon: const Icon(Icons.lock_outline_rounded, size: 16),
            label: const Text('Upgrade'),
          ),
      ]),
    );
  }

  /// Baris "Nama tenant" — nilai dari profil (read-only), hanya on/off. Bila
  /// nota tak punya logo, aktifkan agar nama bisnis tampil di header.
  Widget _tenantNameRow() {
    final name = _s.tenantName.trim();
    final hidden = !_s.showTenantName;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(
          child: Text('Nama tenant', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        ),
        Text(hidden ? 'Disembunyikan' : 'Tampil',
            style: BKText.micro.copyWith(fontWeight: FontWeight.w600, color: hidden ? BK.ink3 : BK.live)),
        const SizedBox(width: 4),
        Transform.scale(
          scale: 0.8,
          child: Switch(
            value: _s.showTenantName,
            activeThumbColor: BK.accent,
            materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
            onChanged: (v) => setState(() => _s = _s.copyWith(showTenantName: v)),
          ),
        ),
      ]),
      const SizedBox(height: 5),
      Opacity(
        opacity: hidden ? 0.5 : 1,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          decoration: BoxDecoration(
            color: BK.card2,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: Row(children: [
            const Icon(Icons.storefront_outlined, size: 17, color: BK.ink3),
            const SizedBox(width: 8),
            Expanded(
              child: Text(name.isEmpty ? 'Nama bisnis dari profil' : name,
                  style: BKText.bodyN.copyWith(color: name.isEmpty ? BK.ink3 : BK.ink)),
            ),
            const Icon(Icons.lock_outline_rounded, size: 15, color: BK.ink3),
          ]),
        ),
      ),
      const SizedBox(height: 4),
      Text('Diambil dari profil bisnis — ubah di Profil, di sini cukup tampil/sembunyi.',
          style: BKText.micro.copyWith(color: BK.ink3)),
    ]);
  }

  Widget _field(String label, TextEditingController controller,
      {String? hint, int maxLines = 1, VoidCallback? onChanged, bool? show, ValueChanged<bool>? onToggle}) {
    // Saat punya toggle & dimatikan, baris ini tak tampil di nota — redupkan
    // field agar jelas (teks tetap tersimpan, bisa diedit).
    final hidden = show == false;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(
          child: Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        ),
        if (show != null) ...[
          Text(hidden ? 'Disembunyikan' : 'Tampil',
              style: BKText.micro.copyWith(fontWeight: FontWeight.w600, color: hidden ? BK.ink3 : BK.live)),
          const SizedBox(width: 4),
          Transform.scale(
            scale: 0.8,
            child: Switch(
              value: show,
              activeThumbColor: BK.accent,
              materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
              onChanged: onToggle,
            ),
          ),
        ],
      ]),
      const SizedBox(height: 5),
      Opacity(
        opacity: hidden ? 0.5 : 1,
        child: TextField(
        controller: controller,
        maxLines: maxLines,
        minLines: 1,
        keyboardType: maxLines == 1 ? TextInputType.text : TextInputType.multiline,
        onChanged: onChanged == null ? null : (_) => onChanged(),
        style: BKText.bodyN.copyWith(color: BK.ink),
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: BKText.bodySmN,
          isDense: true,
          filled: true,
          fillColor: BK.card2,
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
        ),
      ),
      ),
    ]);
  }
}
