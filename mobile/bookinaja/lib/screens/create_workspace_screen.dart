import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../state/auth_controller.dart';
import '../ui/auth_kit.dart';
import '../ui/toast.dart';
import '../data/pending_referral.dart';
import '../repositories/billing_repository.dart';
import '../repositories/customers_repository.dart';
import '../widgets/adaptive_page.dart';
import 'account_phone_screen.dart';

/// Buat workspace baru - wizard 2 langkah:
///   1. Nama bisnis (+ preview slug live)
///   2. Mode aplikasi (reservasi/kasir/keduanya)
/// Slug, kategori, dan sisa detail dilengkapi belakangan lewat Setup Bisnis
/// (gerbang publikasi). Setelah sukses, workspace langsung dipilih dan masuk
/// dashboard.
class CreateWorkspaceScreen extends StatefulWidget {
  const CreateWorkspaceScreen({super.key});
  @override
  State<CreateWorkspaceScreen> createState() => _CreateWorkspaceScreenState();
}

class _CreateWorkspaceScreenState extends State<CreateWorkspaceScreen> {
  // Mode Aplikasi awal - menentukan apakah workspace jalan booking, kasir, atau
  // keduanya. Nilai ini dikirim ke backend & dipakai untuk menyesuaikan setup +
  // onboarding. Sama dengan opsi di AppModeSettingsScreen; bisa diubah nanti.
  static const _modes = [
    (
      value: 'booking_pos',
      label: 'Booking + Kasir',
      desc: 'Pelanggan booking jam/tempat, kamu juga jual makanan, minuman, atau produk. Contoh: rental PS, futsal, billiard.',
      icon: Icons.dashboard_customize_rounded,
    ),
    (
      value: 'booking_only',
      label: 'Booking saja',
      desc: 'Pelanggan pilih jadwal lalu bayar. Contoh: studio foto, coworking, ruang meeting.',
      icon: Icons.event_available_rounded,
    ),
    (
      value: 'pos_only',
      label: 'Kasir saja',
      desc: 'Catat pesanan & pembayaran tanpa jadwal. Contoh: cafe, resto, warung.',
      icon: Icons.point_of_sale_rounded,
    ),
  ];

  static const _totalSteps = 2;

  // Bidang Usaha - kategori kanonik (sama dgn business_identity). Dipilih saat
  // buat workspace: menyetel mode & langkah setup, jadi berguna diketahui awal.
  // Dikirim sbg business_category ke backend (CreateWorkspaceReq sudah menerima).
  static const _categories = [
    (value: 'cafe', label: 'Cafe & Coffee'),
    (value: 'restaurant', label: 'Restoran'),
    (value: 'rumah_makan', label: 'Rumah Makan / Warung'),
    (value: 'fast_food', label: 'Cepat Saji'),
    (value: 'bakery', label: 'Bakery & Dessert'),
    (value: 'kedai_minuman', label: 'Kedai Minuman / Boba'),
    (value: 'catering', label: 'Katering'),
    (value: 'warung_kopi', label: 'Warung Kopi / Angkringan'),
    (value: 'food_truck', label: 'Food Truck'),
    (value: 'sport_center', label: 'Olahraga & Lapangan'),
    (value: 'gaming_hub', label: 'Gaming & Rental'),
    (value: 'creative_space', label: 'Studio Kreatif'),
    (value: 'social_space', label: 'Ruang Sosial'),
  ];

  final _name = TextEditingController();
  final _slugCtrl = TextEditingController();
  final _page = PageController();
  int _step = 0; // 0 = nama+alamat+kode undangan, 1 = bidang usaha+mode (paritas web)
  String _mode = 'booking_pos';
  bool _modeTouched = false; // owner memilih mode sendiri → saran kategori berhenti

