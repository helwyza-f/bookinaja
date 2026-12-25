import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../theme.dart';
import '../ui/analytics.dart';
import '../ui/rate_service.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/slot_picker.dart';
import '../utils/cdn_image.dart';
import '../models/catalog.dart';
import '../models/price_units.dart';
import '../models/customer.dart';
import '../widgets/booking_questions_fields.dart';
import '../widgets/package_first_picker.dart';
import '../widgets/package_group_view.dart';
import '../repositories/catalog_repository.dart';
import '../repositories/booking_repository.dart';
import '../repositories/customers_repository.dart';
import '../state/create_booking_controller.dart';
import '../state/auth_controller.dart';
import '../state/bookings_controller.dart';
import '../ui/toast.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/pos_promo_picker.dart';
import '../ui/adaptive_sheet.dart';
import 'resources_screen.dart';
import 'booking_detail.dart';
import '../ui/time_picker_sheet.dart';

/// Flow buat booking (admin): resource → paket → tanggal → slot → durasi → addon.
/// FullWidthPage: minta lebar penuh di tablet (seperti Kasir) - tak di-cap
/// AdaptivePage; pembagian lebar diatur sendiri (dua-panel landscape / center portrait).
class CreateBookingScreen extends StatelessWidget with FullWidthPage {
  final String initialResourceId;
  final int? initialStartMin;
  const CreateBookingScreen({super.key, this.initialResourceId = '', this.initialStartMin});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => CreateBookingController(
        ctx.read<CatalogRepository>(),
        ctx.read<BookingRepository>(),
        ctx.read<CustomersRepository>(),
        initialResourceId: initialResourceId,
        initialStartMin: initialStartMin,
        pricingFeatureEnabled: () =>
            ctx.read<AuthController>().hasFeature('pricing_rules_flexible'),
      )..load(),
      child: const _Flow(),
    );
  }
}

class _Flow extends StatefulWidget {
  const _Flow();
  @override
  State<_Flow> createState() => _FlowState();
}

