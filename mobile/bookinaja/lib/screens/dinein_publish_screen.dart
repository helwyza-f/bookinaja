import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../repositories/settings_repository.dart';
import '../state/auth_controller.dart';
import '../utils/catalog_labels.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'business_profile_hub.dart';
import 'payment_setup_wizard_screen.dart' show PaymentSetupWizardScreen;

/// Kontrol persisten "Terima pesanan dari customer" (master switch fnb_published).
///
/// ON  → tenant tampil di "Makan di tempat" & customer bisa self-order dari app,
///        scan QR meja, atau halaman web. Pesanan masuk ke lane kasir (unpaid,
///        bayar di kasir).
/// OFF → pure kasir: tak tampil ke customer & menolak SEMUA pesanan eksternal
///        (discovery, takeaway, QR meja, web). Kasir internal tetap jalan.
///
/// Menyalakan wajib lolos readiness (punya menu Ready; bukan mode booking-saja).
class DineInPublishScreen extends StatefulWidget {
  const DineInPublishScreen({super.key});

  @override
  State<DineInPublishScreen> createState() => _DineInPublishScreenState();
}

class _DineInPublishScreenState extends State<DineInPublishScreen> {
  // Istilah self-order adaptif jenis bisnis (F&B vs non-F&B seating).
  String get _cat => context.read<AuthController>().businessCategory;
  bool _loading = true;
  bool _busy = false;
  bool _published = false;
  bool _ready = false;
  List<String> _blocking = const [];
  List<String> _warnings = const [];
  // Etalase katalog (is_published): halaman publik `slug.bookinaja.com` yang
  // memuat katalog menu, TANPA menerima order online. Kanal berbeda dari
  // "Terima pesanan customer" (fnb_published) yang mengaktifkan self-order.
  bool _etalasePublished = false;
  bool _etalaseBusy = false;

  // Visibilitas section menu/produk di halaman publik (menu_public). Terpisah
  // dari etalase (is_published) & terima pesanan (fnb_published).
  bool _menuPublic = true;
  // Tampil di Jelajah Bookinaja (discover_listed). false = unlisted: halaman &
  // pesanan tetap jalan lewat link/QR, tapi tak muncul di Jelajah & Google.
  bool _discoverListed = true;
  bool _listingBusy = false;
  bool _menuBusy = false;
  // Katalog bisa ditayangkan? (semua setup wajib lengkap). Menyalakan "Terima
  // pesanan" ikut menayangkan katalog, jadi ini juga syarat untuk terima order.
  bool _canPublishEtalase = false;
  List<String> _etalaseBlocking = const [];
  // Alur bayar self-order: 'pay_first' (bayar dulu) | 'pay_later' (bayar nanti).
  String _timing = 'pay_first';
  bool _timingBusy = false;
  // Aktivasi kapabilitas self-order (opt-in, override default kategori).
  bool _selfBusy = false;
  // Pesanan bawa pulang (takeaway_enabled). null = belum termuat.
  bool? _takeawayEnabled;
  bool _takeawayBusy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = context.read<SettingsRepository>();
    try {
      final r = await repo.dineInReadiness();
      // Status etalase + kelengkapan setup wajib dari ringkasan onboarding.
      // Syarat wajib yang belum lengkap ditampilkan PROAKTIF (tak menunggu
      // gagal publish) → user tahu duluan sebelum menekan toggle.
      bool etalase = false;
      bool canPublish = false;
      List<String> etalaseBlock = const [];
      try {
        final o = await repo.getOnboardingProgress();
        etalase = o['is_published'] == true;
        canPublish = o['can_publish'] == true;
        final steps = (o['steps'] is List) ? (o['steps'] as List) : const [];
        etalaseBlock = [
          for (final s in steps)
            if (s is Map && s['required'] == true && s['complete'] != true)
              '${s['id']}',
        ];
      } catch (_) {}
      String timing = 'pay_first';
      try {
        timing = await repo.getSelfOrderTiming();
      } catch (_) {}
      bool menuPublic = true;
      bool listed = true;
      try {
        final p = await repo.getProfile();
        menuPublic = p['menu_public'] != false;
        listed = p['discover_listed'] != false;
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _published = r['published'] == true;
        _menuPublic = menuPublic;
        _discoverListed = listed;
        _ready = r['ready'] == true;
        _blocking = (r['blocking'] as List?)?.map((e) => '$e').toList() ?? const [];
        _warnings = (r['warnings'] as List?)?.map((e) => '$e').toList() ?? const [];
        _takeawayEnabled = r['takeaway_enabled'] is bool ? r['takeaway_enabled'] as bool : null;
        _etalasePublished = etalase;
        _canPublishEtalase = canPublish;
        _etalaseBlocking = etalaseBlock;
        _timing = timing == 'pay_later' ? 'pay_later' : 'pay_first';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      BkToast.error(context, 'Gagal memuat status', subtitle: '$e');
    }
  }