  // Saran mode per bidang usaha (mirror web business-form `categories.mode`).
  static const _categoryMode = {
    'gaming_hub': 'booking_pos',
    'creative_space': 'booking_only',
    'sport_center': 'booking_pos',
    'social_space': 'booking_only',
    'cafe': 'pos_only',
    'restaurant': 'pos_only',
    'rumah_makan': 'pos_only',
    'fast_food': 'pos_only',
    'bakery': 'pos_only',
    'kedai_minuman': 'pos_only',
    'catering': 'pos_only',
    'warung_kopi': 'pos_only',
    'food_truck': 'pos_only',
  };
  String _category = ''; // Bidang Usaha terpilih (kanonik)
  bool _customCategory = false; // true = pakai input "Lainnya"
  final _customCat = TextEditingController();
  // Kode undangan (referral v2) - opsional, divalidasi backend saat dibuat.
  final _refCtrl = TextEditingController();
  bool _refRevealed = false;
  // Cek kode undangan live (paritas web): idle | checking | valid | invalid.
  String _refStatus = 'idle';
  String _refInfo = '';
  Timer? _refDebounce;
  // Nomor yang dihubungi pelanggan (paritas web): '' | owner | other. Sengaja
  // tanpa pilihan awal agar nomor pribadi owner tak jadi publik tanpa disadari.
  String _waChoice = '';
  final _waCtrl = TextEditingController();
  final _waFocus = FocusNode();
  final _waNoteKey = GlobalKey();
  String _waStatus = 'idle'; // idle | validating | valid | invalid (peringatan saja)
  Timer? _waDebounce;
  bool _busy = false;
  String? _error;

  // Alamat (slug) disembunyikan default - auto dari nama. Owner bisa buka lewat
  // "Ubah alamat" untuk set manual (di situ live-check berlaku). Backend
  // auto-suffix bila slug auto bentrok, jadi tak perlu blokir saat tersembunyi.
  bool _slugRevealed = false;

  // Live-check alamat (slug)
  bool _slugEdited = false; // true bila user mengedit slug manual
  bool _slugChecking = false;
  bool _slugUnknown = false; // endpoint tak tersedia/offline → fail-open
  SlugCheck? _slugResult;
  Timer? _slugDebounce;

  @override
  void initState() {
    super.initState();
    _name.addListener(_onNameChanged);
    _loadPendingReferral();
    // ignore: discarded_futures
    _ensureOwnerPhone();
  }

  /// Nomor owner belum diketahui → cek server. Bila memang kosong, build()
  /// menampilkan layar isian nomor sebelum form ini.
  bool _checkingPhone = false;
  Future<void> _ensureOwnerPhone() async {
    final auth = context.read<AuthController>();
    if (auth.needsPhone || (auth.account?.phone.trim().isNotEmpty ?? false)) return;
    _checkingPhone = true;
    await auth.loadAccountPhone();
    if (mounted) setState(() => _checkingPhone = false);
  }

  @override
  void dispose() {
    _slugDebounce?.cancel();
    _refDebounce?.cancel();
    _waDebounce?.cancel();
    _waCtrl.dispose();
    _waFocus.dispose();
    _name.dispose();
    _slugCtrl.dispose();
    _customCat.dispose();
    _refCtrl.dispose();
    _page.dispose();
    super.dispose();
  }

  void _onNameChanged() {
    // Sinkron slug dari nama selama user belum mengedit slug manual.
    if (!_slugEdited) {
      final derived = _slugify(_name.text);
      if (_slugCtrl.text != derived) {
        _slugCtrl.text = derived;
        _scheduleSlugCheck();
      }
    }
    setState(() {});
  }

  void _onSlugChanged(String v) {
    _slugEdited = true;
    _scheduleSlugCheck();
    setState(() {});
  }