class _FlowState extends State<_Flow> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _promo = TextEditingController();
  final _points = TextEditingController();
  final _scroll = ScrollController();
  String _resQuery = '';
  String _resCat = 'Semua';
  String? _pkgGroup; // kategori terakhir di alur Paket dulu
  Timer? _crmDebounce;
  bool _nameAutoFilled = false;

  // Auto-scroll ke step yang baru terungkap - hanya reveal pertama (mengikuti
  // web), supaya mengubah pilihan lama tidak menyentak halaman.
  final _scheduleKey = GlobalKey();
  final _durationKey = GlobalKey();
  final _customerKey = GlobalKey();
  final _paketKey = GlobalKey();
  bool _scrolledSchedule = false;
  bool _initDone = false; // build pertama di builder → jangan auto-scroll

  @override
  void initState() {
    super.initState();
    _phone.addListener(_onPhoneChanged);
    // Rebuild submit bar saat nama berubah (nama disimpan di widget, bukan
    // controller) → tombol jujur soal "isi nama dulu".
    _name.addListener(_onNameChanged);
  }

  void _onNameChanged() {
    if (mounted) setState(() {});
  }

  void _onPhoneChanged() {
    _crmDebounce?.cancel();
    _crmDebounce = Timer(const Duration(milliseconds: 800), () async {
      if (!mounted) return;
      final c = context.read<CreateBookingController>();
      final name = await c.validatePhoneNumber(_phone.text);
      if (!mounted) return;
      if (c.nameLocked && name != null) {
        // Nomor terdaftar: pakai nama tersimpan (dikunci).
        _name.text = name;
        _nameAutoFilled = true;
      } else if (_nameAutoFilled) {
        // Nomor berganti: buang nama pelanggan sebelumnya.
        _name.clear();
        _nameAutoFilled = false;
      }
    });
  }

  // Dipanggil tiap build (post-frame): scroll ke section yang baru muncul.
  void _autoScroll(CreateBookingController c) {
    // Build pertama di builder: jangan scroll walau paket sudah pre-selected
    // (resource 1 paket / datang dari Ops) - cuma tandai supaya reveal berikutnya
    // (pilih paket manual) yang menggeser.
    if (!_initDone) {
      _initDone = true;
      if (c.pkg != null) _scrolledSchedule = true;
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (c.pkg != null && !_scrolledSchedule) {
        _scrolledSchedule = true;
        _scrollTo(_scheduleKey);
      }
    });
  }

  void _scrollTo(GlobalKey key) {
    final ctx = key.currentContext;
    if (ctx == null) return;
    Scrollable.ensureVisible(
      ctx,
      duration: const Duration(milliseconds: 400),
      curve: Curves.easeOutCubic,
      alignment: 0.02,
    );
  }

  @override
  void dispose() {
    _crmDebounce?.cancel();
    _phone.removeListener(_onPhoneChanged);
    _name.removeListener(_onNameChanged);
    _name.dispose();
    _phone.dispose();
    _promo.dispose();
    _points.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _back(CreateBookingController c) {
    if (c.initialResourceId.isNotEmpty) {
      Navigator.of(context).pop();
      return;
    }
    if (c.resource != null) {
      _scrolledSchedule = false;
      c.clearResource();
    } else {
      Navigator.of(context).pop();
    }
  }

  void _snack(String m, Color color) {
    if (color == BK.live) {
      BkToast.success(context, m);
    } else if (color == BK.crit) {
      BkToast.error(context, m);
    } else if (color == BK.pend) {
      BkToast.warning(context, m);
    } else {
      BkToast.info(context, m);
    }
  }

  Future<void> _pickFromList(CreateBookingController c) async {
    FocusManager.instance.primaryFocus?.unfocus();
    final selected =
        await showModalBottomSheet<({String id, String name, String phone, String tier})>(
          context: context,
          isScrollControlled: true,
          backgroundColor: Colors.transparent,
          builder: (_) => _CustomerPickerSheet(load: c.customerModels),
        );
    if (selected == null || !mounted) return;
    // id kosong = "pakai sebagai pelanggan baru" → isi form saja.
    if (selected.id.isEmpty) {
      if (selected.phone.isNotEmpty) _phone.text = selected.phone;
      if (selected.name.isNotEmpty) _name.text = selected.name;
      return;
    }
    _phone.text = selected.phone;
    _name.text = selected.name;
    c.pickCustomer(
      name: selected.name,
      phone: selected.phone,
      tier: selected.tier,
      id: selected.id,
    );
  }

  Future<void> _submit(CreateBookingController c) async {
    if (_name.text.trim().isEmpty) {
      return _snack('Nama customer wajib diisi', BK.crit);
    }
    // Admin: pertanyaan wajib-customer tak memblokir (bisa dilengkapi di detail booking).
    final booking = await c.submit(name: _name.text, phone: _phone.text);
    if (!mounted) return;
    if (booking != null) {
      context.read<BookingsController>().addLocal(booking);
      AnalyticsService.instance.log('booking_created', {'source': 'admin'});
      // Langsung ke detail booking baru (paritas web): catat DP, salin link
      // pelanggan, konfirmasi - tanpa harus mencari di daftar dulu.
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => BookingDetailScreen(booking: booking)),
      );
      _snack('Booking ${booking.customer} dibuat', BK.live);
      // Aksi bernilai → mungkin minta rating (throttled, sistem yg memutuskan).
      RateService.instance.registerPositiveActionAndMaybeAsk();
    } else {
      _snack(c.submitError ?? 'Gagal membuat booking', BK.crit);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<CreateBookingController>();
    final onResourceStep = c.resource == null;
    if (!onResourceStep) _autoScroll(c);
    return PopScope(
      canPop: onResourceStep || c.initialResourceId.isNotEmpty,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          if (c.initialResourceId.isNotEmpty) return;
          _scrolledSchedule = false;
          c.clearResource();
        }
      },
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () => _back(c),
          ),
          title: Text(
            onResourceStep
                ? (c.packageFirst ? 'Pilih paket' : 'Pilih resource')
                : (c.resource?.resourceName ?? 'Booking'),
            style: BKText.title,
          ),
        ),
        body: onResourceStep
            ? _resourceStep(c)
            : _wrap(context, c, _builderStep(c)),
        // Submit di bottom bar untuk HP & tablet portrait; di landscape (dua-
        // panel) submit pindah ke panel kanan.
        bottomNavigationBar: (onResourceStep || _twoPanel(context))
            ? null
            : _submitBar(c),
      ),
    );
  }

  // ---------- STEP 1: RESOURCE ----------
  Widget _resourceStep(CreateBookingController c) {
    return c.resources.when(
      loading: () => const BKResourceGridSkeleton(),
      error: (e) => StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat resource',
        hint: '$e',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: c.load,
          child: const Text('Coba lagi'),
        ),
      ),
      data: (list) {
        if (list.isEmpty) {
          return StateView(
            mascot: MascotPose.empty,
            icon: Icons.inventory_2_outlined,
            color: BK.ink3,
            title: 'Belum ada resource',
            hint:
                'Buat dulu resource yang bisa dibooking, mis. ruangan, lapangan, atau konsol.',
            action: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () async {
                await Navigator.of(
                  context,
                ).push(adaptiveRoute(const ResourcesScreen()));
                if (context.mounted) c.load();
              },
              icon: const Icon(Icons.add),
              label: const Text('Buat resource'),
            ),
          );
        }
        if (c.packageFirst) {
          return PackageFirstPicker(
            resources: list,
            group: _pkgGroup,
            onGroup: (g) => setState(() => _pkgGroup = g),
            onPick: (resource, package) {
              FocusManager.instance.primaryFocus?.unfocus();
              c.selectResource(resource, package: package);
            },
          );
        }
        // Kategori unik dari resource (urut abjad) + "Semua" di depan.
        final cats = <String>{
          for (final r in list)
            if (r.category.trim().isNotEmpty) r.category.trim(),
        }.toList()..sort();
        final categories = ['Semua', ...cats];
        // Kategori aktif bisa hilang bila data berubah - jatuhkan ke "Semua".
        final activeCat = categories.contains(_resCat) ? _resCat : 'Semua';

        final q = _resQuery.trim().toLowerCase();
        final filtered = list.where((r) {
          final matchCat =
              activeCat == 'Semua' || r.category.trim() == activeCat;
          final matchQ =
              q.isEmpty ||
              r.resourceName.toLowerCase().contains(q) ||
              r.category.toLowerCase().contains(q);
          return matchCat && matchQ;
        }).toList();

        final body = Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              child: TextField(
                onChanged: (v) => setState(() => _resQuery = v),
                decoration: InputDecoration(
                  hintText: 'Cari resource / kategori…',
                  prefixIcon: const Icon(
                    Icons.search,
                    size: 20,
                    color: BK.ink3,
                  ),
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                ),
              ),
            ),
            // Chip kategori - hanya bila ada lebih dari satu kategori.
            if (categories.length > 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: SizedBox(
                  height: 42,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: categories.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 8),
                    itemBuilder: (_, i) {
                      final cat = categories[i];
                      final on = cat == activeCat;
                      return Material(
                        color: Colors.transparent,
                        child: InkWell(
                          onTap: () => setState(() => _resCat = cat),
                          borderRadius: BorderRadius.circular(BK.rPill),
                          child: Container(
                            alignment: Alignment.center,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            decoration: BoxDecoration(
                              color: on ? BK.ink : BK.card,
                              borderRadius: BorderRadius.circular(BK.rPill),
                              border: Border.all(color: on ? BK.ink : BK.line),
                            ),
                            child: Text(
                              cat,
                              style: BKText.bodySm.copyWith(
                                fontWeight: FontWeight.w800,
                                color: on ? Colors.white : BK.ink2,
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ),
            Expanded(
              child: filtered.isEmpty
                  ? const StateView(
                      mascot: MascotPose.noResult,
                      icon: Icons.search_off,
                      color: BK.ink3,
                      title: 'Tidak ketemu',
                      hint: 'Coba kata kunci atau kategori lain.',
                    )
                  : GridView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
                      // HP: 2 kolom. Tablet: kolom menyesuaikan lebar (~160)
                      // → ±4 kolom, lebih padat & seragam dengan katalog kasir.
                      // Rasio 0.70 (kartu sedikit lebih tinggi) menjaga ruang teks
                      // tetap cukup saat kartu menyempit - gambar di sini AspectRatio(1)
                      // (persegi), jadi ruang teks = sisa tinggi setelah gambar.
                      gridDelegate: context.isTablet
                          // Tablet: kartu ±240px (4–5 kolom) agar nama & harga
                          // tak terpotong; gambar 16:10, bukan persegi.
                          ? const SliverGridDelegateWithMaxCrossAxisExtent(
                              maxCrossAxisExtent: 240,
                              // Muat nama 2 baris + baris harga tanpa overflow.
                              childAspectRatio: 0.98,
                              mainAxisSpacing: 14,
                              crossAxisSpacing: 14,
                            )
                          : const SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: 2,
                              childAspectRatio: 0.84,
                              mainAxisSpacing: 12,
                              crossAxisSpacing: 12,
                            ),
                      itemCount: filtered.length,
                      itemBuilder: (_, i) => _ResourceCard(
                        filtered[i],
                        () => c.selectResource(filtered[i]),
                      ),
                    ),
            ),
          ],
        );
        // Full-width (termasuk landscape) - seragam dengan katalog Kasir & step
        // form; grid maxCrossAxisExtent menjaga ukuran kartu tetap ~200.
        return body;
      },
    );
  }

  // ---------- STEP 2: BUILDER ----------
  Widget _builderStep(CreateBookingController c) {
    final r = c.resource!;
    return ListView(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 20),
      children: [
        Container(key: _customerKey),
        _stepLabel('01', 'Customer'),
        SizedBox(
          width: double.infinity,
          child: TextButton.icon(
            style: TextButton.styleFrom(
              foregroundColor: BK.accent,
              backgroundColor: BK.accentSoft,
              padding: const EdgeInsets.symmetric(vertical: 12),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
            ),
            onPressed: () => _pickFromList(c),
            icon: const Icon(Icons.people_alt_outlined, size: 18),
            label: const Text(
              'Pilih dari daftar pelanggan',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ),
        const SizedBox(height: 10),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
          child: Column(
            children: [
              Row(
                children: [
                  const Icon(Icons.phone_outlined, size: 19, color: BK.ink3),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: _phone,
                      keyboardType: TextInputType.phone,
                      style: BKText.titleSm.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                      decoration: const InputDecoration(
                        hintText: 'Nomor WhatsApp',
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: EdgeInsets.symmetric(vertical: 14),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  _phoneStatusIcon(c.phoneStatus),
                ],
              ),
              const Divider(height: 1, color: BK.line),
              Row(
                children: [
                  const Icon(Icons.person_outline, size: 19, color: BK.ink3),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: _name,
                      readOnly: c.nameLocked,
                      textCapitalization: TextCapitalization.words,
                      style: BKText.titleSm.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                      decoration: const InputDecoration(
                        hintText: 'Nama customer',
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: EdgeInsets.symmetric(vertical: 14),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        _phoneHint(c),
        if (c.questions.isNotEmpty) ...[
          const SizedBox(height: 12),
          BKCard(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
            child: BookingQuestionsFields(
              questions: c.questions,
              value: c.answers,
              onChanged: c.setAnswers,
              relaxRequired: true,
            ),
          ),
        ],

        Container(key: _paketKey),
        _stepLabel('02', 'Paket'),
        PackageGroupView<ResourcePackage>(
          key: ValueKey('paket-${r.resourceId}'),
          packages: r.packages,
          selected: c.pkg,
          groupOf: (p) => p.group,
          nameOf: (p) => p.name,
          builder: (visible, label) => Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final p in visible)
                _choice(
                  '${label(p)} · Rp${rupiah(p.price)}/${p.unitLabel}',
                  c.pkg?.itemId == p.itemId,
                  () => c.selectPackage(p),
                ),
            ],
          ),
        ),

        if (c.pkg != null) ...[
          Container(key: _scheduleKey),
          _stepLabel('03', 'Jadwal'),
          _dateRow(c),
          Padding(
            padding: const EdgeInsets.only(top: 8, left: 2, bottom: 14),
            child: Text(_fullDate(c.date), style: BKText.bodySm),
          ),

          // Urutan mengikuti web: pilih SLOT dulu, baru DURASI (paket interday
          // seperti hari/minggu/bulan tidak pakai slot jam).
          if (c.isInterday) ...[
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.info_outline, size: 18, color: BK.accent),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Text(
                        interdayStartCopy(c.unitLabel, c.openTimeLabel),
                        style: BKText.caption.copyWith(
                          fontWeight: FontWeight.w600,
                          color: BK.accent,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Container(key: _durationKey),
            _durationBlock(c),
          ] else ...[
            if (c.busyLoading) _slotSkeleton() else _slotSection(c),
            AnimatedSize(
              duration: const Duration(milliseconds: 220),
              curve: Curves.easeOut,
              alignment: Alignment.topCenter,
              child: c.slot != null
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(key: _durationKey),
                        _durationBlock(c),
                      ],
                    )
                  : const SizedBox(width: double.infinity),
            ),
          ],

          AnimatedSize(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOut,
            alignment: Alignment.topCenter,
            child: (c.isInterday || c.slot != null)
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (c.startAt != null) _scheduleSummary(c),
                      if (c.rangeConflict)
                        Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: BK.critSoft,
                              borderRadius: BorderRadius.circular(BK.rSm),
                            ),
                            child: Row(children: [
                              const Icon(Icons.event_busy, size: 18, color: BK.crit),
                              const SizedBox(width: 9),
                              Expanded(
                                child: Text(
                                  kRangeConflictCopy,
                                  style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: BK.crit),
                                ),
                              ),
                            ]),
                          ),
                        ),

                      if (c.addons.isNotEmpty &&
                          (c.isInterday || c.slot != null)) ...[
                        _label('ADD-ON'),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final a in c.addons)
                              _choice(
                                '${a.name} · Rp${rupiah(a.price)}',
                                c.selectedAddonIds.contains(a.itemId),
                                () => c.toggleAddon(a.itemId),
                              ),
                          ],
                        ),
                      ],

                      // Promo + rincian ada di panel kanan saat landscape (dua-panel) →
                      // jangan duplikat di kiri. Portrait/HP tetap tampil di sini.
                      if ((c.isInterday || c.slot != null) &&
                          !_twoPanel(context)) ...[
                        _label('PROMO (OPSIONAL)'),
                        _promoRow(c),
                        if (c.rewardReady && !c.hasPoints && !(c.promo?.valid ?? false)) ...[
                          _label('HADIAH LOYALTI'),
                          _rewardRow(c),
                        ],
                        if (c.pointsAvailable && !c.hasReward) ...[
                          _label('TUKAR POIN (OPSIONAL)'),
                          _pointsRow(c),
                        ],

                        _label('RINGKASAN'),
                        BKCard(
                          // Ringkasan lengkap (sejajar panel landscape): identitas + jadwal
                          // dulu, baru rincian harga & total.
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              _sumRow(
                                'Customer',
                                _name.text.trim().isEmpty
                                    ? 'Belum diisi'
                                    : _name.text.trim(),
                                sub: _phone.text.trim().isEmpty
                                    ? null
                                    : _phone.text.trim(),
                                muted: _name.text.trim().isEmpty,
                              ),
                              if (c.resource != null)
                                _sumRow(
                                  'Resource',
                                  c.resource!.resourceName,
                                  sub: c.resource!.category.trim().isEmpty
                                      ? null
                                      : c.resource!.category,
                                ),
                              _sumRow(
                                'Paket',
                                c.pkg!.name,
                                trailing:
                                    'Rp${rupiah(c.pkg!.price)}/${c.pkg!.unitLabel}',
                              ),
                              if (c.startAt != null && c.endAt != null) ...[
                                _sumRow('Tanggal', _fullDate(c.startAt!)),
                                _sumRow(
                                  'Waktu',
                                  '${_hm(c.startAt!)} – ${_hm(c.endAt!)}',
                                ),
                              ],
                              const Divider(height: 20, color: BK.line),
                              _lineItem(
                                c.pkg!.name,
                                'Rp${rupiah(c.pkg!.price * c.duration)}',
                                sub:
                                    '${c.duration} ${c.unitLabel} × Rp${rupiah(c.pkg!.price)}',
                              ),
                              for (final a in c.addons.where(
                                (a) => c.selectedAddonIds.contains(a.itemId),
                              ))
                                _lineItem(a.name, 'Rp${rupiah(a.price)}'),
                              if (c.hasRuleEffect)
                                _lineItem(
                                  c.preview!.appliedRules
                                      .map((r) => r.name)
                                      .join(' • '),
                                  '${c.preview!.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(c.preview!.ruleDiscount.abs())}',
                                  valueColor: c.preview!.ruleDiscount < 0
                                      ? BK.live
                                      : BK.ink2,
                                ),
                              if (c.previewingPrice || c.previewPriceFailed)
                                _lineItem(
                                  'Harga',
                                  c.previewingPrice
                                      ? 'Memeriksa harga akhir…'
                                      : 'Dikonfirmasi saat booking dibuat',
                                ),
                              if (c.promo?.valid ?? false)
                                _lineItem(
                                  'Promo ${c.promo!.label}',
                                  '− Rp${rupiah(c.promo!.discount)}',
                                  valueColor: BK.live,
                                ),
                              const Divider(height: 20, color: BK.line),
                              Row(
                                children: [
                                  Text(
                                    'Total',
                                    style: BKText.titleSm.copyWith(
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  const Spacer(),
                                  Text(
                                    'Rp${rupiah(c.grandTotal)}',
                                    style: BKText.h2.copyWith(color: BK.accent),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  )
                : const SizedBox(width: double.infinity),
          ),
        ],
      ],
    );
  }

  // Ikon status validasi nomor WA (mengikuti web: spinner/valid/invalid).
  Widget _phoneStatusIcon(PhoneStatus s) => switch (s) {
    PhoneStatus.validating => const SizedBox(
      width: 18,
      height: 18,
      child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent),
    ),
    PhoneStatus.valid => const Icon(
      Icons.verified_outlined,
      size: 20,
      color: BK.live,
    ),
    PhoneStatus.invalid => const Icon(
      Icons.error_outline,
      size: 20,
      color: BK.crit,
    ),
    PhoneStatus.idle => const Icon(
      Icons.smartphone_outlined,
      size: 20,
      color: BK.ink3,
    ),
  };

  Widget _phoneHint(CreateBookingController c) {
    final (icon, text, color) = switch (c.phoneStatus) {
      PhoneStatus.validating => (
        Icons.sync,
        'Mengecek nomor WhatsApp…',
        BK.ink3,
      ),
      PhoneStatus.invalid => (
        Icons.error_outline,
        'Nomor WhatsApp tidak valid.',
        BK.crit,
      ),
      PhoneStatus.valid when c.nameLocked => (
        Icons.check_circle_outline,
        'Pelanggan terdaftar. Nama sesuai data pelanggan.',
        BK.live,
      ),
      PhoneStatus.valid when c.isReturning => (
        Icons.check_circle_outline,
        'Nomor terdaftar tanpa nama. Isi nama customer.',
        BK.live,
      ),
      PhoneStatus.valid => (
        Icons.check_circle_outline,
        'Nomor baru. Isi nama, akun customer dibuat otomatis.',
        BK.live,
      ),
      PhoneStatus.idle => (
        Icons.info_outline,
        'Nota & akses booking dikirim ke nomor ini.',
        BK.ink3,
      ),
    };
    return Padding(
      padding: const EdgeInsets.only(left: 2),
      child: Row(
        children: [
          Icon(icon, size: 13, color: color),
          const SizedBox(width: 5),
          Expanded(
            child: Text(
              text,
              style: BKText.hint.copyWith(
                fontWeight: FontWeight.w500,
                color: color,
              ),
            ),
          ),
        ],
      ),
    );
  }

  // Strip 14 hari + tombol kalender untuk tanggal jauh.
  Widget _dateRow(CreateBookingController c) => Row(
    children: [
      Expanded(
        child: SizedBox(
          height: 64,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: 14,
            separatorBuilder: (_, i) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final d = DateTime.now().add(Duration(days: i));
              final on =
                  c.date.year == d.year &&
                  c.date.month == d.month &&
                  c.date.day == d.day;
              return InkWell(
                borderRadius: BorderRadius.circular(BK.rSm),
                onTap: () => c.setDate(d),
                child: Container(
                  width: 54,
                  decoration: BoxDecoration(
                    color: on ? BK.accent : BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(color: on ? BK.accent : BK.line),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          i == 0
                              ? 'Hari ini'
                              : i == 1
                              ? 'Besok'
                              : _dow(d.weekday),
                          style: BKText.small.copyWith(
                            fontWeight: FontWeight.w600,
                            color: on ? Colors.white70 : BK.ink3,
                          ),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${d.day}',
                        style: BKText.t17.copyWith(
                          color: on ? Colors.white : BK.ink,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ),
      const SizedBox(width: 8),
      InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: () => _pickDate(c),
        child: Container(
          width: 48,
          height: 64,
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: const Icon(
            Icons.calendar_month_outlined,
            size: 22,
            color: BK.accent,
          ),
        ),
      ),
    ],
  );

  Future<void> _pickDate(CreateBookingController c) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: c.date.isBefore(now) ? now : c.date,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
      helpText: 'Pilih tanggal booking',
    );
    if (picked != null) c.setDate(picked);
  }

  // Baris promo: tap → picker daftar promo (sama dgn kasir, kode manual jadi
  // opsi terakhir di dalamnya). Terpasang → nama + potongan + tombol lepas.
  Widget _promoRow(CreateBookingController c) {
    final active = c.promo?.valid ?? false;
    final ready = c.pkg != null && (c.isInterday || c.slot != null) && c.resource != null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: (active || c.checkingPromo || !ready) ? null : () => _openPromoPicker(c),
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: active ? BK.live : BK.line),
            ),
            child: Row(children: [
              Icon(active ? Icons.local_offer_rounded : Icons.local_offer_outlined,
                  size: 18, color: active ? BK.live : BK.ink3),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  active ? 'Promo ${c.promo!.label}' : (ready ? 'Pakai promo' : 'Pilih jadwal untuk pakai promo'),
                  style: active ? BKText.bodyMd : BKText.bodyMdN.copyWith(color: ready ? BK.accent : BK.ink3),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (c.checkingPromo)
                const Padding(
                  padding: EdgeInsets.all(10),
                  child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                )
              else if (active) ...[
                Text('− Rp${rupiah(c.promo!.discount)}', style: BKText.bodyMd.copyWith(color: BK.live)),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: 'Lepas promo',
                  icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                  onPressed: () {
                    _promo.clear();
                    c.applyPromo('');
                  },
                ),
              ] else
                const Padding(
                  padding: EdgeInsets.all(8),
                  child: Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
                ),
            ]),
          ),
        ),
        if (c.promo != null && !c.promo!.valid && c.promo!.message.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6, left: 2),
            child: Text(c.promo!.message, style: BKText.captionN.copyWith(color: BK.crit)),
          ),
      ],
    );
  }

  Future<void> _openPromoPicker(CreateBookingController c) async {
    // Promo XOR reward/poin: server menolak bila salah satunya sedang dipakai.
    final blocked = c.hasPoints ? 'Tukar poin sedang dipakai, lepas poin dulu untuk memakai promo.' : null;
    Widget picker(bool dialog) => PosPromoPicker(
          dialog: dialog,
          blockedReason: blocked,
          load: c.availablePromos,
          onApply: (code) async {
            await c.applyPromo(code);
            if (c.promo?.valid ?? false) {
              _promo.text = code.toUpperCase();
              return null;
            }
            return c.promo?.message.isNotEmpty == true ? c.promo!.message : 'Kode promo tidak valid';
          },
        );
    if (context.isTablet) {
      await showDialog<void>(
        context: context,
        barrierColor: Colors.black.withValues(alpha: 0.45),
        builder: (_) => Dialog(
          backgroundColor: Colors.transparent,
          insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 28),
          child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 440), child: picker(true)),
        ),
      );
      return;
    }
    await showAdaptiveSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => picker(false),
    );
  }

  // Baris tebus hadiah stempel (kartu penuh → diskon ber-cap). XOR promo/poin.
  Widget _rewardRow(CreateBookingController c) {
    if (c.hasReward) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: BK.gold.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.gold.withValues(alpha: 0.4)),
        ),
        child: Row(children: [
          const Icon(Icons.redeem_rounded, size: 18, color: BK.gold),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
                '${c.rewardFullyFree ? "Sesi ini gratis 🎉" : "Hadiah stempel"} · −Rp${rupiah(c.rewardDiscount)}',
                style: BKText.bodyMd.copyWith(color: BK.ink, fontWeight: FontWeight.w700)),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            onPressed: () => c.setUseReward(false),
            child: const Text('Lepas'),
          ),
        ]),
      );
    }
    return SizedBox(
      width: double.infinity,
      child: Material(
        color: BK.gold.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: () => c.setUseReward(true),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(children: [
              const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.gold),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c.rewardFullyFree ? 'Tebus: ${c.rewardLabel}' : 'Tebus hadiah stempel',
                      style: BKText.bodyMd.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
                  Text(
                      c.rewardFullyFree
                          ? 'Kartu penuh 🎉 · sesi ini gratis'
                          : 'Kartu penuh 🎉 · potongan Rp${rupiah(c.rewardDiscountPreview)}',
                      style: BKText.captionN.copyWith(color: BK.ink2)),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }

  // Baris tukar poin loyalti (Fase 1b). Poin XOR promo.
  Widget _pointsRow(CreateBookingController c) {
    if (c.hasPoints) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.line),
        ),
        child: Row(
          children: [
            const Icon(Icons.stars_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                'Tukar ${c.pointsToRedeem} poin · −Rp${rupiah(c.pointsDiscount)}',
                style: BKText.bodyMd.copyWith(color: BK.live, fontWeight: FontWeight.w600),
              ),
            ),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.crit,
                side: const BorderSide(color: BK.line),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              ),
              onPressed: () {
                _points.clear();
                c.clearPoints();
              },
              child: const Text('Hapus'),
            ),
          ],
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _points,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  hintText: 'Jumlah poin',
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              ),
              onPressed: () => c.setPointsToRedeem(int.tryParse(_points.text.trim()) ?? 0),
              child: const Text('Pakai', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ],
        ),
        Padding(
          padding: const EdgeInsets.only(top: 6, left: 2),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Saldo ${c.pointsBalance} poin · 1 poin = Rp${rupiah(c.rpPerPoint)}',
                  style: BKText.captionN.copyWith(color: BK.ink2),
                ),
              ),
              if (c.maxRedeemablePoints > 0)
                TextButton(
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    foregroundColor: BK.accent,
                  ),
                  onPressed: () {
                    final max = c.maxRedeemablePoints;
                    _points.text = '$max';
                    c.setPointsToRedeem(max);
                  },
                  child: Text('Pakai maks (${c.maxRedeemablePoints})', style: BKText.bodyMd),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _submitBar(CreateBookingController c) => SafeArea(
    child: Padding(padding: const EdgeInsets.all(16), child: _submitButton(c)),
  );

  // Tombol submit dipakai bersama: bottom bar (HP) & panel ringkasan (tablet).
  // Saat belum lengkap TIDAK di-disable mati - tetap bisa diketuk untuk
  // AUTO-SCROLL ke bagian yang kurang (anti-buntu), dgn gaya muted.
  Widget _submitButton(CreateBookingController c) {
    final ready = c.canSubmit && _name.text.trim().isNotEmpty;
    return FilledButton(
      style: FilledButton.styleFrom(
        backgroundColor: ready ? BK.accent : BK.accentSoft,
        foregroundColor: ready ? Colors.white : BK.accent,
        padding: const EdgeInsets.symmetric(vertical: 15),
      ),
      onPressed: c.submitting
          ? null
          : (ready ? () => _submit(c) : () => _scrollToMissing(c)),
      child: c.submitting
          ? const SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: Colors.white,
              ),
            )
          : Text(
              c.pkg == null
                  ? 'Pilih paket dulu'
                  : (!c.isInterday && c.slot == null)
                  ? 'Pilih slot dulu'
                  : _name.text.trim().isEmpty
                  ? 'Isi nama customer dulu'
                  : 'Buat booking · Rp${rupiah(c.grandTotal)}',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
    );
  }

  // Gulir form kiri ke bagian yang masih kurang - urutan sama dgn label CTA.
  void _scrollToMissing(CreateBookingController c) {
    if (c.pkg == null) {
      _scrollTo(_paketKey);
    } else if (!c.isInterday && c.slot == null) {
      _scrollTo(_scheduleKey);
    } else if (_name.text.trim().isEmpty) {
      _scrollTo(_customerKey);
    }
  }

  /// Dua-panel HANYA di tablet landscape (dikunci per orientasi). Landscape:
  /// form (Expanded) + panel ringkasan menetap di kanan, selebar layar seperti
  /// Kasir. Portrait tablet: form satu kolom di-center & dibatasi lebar biar tak
  /// melar. HP: form apa adanya.
  bool _twoPanel(BuildContext context) =>
      context.isTablet &&
      MediaQuery.orientationOf(context) == Orientation.landscape;

  Widget _wrap(BuildContext context, CreateBookingController c, Widget form) {
    if (_twoPanel(context)) {
      return Row(
        children: [
          Expanded(child: form),
          _summaryPanel(c),
        ],
      );
    }
    if (context.isTablet) {
      // Portrait tablet: center + batasi lebar (Row+Spacer jaga tinggi tetap
      // tight → ListView tak error unbounded height).
      return Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Spacer(),
          SizedBox(width: 620, child: form),
          const Spacer(),
        ],
      );
    }
    return form;
  }

  /// Panel ringkasan menetap (tablet): resource, paket, jadwal ringkas, total,
  /// dan tombol buat-booking. Isi form tetap di kiri.
  Widget _summaryPanel(CreateBookingController c) {
    final r = c.resource;
    final hasSchedule = c.startAt != null && c.endAt != null;
    final canMoney = c.isInterday || c.slot != null;
    String hm(DateTime t) =>
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return Container(
      width: 360,
      decoration: const BoxDecoration(
        color: BK.card,
        border: Border(left: BorderSide(color: BK.line)),
      ),
      child: SafeArea(
        left: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 10),
              child: Text('Ringkasan booking', style: BKText.h2),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
                children: [
                  _sumRow(
                    'Customer',
                    _name.text.trim().isEmpty
                        ? 'Belum diisi'
                        : _name.text.trim(),
                    sub: _phone.text.trim().isEmpty ? null : _phone.text.trim(),
                    muted: _name.text.trim().isEmpty,
                  ),
                  if (r != null)
                    _sumRow(
                      'Resource',
                      r.resourceName,
                      sub: r.category.trim().isEmpty ? null : r.category,
                    ),
                  if (c.pkg != null)
                    _sumRow(
                      'Paket',
                      c.pkg!.name,
                      trailing: 'Rp${rupiah(c.pkg!.price)}/${c.pkg!.unitLabel}',
                    ),
                  const Divider(height: 22, color: BK.line),
                  if (hasSchedule) ...[
                    _sumRow('Tanggal', _fullDate(c.startAt!)),
                    _sumRow('Waktu', '${hm(c.startAt!)} – ${hm(c.endAt!)}'),
                  ] else
                    Text(
                      'Pilih paket & jadwal dulu untuk melihat ringkasan waktu.',
                      style: BKText.captionN.copyWith(
                        color: BK.ink3,
                        height: 1.4,
                      ),
                    ),
                  // Promo + status customer hanya relevan setelah jadwal jelas.
                  if (canMoney) ...[
                    const SizedBox(height: 18),
                    Text(
                      'PROMO (OPSIONAL)',
                      style: BKText.small.copyWith(
                        color: BK.ink3,
                        letterSpacing: 1,
                      ),
                    ),
                    const SizedBox(height: 8),
                    _promoRow(c),
                    if (c.rewardReady && !c.hasPoints && !(c.promo?.valid ?? false)) ...[
                      const SizedBox(height: 8),
                      _rewardRow(c),
                    ],
                    if (c.pointsAvailable && !c.hasReward) ...[
                      const SizedBox(height: 8),
                      _pointsRow(c),
                    ],
                  ],
                ],
              ),
            ),
            // Footer menetap: rincian harga + total + CTA (satu tempat aksi).
            Container(
              decoration: const BoxDecoration(
                border: Border(top: BorderSide(color: BK.line)),
              ),
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (canMoney && c.pkg != null) ...[
                    _row(
                      '${c.pkg!.name} · ${c.duration} ${c.unitLabel}',
                      'Rp${rupiah(c.pkg!.price * c.duration)}',
                    ),
                    for (final a in c.addons.where(
                      (a) => c.selectedAddonIds.contains(a.itemId),
                    ))
                      _row(a.name, 'Rp${rupiah(a.price)}'),
                    if (c.promo?.valid ?? false)
                      _row(
                        'Promo ${c.promo!.label}',
                        '− Rp${rupiah(c.promo!.discount)}',
                        valueColor: BK.live,
                      ),
                    const Divider(height: 18, color: BK.line),
                  ],
                  Row(
                    children: [
                      Text(
                        'Total',
                        style: BKText.bodyN.copyWith(color: BK.ink2),
                      ),
                      const Spacer(),
                      Text(
                        'Rp${rupiah(c.grandTotal)}',
                        style: BKText.h2.copyWith(color: BK.accent),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  _submitButton(c),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _sumRow(
    String label,
    String value, {
    String? sub,
    String? trailing,
    bool muted = false,
  }) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: BKText.captionN.copyWith(color: BK.ink3)),
              const SizedBox(height: 2),
              Text(
                value,
                style: muted
                    ? BKText.bodyStrong.copyWith(
                        color: BK.ink3,
                        fontWeight: FontWeight.w600,
                      )
                    : BKText.bodyStrong,
              ),
              if (sub != null && sub.isNotEmpty) ...[
                const SizedBox(height: 1),
                Text(sub, style: BKText.captionN.copyWith(color: BK.ink3)),
              ],
            ],
          ),
        ),
        if (trailing != null) ...[
          const SizedBox(width: 10),
          Text(
            trailing,
            style: BKText.bodySm.copyWith(
              fontWeight: FontWeight.w800,
              color: BK.accent,
            ),
          ),
        ],
      ],
    ),
  );

  Widget _label(String t) => Padding(
    padding: const EdgeInsets.fromLTRB(2, 16, 2, 8),
    child: Text(
      t,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
    ),
  );

  // Judul step bernomor (mengikuti web: 01 / 02 / 03 …).
  Widget _stepLabel(String num, String title) => Padding(
    padding: const EdgeInsets.fromLTRB(0, 16, 2, 8),
    child: Row(
      children: [
        Container(
          width: 22,
          height: 22,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: BK.accent,
            borderRadius: BorderRadius.circular(BK.r6),
          ),
          child: Text(num, style: BKText.micro.copyWith(color: Colors.white)),
        ),
        const SizedBox(width: 8),
        Text(
          title.toUpperCase(),
          style: BKText.caption.copyWith(
            fontWeight: FontWeight.w800,
            color: BK.ink,
            letterSpacing: 0.8,
          ),
        ),
      ],
    ),
  );

  String _fullDate(DateTime d) =>
      '${_dow(d.weekday)}, ${d.day} ${_month(d.month)} ${d.year}';
  String _month(int m) => const [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ][m - 1];

  // Menit → label manusiawi. 90 → "1j 30m", 60 → "1 jam", 45 → "45 menit".
  String _humanMinutes(int m) {
    if (m <= 0) return '';
    if (m < 60) return '$m menit';
    final h = m ~/ 60, rem = m % 60;
    if (rem == 0) return h == 1 ? '1 jam' : '$h jam';
    return '${h}j ${rem}m';
  }

  // Pilihan durasi sebagai option chips (mengikuti web) - sekali tap, dibatasi
  // ke maksimum yang muat. Hint per-unit hanya untuk unit non-jam (mis. sesi).
  Widget _durationBlock(CreateBookingController c) {
    final perUnit = _humanMinutes(c.unitMinutes);
    // "1 jam = 1 jam" redundan; tampilkan hanya kalau unit bukan jam.
    final showPerUnit =
        !c.isInterday && c.unitLabel != 'jam' && perUnit.isNotEmpty;
    final total = _humanMinutes(c.unitMinutes * c.duration);
    final maxDur = c.maxDuration;
    // #2 - kenapa durasi tak bisa lebih panjang (pengganti ringan timeline).
    // maxDuration sudah menahan konflik; hint ini menjelaskan batasnya.
    final reason = c.maxDurationCapReason;
    final capHint = reason == 'busy'
        ? 'Maks $maxDur ${c.unitLabel}, dibatasi jadwal yang sudah terisi setelahnya.'
        : (reason == 'close' && maxDur <= 3)
        ? 'Maks $maxDur ${c.unitLabel}, sampai jam tutup.'
        : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            _label('DURASI (${c.unitLabel})'),
            const Spacer(),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r20),
              ),
              child: Text(
                'maks $maxDur ${c.unitLabel}',
                style: BKText.small.copyWith(color: BK.accent),
              ),
            ),
          ],
        ),
        SizedBox(
          height: 56,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: maxDur,
            separatorBuilder: (_, i) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final val = i + 1;
              final on = c.duration == val;
              return GestureDetector(
                onTap: () => c.setDuration(val),
                child: Container(
                  width: 62,
                  decoration: BoxDecoration(
                    color: on ? BK.accent : BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(
                      color: on ? BK.accent : BK.line,
                      width: on ? 1.5 : 1,
                    ),
                    boxShadow: on
                        ? [
                            BoxShadow(
                              color: BK.accent.withValues(alpha: .30),
                              blurRadius: 8,
                              offset: const Offset(0, 3),
                            ),
                          ]
                        : null,
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        '$val',
                        style: BKText.h2.copyWith(
                          color: on ? Colors.white : BK.ink,
                          height: 1,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        c.unitLabel,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: on ? Colors.white70 : BK.ink3,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        if (showPerUnit)
          Padding(
            padding: const EdgeInsets.only(top: 8, left: 2),
            child: Text(
              '1 ${c.unitLabel} = $perUnit · total $total',
              style: BKText.captionN,
            ),
          ),
        if (capHint != null)
          Padding(
            padding: const EdgeInsets.only(top: 8, left: 2),
            child: Row(
              children: [
                Icon(
                  reason == 'busy'
                      ? Icons.block_flipped
                      : Icons.nightlight_round,
                  size: 13,
                  color: BK.ink3,
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    capHint,
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _choice(String t, bool on, VoidCallback onTap) => Material(
    color: on ? BK.accentSoft : BK.card,
    borderRadius: BorderRadius.circular(BK.rSm),
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(
          t,
          style: BKText.bodySm.copyWith(color: on ? BK.accent : BK.ink2),
        ),
      ),
    ),
  );

  // Kartu rangkuman jadwal: waktu mulai → selesai (mengikuti web).
  Widget _scheduleSummary(CreateBookingController c) {
    final s = c.startAt!, e = c.endAt!;
    String hm(DateTime t) =>
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.radius),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.schedule, size: 15, color: BK.accent),
                SizedBox(width: 7),
                Text(
                  'RANGKUMAN JADWAL',
                  style: BKText.small.copyWith(
                    fontWeight: FontWeight.w800,
                    color: BK.accent,
                    letterSpacing: 0.8,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'MULAI',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                          color: BK.ink3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(hm(s), style: BKText.h1.copyWith(height: 1)),
                      const SizedBox(height: 3),
                      Text(
                        _fullDate(s),
                        style: BKText.smallN.copyWith(color: BK.ink2),
                      ),
                    ],
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.only(top: 16),
                  child: Icon(
                    Icons.arrow_forward_rounded,
                    size: 16,
                    color: BK.ink3,
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      const Text(
                        'SELESAI',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                          color: BK.ink3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        hm(e),
                        style: BKText.h1.copyWith(color: BK.accent, height: 1),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        _fullDate(e),
                        style: BKText.smallN.copyWith(color: BK.ink2),
                        textAlign: TextAlign.end,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const Divider(height: 22, color: BK.line),
            Row(
              children: [
                const Icon(
                  Icons.check_circle_outline,
                  size: 15,
                  color: BK.live,
                ),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    c.isInterday
                        ? 'Sewa ${c.duration} ${c.unitLabel}'
                        : 'Sesi ${hm(s)}–${hm(e)} · ${_humanMinutes(c.unitMinutes * c.duration)}',
                    style: BKText.captionN.copyWith(
                      fontWeight: FontWeight.w700,
                      color: BK.ink2,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  // Skeleton saat memuat ketersediaan - tinggi mirip picker (tab + label + grid)
  // supaya ganti tanggal tak menyentak layout (dulu spinner tengah bikin melompat).
  Widget _slotSkeleton() {
    Widget box(double h, {double w = double.infinity, double r = BK.rSm}) =>
        Container(
          width: w,
          height: h,
          decoration: BoxDecoration(
            color: BK.card2,
            borderRadius: BorderRadius.circular(r),
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        box(48, r: BK.r14), // faux segmented tab
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            box(12, w: 120, r: BK.r6),
            box(20, w: 70, r: BK.r20),
          ],
        ),
        const SizedBox(height: 10),
        GridView.builder(
          padding: EdgeInsets.zero,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          itemCount: 8,
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 4,
            mainAxisExtent: 42,
            crossAxisSpacing: 8,
            mainAxisSpacing: 8,
          ),
          itemBuilder: (_, i) => box(42),
        ),
      ],
    );
  }

  Widget _slotSection(CreateBookingController c) {
    final slots = c.slots;
    final walkIn = _walkInRow(c);
    if (slots.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          walkIn,
          _label('SLOT MULAI'),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: const Text(
              'Belum ada slot untuk tanggal ini. Coba tanggal lain.',
              style: BKText.bodySmN,
            ),
          ),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        walkIn,
        if (c.slotIsCustom) _customStartChip(c),
        _orPickSlotDivider(),
        BkSlotPicker(
          slots: slots,
          selected: c.slotIsCustom ? null : c.slot,
          spanMinutes: c.unitMinutes * c.duration,
          onSelect: c.selectSlot,
          startMinOverride: c.customStartMin,
          onNextDay: () => c.setDate(DateTime(c.date.year, c.date.month, c.date.day + 1)),
        ),
      ],
    );
  }

  // Pemisah antara aksi walk-in (jam bebas) dan grid slot terjadwal.
  Widget _orPickSlotDivider() => Padding(
    padding: const EdgeInsets.fromLTRB(0, 14, 0, 4),
    child: Row(
      children: [
        const Expanded(child: Divider(height: 1, color: BK.line)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Text(
            'atau pilih slot',
            style: BKText.small.copyWith(color: BK.ink3),
          ),
        ),
        const Expanded(child: Divider(height: 1, color: BK.line)),
      ],
    ),
  );

  // Baris walk-in: "Mulai sekarang" (hari berjalan) + "Jam custom" (time picker).
  // Jam bebas & boleh lewat - endpoint /bookings/manual menerimanya.
  Widget _walkInRow(CreateBookingController c) {
    Widget btn({
      required IconData icon,
      required String text,
      required bool primary,
      required VoidCallback onTap,
    }) {
      return Expanded(
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r10),
          onTap: onTap,
          child: Container(
            height: 44,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: primary ? BK.accentSoft : BK.card,
              borderRadius: BorderRadius.circular(BK.r10),
              border: Border.all(color: primary ? BK.accent : BK.line),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(icon, size: 16, color: primary ? BK.accent : BK.ink2),
                const SizedBox(width: 6),
                Text(
                  text,
                  style: BKText.bodySm.copyWith(
                    color: primary ? BK.accent : BK.ink,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final note = c.packageLockNote;
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Paket dikunci jam/hari (time_lock/day_lock) - paritas form customer.
          if (note.isNotEmpty)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: BK.pendSoft,
                borderRadius: BorderRadius.circular(BK.r10),
              ),
              child: Text(note, style: BKText.bodySm.copyWith(color: BK.gold, fontWeight: FontWeight.w700)),
            ),
          Row(
        children: [
          if (c.isToday) ...[
            btn(
              icon: Icons.play_arrow_rounded,
              text: 'Mulai sekarang',
              primary: true,
              onTap: () {
                if (!c.setStartNow()) {
                  BkToast.error(context, 'Di luar jam paket',
                      subtitle: note.isNotEmpty ? note : 'Jam sekarang tak bisa dipakai paket ini.');
                }
              },
            ),
            const SizedBox(width: 8),
          ],
          btn(
            icon: Icons.schedule_rounded,
            text: 'Jam custom',
            primary: false,
            onTap: () => _pickCustomStart(c),
          ),
        ],
      ),
        ],
      ),
    );
  }

  Future<void> _pickCustomStart(CreateBookingController c) async {
    final now = TimeOfDay.now();
    final picked = await showBkTimePicker(
      context: context,
      initialTime: now,
      helpText: 'Jam mulai walk-in',
      builder: (ctx, child) => MediaQuery(
        data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (picked == null || !mounted) return;
    final ok = c.setCustomStart(picked.hour, picked.minute);
    if (!ok && mounted) {
      BkToast.error(
        context,
        c.packageLockNote.isNotEmpty ? 'Di luar jam paket' : 'Di luar jam operasional',
        subtitle: c.packageLockNote.isNotEmpty
            ? c.packageLockNote
            : 'Pilih jam dalam rentang jam buka tenant.',
      );
    }
  }

  // Chip start custom terpilih (di luar grid) + aksi hapus → balik ke grid.
  Widget _customStartChip(CreateBookingController c) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
      decoration: BoxDecoration(
        color: BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.accent),
      ),
      child: Row(
        children: [
          const Icon(Icons.schedule_rounded, size: 16, color: BK.accent),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Mulai ${c.slot} · jam custom (walk-in)',
              style: BKText.bodySm.copyWith(
                color: BK.accent,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: () {
              if (c.slot != null) c.selectSlot(c.slot!);
            },
            child: const Padding(
              padding: EdgeInsets.all(4),
              child: Icon(Icons.close_rounded, size: 16, color: BK.accent),
            ),
          ),
        ],
      ),
    ),
  );

  Widget _row(String k, String v, {Color valueColor = BK.ink}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 2),
    child: Row(
      children: [
        Expanded(child: Text(k, style: BKText.bodyMdN)),
        Text(v, style: BKText.bodyMd.copyWith(color: valueColor)),
      ],
    ),
  );

  String _hm(DateTime t) =>
      '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  // Baris item ringkasan: nama (+ sub kecil opsional) kiri, nominal tebal kanan.
  // Ritme vertikal konsisten antar item → kartu RINGKASAN terbaca rapi.
  Widget _lineItem(
    String name,
    String amount, {
    String? sub,
    Color? valueColor,
  }) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 7),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                name,
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700),
              ),
              if (sub != null && sub.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(sub, style: BKText.captionN.copyWith(color: BK.ink3)),
              ],
            ],
          ),
        ),
        const SizedBox(width: 12),
        Text(
          amount,
          style: BKText.bodyMd.copyWith(
            fontWeight: FontWeight.w800,
            color: valueColor ?? BK.ink,
          ),
        ),
      ],
    ),
  );

  String _dow(int weekday) =>
      const ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][weekday - 1];
}