  Future<void> _toggleEtalase(bool value) async {
    if (_etalaseBusy) return;
    setState(() => _etalaseBusy = true);
    final repo = context.read<SettingsRepository>();
    try {
      if (value) {
        await repo.publishTenant();
      } else {
        await repo.unpublishTenant();
      }
      if (mounted) setState(() => _etalaseBlocking = const []);
      await _load();
      if (!mounted) return;
      BkToast.success(
        context,
        value ? 'Halaman katalog tayang' : 'Halaman katalog disembunyikan',
      );
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _etalaseBlocking = e.blocking);
        BkToast.error(context, 'Belum bisa ditayangkan', subtitle: e.message);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _etalaseBusy = false);
    }
  }

  Future<void> _toggleListed(bool value) async {
    if (_listingBusy) return;
    setState(() {
      _listingBusy = true;
      _discoverListed = value; // optimistik
    });
    final repo = context.read<SettingsRepository>();
    try {
      await repo.setDiscoverListed(value);
      if (!mounted) return;
      BkToast.success(context, value ? 'Tampil di Jelajah Bookinaja' : 'Disembunyikan dari Jelajah',
          subtitle: value ? null : 'Link & QR tetap aktif untuk dibagikan.');
    } catch (e) {
      if (mounted) {
        setState(() => _discoverListed = !value);
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _listingBusy = false);
    }
  }

  Future<void> _toggleMenuPublic(bool value) async {
    if (_menuBusy) return;
    setState(() {
      _menuBusy = true;
      _menuPublic = value; // optimistik
    });
    final repo = context.read<SettingsRepository>();
    try {
      await repo.setMenuPublic(value);
      if (!mounted) return;
      BkToast.success(
        context,
        value ? 'Menu tampil di halaman publik' : 'Menu disembunyikan dari publik',
      );
    } catch (e) {
      if (mounted) {
        setState(() => _menuPublic = !value);
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _menuBusy = false);
    }
  }

  // Label ramah untuk id langkah yang memblokir publikasi halaman katalog.
  String _etalaseBlockLabel(String code) {
    switch (code) {
      case 'identity':
        return 'Lengkapi identitas bisnis: nama + kontak (mis. nomor WhatsApp).';
      case 'category':
        return 'Pilih kategori bisnis.';
      case 'location':
        return 'Isi alamat + titik lokasi di peta.';
      case 'visual':
        return 'Unggah visual: logo/banner bisnis.';
      case 'kasir_products':
        return 'Tambahkan minimal 1 menu/produk di Menu.';
      default:
        return code;
    }
  }

  Future<void> _setTiming(String value) async {
    if (_timingBusy || value == _timing) return;
    final prev = _timing;
    setState(() {
      _timing = value;
      _timingBusy = true;
    });
    try {
      await context.read<SettingsRepository>().setSelfOrderTiming(value);
      if (!mounted) return;
      BkToast.success(
        context,
        value == 'pay_first' ? 'Customer bayar saat memesan' : 'Customer bisa bayar belakangan',
      );
      // Syarat pembayaran berubah menurut timing (pay_first butuh metode ONLINE),
      // jadi muat ulang readiness agar konteksnya langsung tercermin di kartu alasan.
      await _load();
    } catch (e) {
      if (mounted) {
        setState(() => _timing = prev);
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _timingBusy = false);
    }
  }

  Future<void> _toggle(bool value) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await context.read<SettingsRepository>().setFnbPublished(value);
      await _load();
      if (!mounted) return;
      BkToast.success(
        context,
        value ? 'Sekarang menerima pesanan customer' : 'Kembali ke mode pure kasir',
      );
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, 'Belum bisa diaktifkan', subtitle: e.message);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _blockLabel(String code) {
    switch (code) {
      case 'app_mode':
        return 'Mode aplikasi "booking-saja" tak menjual menu. Ubah ke kasir atau hibrida dulu.';
      case 'menu':
        return 'Tandai minimal 1 menu berstatus "Ready" di Menu.';
      case 'payment':
        return 'Aktifkan minimal 1 metode pembayaran di Pengaturan Pembayaran.';
      case 'payment_online':
        return 'Karena "Bayar penuh di depan", aktifkan metode bayar ONLINE '
            '(gateway, QRIS statis, atau transfer) agar customer bisa bayar dari HP. '
            'Cash saja belum cukup, atau ganti ke "Bayar nanti".';
      default:
        return code;
    }
  }

  String _warnLabel(String code) {
    switch (code) {
      case 'tables':
        return _takeawayEnabled == false
            ? 'Belum ada ${selfOrderSpot(_cat)} aktif dan bawa pulang dimatikan. Tambahkan ${selfOrderSpot(_cat)} agar pelanggan bisa memesan lewat QR.'
            : 'Belum ada ${selfOrderSpot(_cat)} aktif. Tambahkan ${selfOrderSpot(_cat)} agar pelanggan bisa memesan lewat QR.';
      default:
        return code;
    }
  }

  /// Buka hub Profil Bisnis (tempat melengkapi identitas, kategori, lokasi,
  /// branding) lalu muat ulang status saat kembali.
  // Buka wizard setup pembayaran (aktifkan metode online) lalu muat ulang status.
  Future<void> _openPaymentSetup() async {
    await Navigator.of(context).push(adaptiveRoute(const PaymentSetupWizardScreen()));
    if (!mounted) return;
    await _load();
  }

  Future<void> _openProfilBisnis() async {
    await Navigator.of(context).push(adaptiveRoute(const BusinessProfileHubScreen()));
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final selfOrderOn = auth.offersSelfOrder;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Halaman & pesanan online',
            style: BKText.title),
      ),
      body: _loading
          ? const BKSettingsSkeleton()
          // Etalase katalog (is_published) & visibilitas menu/produk (menu_public)
          // SELALU tampil - beda konteks dari self-order (storefront read-only vs
          // terima pesanan online). Hanya kontrol self-order (Terima pesanan,
          // timing, meja) yang muncul saat self-order aktif.
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              children: [
                // Urutan: dari "ditemukan" (halaman & menu publik) ke "transaksi"
                // (self-order kapabilitas → terima pesanan live).
                _etalaseCard(),
                if (_etalaseBlocking.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  _reasonsCard(
                    icon: Icons.error_outline,
                    color: BK.crit,
                    title: 'Lengkapi dulu untuk tayangkan katalog',
                    items: _etalaseBlocking.map(_etalaseBlockLabel).toList(),
                    ctaLabel: 'Buka Profil Bisnis',
                    onCta: _openProfilBisnis,
                  ),
                ],
                const SizedBox(height: 14),
                _menuPublicCard(),
                const SizedBox(height: 14),
                _listingCard(),
                const SizedBox(height: 16),
                _selfOrderCard(auth),
                if (selfOrderOn) ...[
                const SizedBox(height: 16),
                _intro(),
                const SizedBox(height: 14),
                _switchCard(),
                const SizedBox(height: 14),
                _takeawayCard(),
                if (_published) ...[
                  const SizedBox(height: 14),
                  _timingCard(),
                ],
                if (!_published && !_ready && _blocking.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  _reasonsCard(
                    icon: Icons.error_outline,
                    color: BK.crit,
                    title: 'Belum bisa diaktifkan',
                    items: _blocking.map(_blockLabel).toList(),
                    // Blocker paling umum di sini = pembayaran → beri jalan pintas
                    // ke wizard setup pembayaran (aktifkan metode online).
                    ctaLabel: _blocking.any((c) => c == 'payment' || c == 'payment_online')
                        ? 'Atur metode pembayaran'
                        : null,
                    onCta: _blocking.any((c) => c == 'payment' || c == 'payment_online')
                        ? _openPaymentSetup
                        : null,
                  ),
                ],
                if (_warnings.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  _reasonsCard(
                    icon: Icons.info_outline,
                    color: BK.pend,
                    title: 'Perlu diperhatikan',
                    items: _warnings.map(_warnLabel).toList(),
                  ),
                ],
                ],
              ],
            ),
    );
  }

  Future<void> _toggleSelfOrder(AuthController auth, bool value) async {
    if (_selfBusy) return;
    setState(() => _selfBusy = true);
    try {
      // true → paksa aktif; false → paksa nonaktif. (Tak pakai null/ikut-default
      // dari UI ini agar niat owner eksplisit & jelas.)
      await auth.setSelfOrderEnabled(value);
      if (!mounted) return;
      BkToast.success(context, value ? 'Self-order diaktifkan' : 'Self-order dimatikan');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _selfBusy = false);
    }
  }

  // Kartu aktivasi self-order (opt-in). Default dari kategori, tapi bisa
  // di-override: bengkel/retail yg mau pesan online bisa nyalakan; F&B bisa
  // matikan. Lihat EffectiveSelfOrder di backend.
  Widget _selfOrderCard(AuthController auth) {
    final on = auth.offersSelfOrder;
    final isDefaultCat = offersSelfOrder(_cat); // apakah kategori memang default self-order
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: on ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwitchListTile(
          value: on,
          onChanged: _selfBusy ? null : (v) => _toggleSelfOrder(auth, v),
          activeThumbColor: BK.accent,
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          title: const Text('Layani pesan online (self-order)', style: BKText.t145),
          subtitle: Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              _selfBusy
                  ? 'Menyimpan…'
                  : on
                      ? 'Bisnismu melayani pesan-sendiri lewat scan QR ${selfOrderSpot(_cat)} atau halaman web. Toko/bengkel yang cuma pakai kasir: matikan, bagian pesanan di bawah disembunyikan.'
                      : isDefaultCat
                          ? 'Aktifkan agar bisnismu bisa melayani pesan-sendiri (scan QR atau web).'
                          : 'Default-nya katalog saja (POS kasir). Aktifkan kalau mau melayani pesan online, mis. jual makanan/minuman sambil menunggu.',
              style: BKText.captionN.copyWith(height: 1.4),
            ),
          ),
        ),
      ]),
    );
  }

  Widget _intro() => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: BK.line),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Kendali penuh pintu pesanan',
              style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
          SizedBox(height: 6),
          Text(
            'Aktif: bisnismu tampil di "${dineInChannelLabel(_cat)}" dan customer bisa memesan sendiri lewat scan QR ${selfOrderSpot(_cat)} atau halaman web. Pesanan masuk ke kasir untuk dibayar.\n\n'
            'Nonaktif: mode pure kasir, tak tampil ke customer dan semua pesanan dari luar ditolak. Kasir internalmu tetap jalan seperti biasa.',
            style: TextStyle(fontSize: 12.8, color: BK.ink2, height: 1.5),
          ),
        ]),
      );

  // Kartu etalase katalog (is_published) - halaman publik berisi katalog menu
  // tanpa order online. Langkah dasar sebelum menerima self-order. Saat "Terima
  // pesanan customer" aktif, halaman otomatis tayang juga.
  Widget _etalaseCard() {
    final effectiveOn = _etalasePublished || _published;
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: effectiveOn ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: SwitchListTile(
        value: effectiveOn,
        // Bila order aktif, halaman sudah pasti tayang → kunci switch ini.
        // Kunci saat: sedang simpan, sudah dikunci karena terima-order aktif,
        // atau belum bisa tayang (setup wajib belum lengkap) & belum tayang.
        onChanged: (_etalaseBusy || _published || (!_etalasePublished && !_canPublishEtalase))
            ? null
            : (v) => _toggleEtalase(v),
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        title: const Text(
          'Tayangkan halaman katalog',
          style: BKText.t145,
        ),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _etalaseBusy
                ? 'Menyimpan…'
                : _published
                    ? 'Sudah tayang otomatis karena kamu menerima pesanan customer.'
                    : effectiveOn
                        ? 'Halaman katalogmu tayang di slug.bookinaja.com. Customer bisa lihat ${catalogLabels(_cat).noun} (belum bisa pesan online).'
                        : 'Tampilkan katalog ${catalogLabels(_cat).noun} di halaman publik (slug.bookinaja.com), tanpa order online.',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
        ),
      ),
    );
  }

  Widget _listingCard() {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: _discoverListed ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: SwitchListTile(
        value: _discoverListed,
        onChanged: _listingBusy ? null : (v) => _toggleListed(v),
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        title: const Text('Tampil di Jelajah Bookinaja', style: BKText.t145),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _listingBusy
                ? 'Menyimpan…'
                : _discoverListed
                    ? 'Bisnismu bisa ditemukan pelanggan baru di Jelajah Bookinaja & Google.'
                    : 'Disembunyikan dari Jelajah & Google. Pelanggan tetap bisa buka lewat link/QR yang kamu bagikan (IG, WA).',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
        ),
      ),
    );
  }

  Widget _menuPublicCard() {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: _menuPublic ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: SwitchListTile(
        value: _menuPublic,
        onChanged: _menuBusy ? null : (v) => _toggleMenuPublic(v),
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        title: const Text('Tampilkan menu/produk ke publik', style: BKText.t145),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _menuBusy
                ? 'Menyimpan…'
                : _menuPublic
                    ? 'Menu/produk tampil di halaman publik. Matikan bila ingin dijual di kasir saja (tak muncul ke customer).'
                    : 'Menu/produk disembunyikan dari halaman publik, tetap bisa dijual di kasir.',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
        ),
      ),
    );
  }

  Widget _switchCard() {
    // Menyalakan "Terima pesanan" ikut menayangkan katalog → butuh setup wajib
    // lengkap (_canPublishEtalase), bukan cuma menu+mode (_ready). Tanpa ini,
    // toggle bisa nyala walau katalog "belum bisa ditayangkan" (bypass).
    final canEnable = _published || (_ready && _canPublishEtalase);
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: _published ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: SwitchListTile(
        value: _published,
        onChanged: (_busy || (!canEnable)) ? null : (v) => _toggle(v),
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        title: Text(
          _published ? 'Menerima pesanan customer' : 'Terima pesanan dari customer',
          style: BKText.t145,
        ),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _busy
                ? 'Menyimpan…'
                : _published
                    ? 'Buka: customer bisa memesan dan bisnismu muncul di Jelajah. Matikan untuk tutup pesanan.'
                    : canEnable
                        ? 'Buka terima pesanan sekarang, bisnismu juga muncul di Jelajah.'
                        : 'Lengkapi syarat di bawah dulu untuk bisa membuka.',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
        ),
      ),
    );
  }

  Future<void> _toggleTakeaway(bool value) async {
    if (_takeawayBusy) return;
    setState(() => _takeawayBusy = true);
    try {
      await context.read<SettingsRepository>().setTakeawayEnabled(value);
      if (!mounted) return;
      setState(() => _takeawayEnabled = value);
      BkToast.success(context, value ? 'Pesanan bawa pulang diaktifkan' : 'Pesanan bawa pulang dimatikan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _takeawayBusy = false);
    }
  }

  // Pesanan bawa pulang (tanpa meja) dari halaman publik. Mirror web
  // settings/terima-pesanan.
  Widget _takeawayCard() {
    final on = _takeawayEnabled == true;
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: on ? BK.accent.withValues(alpha: 0.5) : BK.line),
      ),
      child: SwitchListTile(
        value: on,
        onChanged: (_takeawayBusy || _takeawayEnabled == null) ? null : _toggleTakeaway,
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        title: const Text('Terima pesanan bawa pulang', style: BKText.t145),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _takeawayBusy
                ? 'Menyimpan…'
                : 'Izinkan pengunjung checkout dari halaman publik saat pesanan online aktif. '
                    'Matikan agar menu publik menjadi katalog dan pelanggan di tempat memesan lewat QR ${selfOrderSpot(_cat)}.',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
        ),
      ),
    );
  }

  // Pemilih alur bayar self-order: bayar dulu vs bayar nanti. Terpisah dari
  // status penyiapan - order tetap "selesai" hanya saat Lunas DAN Siap.
  Widget _timingCard() => Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: BK.line),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Alur pembayaran pesanan',
              style: BKText.t145),
          const SizedBox(height: 4),
          Text(
            _timingBusy ? 'Menyimpan…' : 'Kapan customer membayar pesanan self-order.',
            style: BKText.captionN.copyWith(height: 1.4),
          ),
          const SizedBox(height: 12),
          _timingOption(
            value: 'pay_first',
            title: 'Bayar penuh di depan',
            desc: 'Customer diarahkan membayar saat memesan. Cocok untuk takeaway / antrean ramai.',
          ),
          const SizedBox(height: 8),
          _timingOption(
            value: 'pay_later',
            title: 'Bayar nanti',
            desc: 'Customer pesan dulu, bayar belakangan (mis. sebelum pulang). Cocok untuk suasana santai.',
          ),
        ]),
      );

  Widget _timingOption({required String value, required String title, required String desc}) {
    final on = _timing == value;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rSm),
      onTap: _timingBusy ? null : () => _setTiming(value),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: on ? BK.accent.withValues(alpha: 0.06) : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent.withValues(alpha: 0.6) : BK.line),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 20, color: on ? BK.accent : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              Text(desc, style: BKText.captionN.copyWith(color: BK.ink2, height: 1.4)),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _reasonsCard({
    required IconData icon,
    required Color color,
    required String title,
    required List<String> items,
    String? ctaLabel,
    VoidCallback? onCta,
  }) =>
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: color.withValues(alpha: 0.3)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(
              child: Text(title,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: color)),
            ),
          ]),
          const SizedBox(height: 8),
          for (final it in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('•  ', style: TextStyle(fontSize: 12.8, color: BK.ink2)),
                Expanded(child: Text(it, style: const TextStyle(fontSize: 12.8, color: BK.ink2, height: 1.4))),
              ]),
            ),
          if (ctaLabel != null && onCta != null) ...[
            const SizedBox(height: 12),
            // Tombol jelas (bukan link samar) - accent solid biar menonjol di
            // atas kartu peringatan & terbaca sebagai aksi utama.
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: onCta,
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                  ),
                ),
                icon: const Icon(Icons.arrow_forward_rounded, size: 18),
                label: Text(ctaLabel,
                    style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
          ],
        ]),
      );
}