  String _slugify(String v) => v
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9\s-]'), '')
      .trim()
      .replaceAll(RegExp(r'[\s-]+'), '-');

  void _scheduleSlugCheck() {
    _slugDebounce?.cancel();
    final slug = _slugCtrl.text.trim();
    setState(() {
      _slugResult = null;
      _slugUnknown = false;
      _slugChecking = slug.length >= 3;
    });
    if (slug.length < 3) {
      setState(() => _slugChecking = false);
      return;
    }
    _slugDebounce = Timer(const Duration(milliseconds: 450), () async {
      try {
        final res = await context.read<AuthController>().checkWorkspaceSlug(slug);
        if (!mounted || res.slug != _slugify(_slugCtrl.text.trim())) return;
        setState(() {
          _slugResult = res;
          _slugChecking = false;
        });
      } catch (_) {
        // Endpoint belum ada / offline → fail-open: izinkan lanjut, backend
        // tetap memvalidasi slug saat create.
        if (mounted) {
          setState(() {
            _slugUnknown = true;
            _slugChecking = false;
          });
        }
      }
    });
  }

  void _useSuggestion(String s) {
    _slugEdited = true;
    _slugCtrl.text = s;
    _scheduleSlugCheck();
    setState(() {});
  }

  bool get _slugOk => _slugResult?.ok == true || _slugUnknown;

  bool get _hasName => _name.text.trim().isNotEmpty;

  bool get _categoryOk =>
      _customCategory ? _customCat.text.trim().isNotEmpty : _category.isNotEmpty;

  /// Kategori efektif yang dikirim ke backend (custom dinormalisasi).
  String get _effectiveCategory =>
      _customCategory ? _normalizeCustomCategory(_customCat.text) : _category;

  /// Normalisasi kategori bebas → slug kanonik (mirror business_identity_screen).
  static String _normalizeCustomCategory(String raw) {
    var s = raw.trim().toLowerCase();
    if (s.isEmpty) return '';
    s = s.replaceAll(RegExp(r'[^a-z0-9]+'), '_');
    s = s.replaceAll(RegExp(r'^_+|_+$'), '');
    if (s.length > 50) s = s.substring(0, 50).replaceAll(RegExp(r'_+$'), '');
    return s;
  }

  void _goTo(int step) {
    setState(() => _step = step);
    _page.animateToPage(step,
        duration: const Duration(milliseconds: 260), curve: Curves.easeOutCubic);
  }

  void _next() {
    if (_step == 0) {
      if (!_hasName) {
        setState(() => _error = 'Nama bisnis wajib diisi');
        return;
      }
      if (!_waOk) return; // belum memilih / nomor belum lengkap
      if (_slugRevealed && !_slugOk) return; // cek slug hanya bila dibuka manual
      if (!_refOk) return; // kode undangan salah / masih dicek
      FocusScope.of(context).unfocus();
      _goTo(1);
    } else {
      if (!_categoryOk) return; // tombol nonaktif; jaga-jaga
      _submit();
    }
  }

  void _back() {
    if (_step == 0) {
      Navigator.of(context).maybePop();
    } else {
      _goTo(0);
    }
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      _goTo(0);
      setState(() => _error = 'Nama bisnis wajib diisi');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final auth = context.read<AuthController>();
      // Cek awal bisa gagal (offline): pastikan lagi nomor owner sudah ada.
      await auth.loadAccountPhone();
      if (!mounted) return;
      if (auth.needsPhone) {
        _page.jumpToPage(0);
        setState(() => _busy = false);
        return;
      }
      await auth.createWorkspace(
            name,
            appMode: _mode,
            businessCategory: _effectiveCategory,
            // Kirim slug HANYA bila owner mengeditnya manual; jika tidak biarkan
            // backend menurunkan dari nama & auto-suffix bila bentrok.
            slug: _slugRevealed ? _slugCtrl.text.trim() : null,
            whatsappNumber: _waChoice == 'other' ? _businessWa : null,
            referralCode: _refCtrl.text.trim().isEmpty ? null : _refCtrl.text.trim().toUpperCase(),
          );
      // ignore: discarded_futures
      PendingReferral.clear();
      if (mounted) Navigator.of(context).pop(); // root beralih ke dashboard sendiri
    } catch (e) {
      if (!mounted) return;
      final msg = '$e'.replaceFirst('Exception: ', '');
      setState(() => _busy = false);
      // Error bisa terjadi saat user di step mode → tampilkan toast (kelihatan
      // di step mana pun). Kalau soal alamat/slug, balik ke step 1 & re-check.
      if (msg.toLowerCase().contains('referral')) {
        BkToast.error(context, 'Kode undangan tidak ditemukan', subtitle: 'Perbaiki atau kosongkan kodenya.');
        setState(() => _refRevealed = true);
        _goTo(0);
      } else if (msg.toLowerCase().contains('slug') || msg.toLowerCase().contains('alamat')) {
        BkToast.error(context, 'Alamat sudah dipakai', subtitle: 'Pilih alamat lain lalu lanjut lagi.');
        _goTo(0);
        _slugEdited = true;
        _scheduleSlugCheck();
      } else {
        BkToast.error(context, 'Gagal membuat workspace', subtitle: msg);
        setState(() => _error = msg);
      }
    }
  }

  // ── Progress bar tipis (2 segmen) ──────────────────────────────────────────
  Widget _progressBar() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
      child: Row(
        children: [
          for (int i = 0; i < _totalSteps; i++) ...[
            Expanded(
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 260),
                height: 4,
                decoration: BoxDecoration(
                  color: i <= _step ? BK.accent : BK.line,
                  borderRadius: BorderRadius.circular(BK.r4),
                ),
              ),
            ),
            if (i < _totalSteps - 1) const SizedBox(width: 6),
          ],
        ],
      ),
    );
  }

  // ── Step 1: nama bisnis ─────────────────────────────────────────────────────
  Widget _stepName() {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
      children: [
        Center(
          child: Image.asset(
            'assets/branding/mascot-setup.webp',
            width: 120,
            height: 120,
            fit: BoxFit.contain,
          ),
        ),
        const SizedBox(height: 18),
        const Text('Apa nama usahamu?',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: BK.ink)),
        const SizedBox(height: 6),
        Text('Nama ini tampil di halaman booking & nota pelangganmu.',
            textAlign: TextAlign.center,
            style: BKText.bodyN.copyWith(color: BK.ink3, height: 1.4)),
        const SizedBox(height: 26),
        Text('NAMA USAHA',
            style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
        const SizedBox(height: 8),
        TextField(
          controller: _name,
          enabled: !_busy,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.next,
          onSubmitted: (_) => _next(),
          style: BKText.title.copyWith(fontWeight: FontWeight.w600),
          decoration: InputDecoration(
            hintText: 'Contoh: Kopi Senja',
            hintStyle: const TextStyle(color: BK.ink3, fontWeight: FontWeight.w500),
            errorText: _error,
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
            enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14),
                borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14),
                borderSide: const BorderSide(color: BK.accent, width: 1.6)),
            errorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14),
                borderSide: const BorderSide(color: BK.crit)),
            focusedErrorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14),
                borderSide: const BorderSide(color: BK.crit, width: 1.6)),
          ),
        ),
        const SizedBox(height: 22),
        _whatsappChoice(),
        const SizedBox(height: 22),
        // Alamat halaman - disembunyikan default (auto dari nama). Owner boleh
        // buka "Ubah alamat" untuk set manual; backend auto-suffix bila bentrok.
        if (!_slugRevealed)
          _addressPreview()
        else ...[
          Text('ALAMAT HALAMAN',
              style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
          const SizedBox(height: 8),
          TextField(
            controller: _slugCtrl,
            enabled: !_busy,
            autofocus: true,
            onChanged: _onSlugChanged,
            textInputAction: TextInputAction.next,
            onSubmitted: (_) => _next(),
            style: BKText.titleSm.copyWith(fontWeight: FontWeight.w600),
            decoration: InputDecoration(
              hintText: 'sport-center',
              hintStyle: const TextStyle(color: BK.ink3, fontWeight: FontWeight.w500),
              prefixIcon: const Icon(Icons.link_rounded, size: 18, color: BK.ink3),
              suffixText: '.bookinaja.com',
              suffixStyle: BKText.bodySm.copyWith(color: BK.ink3),
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
              enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.line)),
              focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.r14),
                  borderSide: BorderSide(color: _slugOk ? BK.live : BK.accent, width: 1.6)),
            ),
          ),
          const SizedBox(height: 8),
          _slugStatus(),
        ],
        const SizedBox(height: 14),
        _referralField(),
      ],
    );
  }

  /// Kode dari deep link `r/KODE` (bila ada) → isi & tampilkan kolomnya.
  Future<void> _loadPendingReferral() async {
    final code = await PendingReferral.read();
    if (!mounted || code == null || _refCtrl.text.isNotEmpty) return;
    setState(() {
      _refCtrl.text = code;
      _refRevealed = true;
    });
    _onRefChanged(code);
  }

  /// Debounce 400ms → GET /public/referral/:code.
  void _onRefChanged(String raw) {
    _refDebounce?.cancel();
    final code = PendingReferral.clean(raw);
    if (code.length < 4) {
      setState(() {
        _refStatus = code.isEmpty ? 'idle' : 'invalid';
        _refInfo = code.isEmpty ? '' : 'Kode minimal 4 karakter.';
      });
      return;
    }
    setState(() => _refStatus = 'checking');
    _refDebounce = Timer(const Duration(milliseconds: 400), () async {
      try {
        final r = await context.read<BillingRepository>().lookupReferral(code);
        if (!mounted || PendingReferral.clean(_refCtrl.text) != code) return;
        if (r == null) {
          setState(() {
            _refStatus = 'invalid';
            _refInfo = 'Kode tidak ditemukan. Cek lagi atau kosongkan.';
          });
          return;
        }
        final value = r.valueMax > 0 ? ' (senilai hingga ${_rp(r.valueMax * r.months)})' : '';
        setState(() {
          _refStatus = 'valid';
          _refInfo = 'Diundang oleh ${r.name}. Kamu dapat ${r.months} bulan gratis$value saat mulai berlangganan.';
        });
      } catch (_) {
        if (!mounted || PendingReferral.clean(_refCtrl.text) != code) return;
        setState(() {
          _refStatus = 'invalid';
          _refInfo = 'Kode tidak ditemukan. Cek lagi atau kosongkan.';
        });
      }
    });
  }

  static String _rp(int n) {
    final s = n.toString();
    final b = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
      b.write(s[i]);
    }
    return 'Rp$b';
  }

  bool get _refOk => _refCtrl.text.trim().isEmpty || _refStatus == 'valid';

  // ── Nomor WhatsApp yang dihubungi pelanggan ────────────────────────────────

  /// 0812… / 812… / +62812… → 62812… (selaras normalizeAccountPhone backend).
  static String _normalizeWa(String raw) {
    final d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('0')) return '62${d.substring(1)}';
    return d.startsWith('8') ? '62$d' : d;
  }

  String get _businessWa => _normalizeWa(_waCtrl.text);

  bool get _waOk =>
      _waChoice == 'owner' ||
      (_waChoice == 'other' && _businessWa.length >= 10 && _businessWa.length <= 15);

  /// 6281234567890 → 0812••••890.
  static String _maskWa(String raw) {
    final d = _normalizeWa(raw).replaceFirst(RegExp('^62'), '0');
    return d.length < 9 ? d : '${d.substring(0, 4)}••••${d.substring(d.length - 3)}';
  }

  void _onWaChanged(String _) {
    _waDebounce?.cancel();
    final phone = _businessWa;
    setState(() => _waStatus = phone.length < 10 ? 'idle' : 'validating');
    if (phone.length < 10) return;
    _waDebounce = Timer(const Duration(milliseconds: 700), () async {
      var ok = false;
      try {
        ok = await context.read<CustomersRepository>().validatePhone(phone);
      } catch (_) {}
      if (!mounted || phone != _businessWa) return;
      setState(() => _waStatus = ok ? 'valid' : 'invalid');
      // Gulir agar keterangan tak tertutup tombol/keyboard.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final note = _waNoteKey.currentContext;
        if (note == null || !_waFocus.hasFocus) return;
        // ignore: discarded_futures
        Scrollable.ensureVisible(note,
            duration: const Duration(milliseconds: 200),
            alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd);
      });
    });
  }

  Widget _whatsappChoice() {
    final ownerPhone = context.watch<AuthController>().account?.phone.trim() ?? '';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('NOMOR WHATSAPP YANG DIHUBUNGI PELANGGAN',
          style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
      const SizedBox(height: 8),
      _waOption('owner', 'Sama dengan nomor saya',
          ownerPhone.isEmpty ? 'Nomor pribadimu akan terlihat pelanggan' : '${_maskWa(ownerPhone)}, akan terlihat pelanggan'),
      const SizedBox(height: 8),
      _waOption('other', 'Pakai nomor lain', 'Nomor admin, kasir, atau toko'),
      if (_waChoice == 'other') ...[
        const SizedBox(height: 10),
        TextField(
          controller: _waCtrl,
          focusNode: _waFocus,
          enabled: !_busy,
          keyboardType: TextInputType.phone,
          onChanged: _onWaChanged,
          style: BKText.titleSm.copyWith(fontWeight: FontWeight.w700, letterSpacing: .5),
          decoration: InputDecoration(
            hintText: '08xxxxxxxxxx',
            prefixIcon: const BkWhatsappIcon(size: 18, color: BK.ink3),
            suffixIcon: switch (_waStatus) {
              'validating' => const Padding(
                  padding: EdgeInsets.all(14),
                  child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))),
              'valid' => const Icon(Icons.check_circle_rounded, color: BK.live, size: 20),
              _ => null,
            },
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
            enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.accent, width: 1.6)),
          ),
        ),
        if (_waStatus == 'valid' || _waStatus == 'invalid') ...[
          Padding(
            key: _waNoteKey,
            padding: const EdgeInsets.only(top: 6, bottom: 8),
            child: Text(
              _waStatus == 'valid'
                  ? 'Nomor WhatsApp aktif.'
                  : 'Nomor ini belum terdeteksi di WhatsApp. Cek lagi, atau tetap lanjut.',
              style: BKText.captionN.copyWith(
                color: _waStatus == 'valid' ? BK.live : BK.ink2,
                fontWeight: FontWeight.w600,
              )),
          ),
        ],
      ],
    ]);
  }

  void _pickWa(String value) {
    setState(() => _waChoice = value);
    if (value != 'other') return _waFocus.unfocus();
    // autofocus tak jalan bila field nama pernah fokus, jadi minta eksplisit.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _waFocus.requestFocus();
    });
  }

  Widget _waOption(String value, String title, String desc) {
    final on = _waChoice == value;
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: on,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r14),
        onTap: _busy ? null : () => _pickWa(value),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.6 : 1),
          ),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 2),
                Text(desc, style: BKText.captionN),
              ]),
            ),
            const SizedBox(width: 10),
            Icon(on ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded,
                size: 20, color: on ? BK.accent : BK.ink3),
          ]),
        ),
      ),
    );
  }

  /// Kode undangan opsional: tersembunyi di balik "Punya kode undangan?".
  Widget _referralField() {
    if (!_refRevealed) {
      return Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: _busy ? null : () => setState(() => _refRevealed = true),
          style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: Size.zero),
          icon: const Icon(Icons.card_giftcard_outlined, size: 16, color: BK.accent),
          label: Text('Punya kode undangan?',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
        ),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('KODE UNDANGAN (OPSIONAL)',
          style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
      const SizedBox(height: 8),
      TextField(
        controller: _refCtrl,
        enabled: !_busy,
        maxLength: 16,
        textCapitalization: TextCapitalization.characters,
        onChanged: _onRefChanged,
        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w700, letterSpacing: 1.5),
        decoration: InputDecoration(
          hintText: 'Contoh: WHITEBOX',
          counterText: '',
          prefixIcon: const Icon(Icons.card_giftcard_outlined, size: 18, color: BK.ink3),
          suffixIcon: switch (_refStatus) {
            'checking' => const Padding(
                padding: EdgeInsets.all(14),
                child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))),
            'valid' => const Icon(Icons.check_circle_rounded, color: BK.live, size: 20),
            'invalid' => const Icon(Icons.cancel_rounded, color: BK.crit, size: 20),
            _ => null,
          },
          filled: true,
          fillColor: BK.card,
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
          enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.accent, width: 1.6)),
        ),
      ),
      const SizedBox(height: 6),
      if (_refStatus == 'valid' || _refStatus == 'invalid')
        Text(_refInfo,
            style: BKText.captionN.copyWith(
              color: _refStatus == 'valid' ? BK.live : BK.crit,
              fontWeight: FontWeight.w600,
              height: 1.35,
            ))
      else
        Text('Isi kode dari bisnis yang mengajakmu untuk dapat bonus bulan gratis.', style: BKText.captionN),
    ]);
  }

  /// Chip pilih Bidang Usaha (single-select).
  Widget _catChip(({String value, String label}) c) {
    final on = !_customCategory && _category == c.value;
    return GestureDetector(
      onTap: _busy
          ? null
          : () => setState(() {
                _category = c.value;
                _customCategory = false;
                final suggested = _categoryMode[c.value];
                if (!_modeTouched && suggested != null) _mode = suggested;
              }),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Text(c.label,
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
      ),
    );
  }

  /// Chip "Lainnya" - buka input kategori bebas (dinormalisasi saat dikirim).
  Widget _customChip() {
    final on = _customCategory;
    return GestureDetector(
      onTap: _busy
          ? null
          : () => setState(() {
                _customCategory = true;
                _category = '';
              }),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.add_rounded, size: 15, color: on ? Colors.white : BK.ink2),
          const SizedBox(width: 4),
          Text('Lainnya',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
        ]),
      ),
    );
  }

  /// Baris ringkas alamat auto + tombol "Ubah alamat" (buka editor slug manual).
  Widget _addressPreview() {
    final s = _slugify(_name.text.trim());
    final shown = s.isEmpty ? 'namabisnis' : s;
    return Row(children: [
      const Icon(Icons.link_rounded, size: 16, color: BK.ink3),
      const SizedBox(width: 6),
      Expanded(
        child: Text('$shown.bookinaja.com',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
      ),
      TextButton(
        onPressed: _busy
            ? null
            : () {
                setState(() {
                  _slugRevealed = true;
                  _slugEdited = true; // owner ambil alih slug
                });
                _scheduleSlugCheck();
              },
        style: TextButton.styleFrom(
          padding: const EdgeInsets.symmetric(horizontal: 8),
          minimumSize: Size.zero,
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        child: Text('Ubah alamat',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
      ),
    ]);
  }

  /// Baris status ketersediaan alamat: memeriksa / tersedia / dipakai (+ saran).
  Widget _slugStatus() {
    if (_slugCtrl.text.trim().length < 3) {
      return const Text('Minimal 3 karakter (huruf, angka, tanda -).',
          style: BKText.captionN);
    }
    if (_slugChecking) {
      return const Row(children: [
        SizedBox(width: 13, height: 13, child: CircularProgressIndicator(strokeWidth: 2)),
        SizedBox(width: 8),
        Text('Memeriksa ketersediaan…', style: BKText.captionN),
      ]);
    }
    if (_slugUnknown) {
      return Row(children: [
        const Icon(Icons.link_rounded, size: 15, color: BK.ink3),
        const SizedBox(width: 6),
        Expanded(
          child: Text('${_slugify(_slugCtrl.text.trim())}.bookinaja.com',
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
        ),
      ]);
    }
    final r = _slugResult;
    if (r == null) return const SizedBox(height: 4);
    if (r.ok) {
      return Row(children: [
        const Icon(Icons.check_circle_rounded, size: 15, color: BK.live),
        const SizedBox(width: 6),
        Expanded(
          child: Text('${r.slug}.bookinaja.com tersedia',
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.live)),
        ),
      ]);
    }
    // Tidak tersedia / tidak valid.
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        const Icon(Icons.cancel_rounded, size: 15, color: BK.crit),
        const SizedBox(width: 6),
        Expanded(
          child: Text(r.reason.isNotEmpty ? r.reason : 'Alamat tidak tersedia.',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.crit)),
        ),
      ]),
      if (r.suggestion.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 4, left: 21),
          child: GestureDetector(
            onTap: () => _useSuggestion(r.suggestion),
            child: Text.rich(TextSpan(children: [
              const TextSpan(text: 'Coba: ', style: BKText.bodySmN),
              TextSpan(
                  text: r.suggestion,
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
            ])),
          ),
        ),
    ]);
  }

  // ── Step 2: mode aplikasi ───────────────────────────────────────────────────
  Widget _stepMode() {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
      children: [
        const SizedBox(height: 6),
        const Text('Usahamu jenis apa?',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: BK.ink)),
        const SizedBox(height: 6),
        Text('Kami siapkan fitur yang cocok. Semua bisa diubah nanti di Pengaturan.',
            textAlign: TextAlign.center,
            style: BKText.bodyN.copyWith(color: BK.ink3, height: 1.4)),
        const SizedBox(height: 24),
        Text('BIDANG USAHA',
            style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final c in _categories) _catChip(c),
            _customChip(),
          ],
        ),
        if (_customCategory) ...[
          const SizedBox(height: 10),
          TextField(
            controller: _customCat,
            enabled: !_busy,
            autofocus: true,
            onChanged: (_) => setState(() {}),
            textCapitalization: TextCapitalization.words,
            style: BKText.bodyMd,
            decoration: InputDecoration(
              hintText: 'Ketik bidang usahamu (mis. Laundry, Barbershop)',
              hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r10),
                borderSide: const BorderSide(color: BK.line),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.r10),
                borderSide: const BorderSide(color: BK.line),
              ),
            ),
          ),
        ],
        const SizedBox(height: 8),
        Text('Kategori dipakai untuk menyiapkan template & tema awal, dan agar bisnismu lebih mudah ditemukan pelanggan. Bisa diubah nanti.',
            style: BKText.captionN.copyWith(height: 1.35)),
        // Paritas web: pilihan fitur baru muncul setelah bidang usaha dipilih.
        if (_categoryOk) ...[
          const SizedBox(height: 22),
          Text('FITUR YANG KAMU BUTUHKAN',
              style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
          const SizedBox(height: 10),
          for (final m in _modes) ...[
            _modeCard(m),
            const SizedBox(height: 8),
          ],
        ],
        const SizedBox(height: 14),
        // Info: langkah lanjutan.
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.auto_awesome_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 10),
            Expanded(
              child: RichText(
                text: TextSpan(
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.45),
                  children: [
                    TextSpan(text: 'Setelah dibuat, kamu masuk ke '),
                    TextSpan(
                        text: 'Setup Bisnis',
                        style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
                    TextSpan(
                        text: ' untuk melengkapi kontak, resource, dan metode bayar, lalu terbitkan.'),
                  ],
                ),
              ),
            ),
          ]),
        ),
      ],
    );
  }

  Widget _modeCard(({String value, String label, String desc, IconData icon}) m) {
    final on = _mode == m.value;
    return GestureDetector(
      onTap: _busy
          ? null
          : () => setState(() {
                _mode = m.value;
                _modeTouched = true;
              }),
      child: Container(
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
                color: on ? BK.accent : BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
            child: Icon(m.icon, size: 19, color: on ? Colors.white : BK.ink3),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(
                  child: Text(m.label,
                      maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: on ? BK.accent : BK.ink)),
                ),
                if (!_customCategory && m.value == _categoryMode[_category]) ...[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(color: BK.live, borderRadius: BorderRadius.circular(BK.r6)),
                    child: const Text('Cocok untuk bidangmu',
                        style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: .2)),
                  ),
                ],
              ]),
              const SizedBox(height: 2),
              Text(m.desc, style: BKText.hintN.copyWith(height: 1.3)),
            ]),
          ),
          const SizedBox(width: 8),
          Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 20, color: on ? BK.accent : BK.ink3),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final canNext = _step == 0
        ? (_hasName && _waOk && _refOk && (!_slugRevealed || (_slugOk && !_slugChecking)))
        : _categoryOk;
    if (context.watch<AuthController>().needsPhone) {
      return AccountPhoneScreen(onBack: () => Navigator.of(context).maybePop());
    }
    if (_checkingPhone) {
      return const Scaffold(backgroundColor: BK.bg, body: Center(child: CircularProgressIndicator()));
    }
    return AdaptivePage(
      maxWidth: 560,
      child: Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        foregroundColor: BK.ink,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          onPressed: _busy ? null : _back,
        ),
        title: Text('Bisnis baru · ${_step + 1}/$_totalSteps',
            style: BKText.t17),
      ),
      body: SafeArea(
        child: Column(
          children: [
            _progressBar(),
            Expanded(
              child: PageView(
                controller: _page,
                physics: const NeverScrollableScrollPhysics(),
                onPageChanged: (i) => setState(() => _step = i),
                children: [_stepName(), _stepMode()],
              ),
            ),
          ],
        ),
      ),
      // Tombol naik di atas keyboard (keyboard angka iOS tak punya "selesai"),
      // tapi hanya saat bisa ditekan agar tak menutupi pilihan di bawah field.
      bottomNavigationBar: Padding(
        padding: EdgeInsets.only(bottom: canNext ? MediaQuery.viewInsetsOf(context).bottom : 0),
        child: SafeArea(
        minimum: const EdgeInsets.fromLTRB(20, 8, 20, 16),
        child: FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: canNext ? BK.accent : BK.ink3,
            foregroundColor: Colors.white,
            disabledBackgroundColor: BK.line,
            disabledForegroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
          ),
          onPressed: (_busy || !canNext) ? null : _next,
          child: _busy
              ? const SizedBox(
                  height: 20,
                  width: 20,
                  child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
              : Text(_step == 0 ? 'Lanjut' : 'Buat & lanjut setup',
                  style: BKText.h3.copyWith(color: Colors.white)),
        ),
        ),
      ),
    ),
    );
  }
}