/// Bottom sheet pemilih pelanggan dari daftar CRM (cari nama/nomor).
class _CustomerPickerSheet extends StatefulWidget {
  const _CustomerPickerSheet({required this.load});
  final Future<List<Customer>> Function(String q) load;

  @override
  State<_CustomerPickerSheet> createState() => _CustomerPickerSheetState();
}

class _CustomerPickerSheetState extends State<_CustomerPickerSheet> {
  List<Customer>? _all;
  String? _error;
  final _search = TextEditingController();
  String _q = '';
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    final q = _q;
    try {
      final list = await widget.load(q.trim());
      if (q != _q) return; // query sudah berganti
      // Yang baru datang dulu (paling mungkin dicari), lalu nama.
      list.sort((a, b) {
        final la = a.lastVisit, lb = b.lastVisit;
        if (la != null && lb != null) return lb.compareTo(la);
        if (la != null) return -1;
        if (lb != null) return 1;
        return a.name.toLowerCase().compareTo(b.name.toLowerCase());
      });
      if (mounted) setState(() => _all = list);
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  // Nomor dinormalisasi ke bentuk 8xxx agar "0812", "62812", "+62 812" sama.
  static String _digits(String v) {
    var d = v.replaceAll(RegExp(r'\D'), '');
    if (d.startsWith('62')) d = d.substring(2);
    if (d.startsWith('0')) d = d.substring(1);
    return d;
  }

  static String _fmtPhone(String raw) {
    final d = _digits(raw);
    if (d.isEmpty) return raw;
    final local = '0$d';
    final b = StringBuffer();
    for (var i = 0; i < local.length; i++) {
      if (i == 4 || i == 8) b.write('-');
      b.write(local[i]);
    }
    return b.toString();
  }

  static String _ago(DateTime? t) {
    if (t == null) return '';
    final d = DateTime.now().difference(t).inDays;
    if (d <= 0) return 'hari ini';
    if (d == 1) return 'kemarin';
    if (d < 30) return '$d hari lalu';
    if (d < 365) return '${d ~/ 30} bln lalu';
    return '${d ~/ 365} thn lalu';
  }

  void _pick(Customer c) => Navigator.pop(context, (id: c.id, name: c.name, phone: c.phone, tier: c.tier));

  @override
  Widget build(BuildContext context) {
    final q = _q.trim().toLowerCase();
    final qd = _digits(q);
    final items = (_all ?? [])
        .where((c) =>
            q.isEmpty ||
            c.name.toLowerCase().contains(q) ||
            (qd.length >= 3 && _digits(c.phone).contains(qd)))
        .toList();
    final isNumber = qd.length >= 6 && RegExp(r'^[\d\s+\-]+$').hasMatch(q);

    return DraggableScrollableSheet(
      initialChildSize: 0.82,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (context, scroll) => Container(
        decoration: const BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
        ),
        padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
        child: Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 14, 10, 4),
              child: Row(children: [
                const Expanded(child: Text('Pilih pelanggan', style: BKText.title)),
                if (_all != null)
                  Text('${_all!.length} pelanggan', style: BKText.captionN),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close, size: 20, color: BK.ink2),
                ),
              ]),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
              child: TextField(
                controller: _search,
                autofocus: true,
                textInputAction: TextInputAction.search,
                onChanged: (v) {
                  setState(() => _q = v);
                  _debounce?.cancel();
                  _debounce = Timer(const Duration(milliseconds: 250), _fetch);
                },
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w600),
                decoration: InputDecoration(
                  hintText: 'Cari nama atau No. WhatsApp',
                  filled: true,
                  fillColor: BK.card,
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(vertical: 13),
                  prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                  suffixIcon: _q.isEmpty
                      ? null
                      : IconButton(
                          icon: const Icon(Icons.cancel, size: 18, color: BK.ink3),
                          onPressed: () => setState(() {
                            _search.clear();
                            _q = '';
                          }),
                        ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.r14),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.r14),
                    borderSide: const BorderSide(color: BK.accent, width: 1.5),
                  ),
                ),
              ),
            ),
            if (_all != null && q.isEmpty && items.isNotEmpty)
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 2, 20, 6),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text('TERAKHIR DATANG',
                      style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
                ),
              ),
            Expanded(
              child: _error != null
                  ? Center(child: Text('Gagal memuat: $_error', style: const TextStyle(color: BK.crit)))
                  : _all == null
                      ? const LoadingList()
                      : items.isEmpty
                          ? _empty(q, isNumber)
                          : ListView.builder(
                              controller: scroll,
                              padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
                              itemCount: items.length,
                              itemBuilder: (_, i) => _row(items[i]),
                            ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(Customer c) {
    final initial = c.name.trim().isNotEmpty ? c.name.trim()[0].toUpperCase() : '?';
    final meta = [
      if (c.sessions > 0) '${c.sessions}× datang',
      if (c.lastVisit != null) _ago(c.lastVisit),
    ].join(' · ');
    return InkWell(
      onTap: () => _pick(c),
      borderRadius: BorderRadius.circular(BK.r14),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
        child: Row(children: [
          CircleAvatar(
            radius: 20,
            backgroundColor: BK.accentSoft,
            child: Text(initial,
                style: const TextStyle(color: BK.accent, fontWeight: FontWeight.w800, fontSize: 15)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.name,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd.copyWith(fontSize: 14)),
              const SizedBox(height: 2),
              Text(_fmtPhone(c.phone), style: BKText.captionN),
            ]),
          ),
          if (meta.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(left: 8),
              child: Text(meta, style: BKText.hint.copyWith(color: BK.ink3)),
            ),
          const Icon(Icons.chevron_right, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }

  // Tak ketemu → tawarkan pakai teks pencarian sbg pelanggan baru.
  Widget _empty(String q, bool isNumber) {
    return ListView(padding: const EdgeInsets.all(24), children: [
      const Icon(Icons.person_search_outlined, size: 40, color: BK.ink3),
      const SizedBox(height: 8),
      Text(q.isEmpty ? 'Belum ada pelanggan' : 'Tidak ada yang cocok dengan "$_q"',
          textAlign: TextAlign.center, style: BKText.bodyMd),
      if (q.isNotEmpty) ...[
        const SizedBox(height: 14),
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 13)),
          onPressed: () => Navigator.pop(context, (
            id: '',
            name: isNumber ? '' : _q.trim(),
            phone: isNumber ? _q.trim() : '',
            tier: '',
          )),
          icon: const Icon(Icons.person_add_alt_1, size: 18),
          label: Text(isNumber ? 'Pakai nomor ini (pelanggan baru)' : 'Pakai nama ini (pelanggan baru)',
              style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
      ],
    ]);
  }
}

/// Kartu resource di grid pemilihan (step 1 buat booking). Layout & gaya
/// seragam dengan katalog kasir (`_MenuCard`): thumbnail persegi + nama +
/// harga. Beda: tanpa stepper qty - ketuk = pilih resource. Kategori tampil
/// sebagai chip mungil di atas gambar.
class _ResourceCard extends StatelessWidget {
  final ResourceEntry r;
  final VoidCallback onTap;
  const _ResourceCard(this.r, this.onTap);

  @override
  Widget build(BuildContext context) {
    final prices = r.packages.map((p) => p.price).toList()..sort();
    // Ringkas (Rp250rb) agar muat sebaris dgn pill jumlah paket di HP.
    String short(int v) => v >= 1000000 && v % 100000 == 0
        ? 'Rp${(v / 1000000).toStringAsFixed(v % 1000000 == 0 ? 0 : 1).replaceAll('.', ',')}jt'
        : v >= 1000 && v % 1000 == 0
        ? 'Rp${v ~/ 1000}rb'
        : 'Rp${rupiah(v)}';
    final priceLabel = prices.isEmpty
        ? '-'
        : prices.length == 1
        ? short(prices.first)
        : 'mulai ${short(prices.first)}';
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.radius),
      child: BKCard(
        padding: EdgeInsets.zero,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              children: [
                ClipRRect(
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(BK.radius),
                  ),
                  child: AspectRatio(
                    aspectRatio: 16 / 10,
                    child: r.hasImage
                        ? CachedNetworkImage(
                            imageUrl: cdnImage(r.imageUrl, width: 320),
                            fit: BoxFit.cover,
                            fadeInDuration: const Duration(milliseconds: 150),
                            placeholder: (ctx, _) =>
                                _ResThumb(label: r.resourceName, category: r.category, loading: true),
                            errorWidget: (ctx, _, _) =>
                                _ResThumb(label: r.resourceName, category: r.category),
                          )
                        : _ResThumb(label: r.resourceName, category: r.category),
                  ),
                ),
                if (r.category.trim().isNotEmpty)
                  Positioned(
                    left: 8,
                    top: 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: BK.scrimStrong,
                        borderRadius: BorderRadius.circular(BK.rPill),
                      ),
                      child: Text(
                        r.category.trim(),
                        style: BKText.label.copyWith(
                          color: Colors.white,
                          letterSpacing: .2,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 12, 11),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.resourceName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyMd.copyWith(
                        fontWeight: FontWeight.w800,
                        height: 1.2,
                      ),
                    ),
                    const Spacer(),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            priceLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.bodySm.copyWith(
                              fontWeight: FontWeight.w800,
                              color: BK.accent,
                            ),
                          ),
                        ),
                        if (r.packages.isNotEmpty)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                            decoration: BoxDecoration(
                              color: BK.card2,
                              borderRadius: BorderRadius.circular(BK.rPill),
                            ),
                            child: Text(
                              '${r.packages.length} paket',
                              style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2),
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Placeholder thumbnail resource tanpa gambar (atau saat memuat): inisial nama
/// di atas latar aksen lembut. Selaras dengan placeholder katalog kasir.
class _ResThumb extends StatelessWidget {
  final String label;
  final String category;
  final bool loading;
  const _ResThumb({required this.label, this.category = '', this.loading = false});

  // Nada lembut per kategori (stabil dari hash) - kartu sekategori serasi,
  // antar kategori mudah dibedakan. Hanya token BK (design guard).
  static const _tones = [
    (BK.accentSoft, BK.accent),
    (BK.liveSoft, BK.live),
    (BK.pendSoft, BK.pend),
    (BK.card2, BK.ink2),
  ];

  // Penanda pendek & unik: buang kata kategori ("BACKDROP BROWN" → "BR"),
  // kata akhir pendek dipakai utuh ("STUDIO 2A" → "2A").
  String _initialsFor(String cat) {
    final c = cat.trim().toLowerCase();
    var words = label.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    final rest = words.where((w) => w.toLowerCase() != c).toList();
    if (rest.isNotEmpty) words = rest;
    if (words.isEmpty) return '?';
    final last = words.last;
    if (last.length <= 3) return last.toUpperCase();
    final first = words.first;
    return first.substring(0, first.length >= 2 ? 2 : 1).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    // Saat memuat gambar → shimmer (bukan spinner) agar selaras bahasa skeleton
    // app & terasa lebih halus.
    if (loading) {
      return const BKSkeleton(
        width: double.infinity,
        height: double.infinity,
        radius: 0,
      );
    }
    final key = (category.trim().isNotEmpty ? category : label).toLowerCase();
    final tone = _tones[key.codeUnits.fold<int>(0, (a, c) => a + c) % _tones.length];
    return Container(
      color: tone.$1,
      child: Stack(
        children: [
          Positioned(
            right: -14,
            bottom: -18,
            child: Icon(Icons.meeting_room_outlined, size: 92, color: tone.$2.withValues(alpha: 0.10)),
          ),
          Center(
            child: Text(
              _initialsFor(category),
              style: BKText.h1.copyWith(fontSize: 26, color: tone.$2, letterSpacing: .5),
            ),
          ),
        ],
      ),
    );
  }
}
