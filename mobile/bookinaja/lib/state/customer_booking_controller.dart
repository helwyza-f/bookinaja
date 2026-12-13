import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/booking_question.dart';
import '../models/catalog.dart';
import '../models/admin_resource.dart' show defaultUnitMinutes;
import '../models/discovery.dart';
import '../models/price_units.dart';
import '../repositories/customer_reservation_repository.dart';
import '../utils/slot_engine.dart';

/// Alur booking customer untuk SATU resource: pilih paket → tanggal → slot →
/// durasi → promo → buat booking. Jam operasional dari profil tenant; server
/// tetap memvalidasi ulang. Logika slot/durasi mengikuti sisi admin.
class CustomerBookingController extends ChangeNotifier {
  CustomerBookingController(
    this._repo, {
    required this.tenant,
    required this.resource,
    DateTime? initialDate,
    int? initialStartMin,
  }) {
    final window = operatingWindow(
      tenant.openTime,
      tenant.closeTime,
      is24h: tenant.is24h,
    );
    _openMin = window.open;
    _closeMin = window.close;
    if (initialDate != null) date = _dateOnly(initialDate);
    _pendingStartMin = initialStartMin; // dari slot yg di-tap di PDP (peek)
    // Pre-select paket pertama (backend urutkan is_default dulu) agar JADWAL
    // langsung muncul & slot peek dari PDP bisa dikonsumsi. User tetap bisa
    // ganti paket lewat pemilih di atas. (Dulu hanya auto-pilih saat 1 paket →
    // booking dari peek jadi kosong ketika paket >1.)
    if (packages.isNotEmpty) pkg = packages.first;
    unawaited(_loadPoints());
    unawaited(_loadQuestions());
  }

  // Pertanyaan booking tenant (null = belum/ gagal dimuat → tak dikirim,
  // server tak menegakkan wajib) + jawaban + pesan bebas customer.
  List<BookingQuestion>? _questions;
  List<BookingQuestion> get questions => _questions ?? const [];
  Map<String, AnswerDraft> answers = {};
  bool showQuestionErrors = false;
  String customerNote = '';

  Future<void> _loadQuestions() async {
    _questions = await _repo.fetchBookingQuestions(resource.id);
    notifyListeners();
  }

  void setAnswers(Map<String, AnswerDraft> next) {
    answers = next;
    notifyListeners();
  }

  /// Label pertanyaan wajib pertama yang belum diisi (nyalakan tanda error).
  String? checkQuestions() {
    final m = missingRequiredAnswer(questions, answers);
    if (m != null) {
      showQuestionErrors = true;
      notifyListeners();
    }
    return m;
  }
  final CustomerReservationRepository _repo;
  final TenantProfile tenant;
  final TenantResource resource;

  // Nomor HP customer login (bila ada) → dikirim ke preview agar harga member &
  // pasangan BOGO ter-resolve sebelum konfirmasi. Diisi dari layar.
  String customerPhone = '';

  List<TenantPackage> get packages => resource.bookablePackages;

  int _openMin = 8 * 60;
  int _closeMin = 22 * 60;
  // Tenant tutup pada tanggal terpilih (hari libur / weekday tutup). Diisi dari
  // endpoint availability per-tanggal; bila true → tak ada slot.
  bool _dayClosed = false;
  bool get isClosedDay => _dayClosed;

  TenantPackage? pkg;
  DateTime date = DateTime.now();
  List<BusySlot> _busy = const [];
  // Granularitas jam-mulai (menit) dari resource. Default 30; server bisa timpa.
  int _slotIntervalMin = 0; // 0 = Auto (step ikut durasi)
  bool busyLoading = false;
  // Jam-mulai (menit) yg dibawa dari slot yg di-tap di PDP; dikonsumsi sekali
  // setelah availability termuat → pre-select slot itu di flow.
  int? _pendingStartMin;
  String? slot; // "HH:mm"
  int duration = 1;

  ({bool valid, int discount, int finalAmount, String label, String message})?
  promo;
  bool checkingPromo = false;
  String promoCodeApplied = '';

  // Tukar poin loyalti (Fase 1b). Poin XOR promo. Saldo diambil sekali saat init
  // (hanya customer login + program tipe poin). Diskon dihitung client utk tampilan;
  // server membatasi otentik saat create.
  bool pointsAvailable = false;
  int pointsBalance = 0;
  int rpPerPoint = 0;
  int minRedeemPoints = 0; // ambang minimal poin per penukaran (0 = bebas)
  int pointsToRedeem = 0; // poin yang dipilih customer utk ditukar (0 = tak pakai)
  bool get hasPoints => pointsToRedeem > 0;

  // Tebus hadiah stempel (kartu penuh → diskon ber-cap reward_value). XOR promo/poin.
  bool rewardReady = false; // kartu stempel penuh & nilai hadiah diset
  int rewardValue = 0; // nilai diskon hadiah (cap)
  String rewardLabel = '';
  bool useReward = false; // customer memilih tebus hadiah
  bool get hasReward => useReward && rewardReady;

  /// Diskon rupiah dari tebus hadiah = min(nilai hadiah, subtotal efektif).
  int get rewardDiscount {
    if (!hasReward || rewardValue <= 0) return 0;
    final sub = preview?.grandTotal ?? total;
    return rewardValue < sub ? rewardValue : sub;
  }

  /// Potongan hadiah untuk preview (tak bergantung useReward) agar tombol
  /// "tebus" menampilkan nilai nyata = min(nilai hadiah, subtotal).
  int get rewardDiscountPreview {
    if (!rewardReady || rewardValue <= 0) return 0;
    final sub = preview?.grandTotal ?? total;
    return rewardValue < sub ? rewardValue : sub;
  }

  /// true bila hadiah menutup penuh tagihan - untuk copy "sesi ini gratis"
  /// vs "potongan RpX". Tak bergantung useReward agar tombol pun akurat.
  bool get rewardFullyFree {
    final sub = preview?.grandTotal ?? total;
    return rewardReady && rewardValue > 0 && sub > 0 && rewardValue >= sub;
  }

  /// Pilih/lepas tebus hadiah (XOR poin+promo).
  void setUseReward(bool v) {
    useReward = v && rewardReady;
    if (useReward) {
      pointsToRedeem = 0;
      promo = null;
      promoCodeApplied = '';
    }
    notifyListeners();
    _schedulePreview();
  }

  /// Ambang efektif: minimal poin yang valid ditukar sekali (>=1).
  int get effectiveMinRedeem => minRedeemPoints > 0 ? minRedeemPoints : 1;

  /// Benar bila tukar poin benar-benar bisa dipakai di booking ini - saldo &
  /// tagihan sama-sama memenuhi ambang minimum. Jadi gate tampilnya seksi tukar.
  bool get canRedeemPoints => pointsAvailable && maxRedeemablePoints >= effectiveMinRedeem;

  /// Diskon rupiah dari tukar poin = poin × nilai tukar. `pointsToRedeem` sudah
  /// di-clamp ke saldo & subtotal saat dipilih (setPointsToRedeem), jadi nilai ini
  /// selalu valid & tersedia seketika (tak menunggu preview server yg debounce).
  int get pointsDiscount {
    if (pointsToRedeem <= 0 || rpPerPoint <= 0) return 0;
    return pointsToRedeem * rpPerPoint;
  }

  /// Poin maksimum yang berguna (dibatasi saldo & subtotal / nilai tukar). Hanya
  /// dihitung saat belum terpasang → preview masih subtotal penuh (pra-poin).
  int get maxRedeemablePoints {
    if (!pointsAvailable || rpPerPoint <= 0) return 0;
    final sub = preview?.grandTotal ?? total;
    final byBill = sub ~/ rpPerPoint;
    return pointsBalance < byBill ? pointsBalance : byBill;
  }

  bool submitting = false;
  String? submitError;
  Object? submitException;

  // Preview server-authoritative (total + DP). Null sampai slot dipilih.
  BookingPreview? preview;
  bool previewing = false;
  Timer? _previewDebounce;
  int _previewVersion = 0;
  bool previewFailed = false;
  bool pricingRuleSeen = false;

  /// Total yang ditampilkan: pakai server bila tersedia (sudah net promo+poin),
  /// else estimasi client dikurangi diskon poin.
  int get displayTotal {
    if (preview != null) return preview!.grandTotal;
    final t = grandTotal - pointsDiscount;
    return t < 0 ? 0 : t;
  }

  /// Nominal yang dibayar sekarang (DP bila ada, else total). Null sebelum preview.
  int? get amountDueNow => preview?.amountDueNow;

  bool get hasDeposit => preview?.hasDeposit ?? false;

  /// Mode pembayaran dari preview: none (bayar nanti) | partial (DP) | full.
  String get paymentMode => preview?.paymentMode.toLowerCase() ?? '';

  /// Perlu bayar di muka sekarang (DP/lunas)? Mode "none" = bayar di tempat.
  bool get payNow => paymentMode == 'partial' || paymentMode == 'full';

  /// Paket inter-hari (hari/minggu/bulan/tahun): tanpa slot jam, mulai di jam
  /// buka tenant pada tanggal terpilih - sama seperti web & sisi admin.
  bool get isInterday => pkg?.isInterday ?? false;

  /// Jadwal sudah lengkap: paket inter-hari cukup tanggal, lainnya butuh slot.
  bool get hasSchedule => pkg != null && (isInterday || slot != null);

  /// Jam mulai inter-hari (jam buka) hari ini sudah lewat → server menolak.
  bool get interdayStartPast {
    if (!isInterday || !isToday) return false;
    final now = DateTime.now();
    return now.hour * 60 + now.minute >= _openMin;
  }

  /// Rentang terpilih bentrok (dari preview server, sepanjang durasi).
  bool get rangeConflict => preview?.rangeConflict ?? false;

  int get unitMinutes {
    final minutes = pkg?.unitDuration ?? 0;
    if (minutes > 0) return minutes;
    return defaultUnitMinutes(pkg?.priceUnit ?? 'hour');
  }

  /// Jam buka tenant (HH:mm) pada tanggal terpilih - untuk teks jadwal inter-hari.
  String get openTimeLabel =>
      '${(_openMin ~/ 60 % 24).toString().padLeft(2, '0')}:${(_openMin % 60).toString().padLeft(2, '0')}';

  String get unitLabel => pkg?.unitLabel ?? 'jam';

  /// Add-on resource (itemType add_on) - di luar bookablePackages. Bisa dipilih
  /// bersama paket utama, seperti sisi admin.
  List<TenantPackage> get addons => resource.addons;

  final Set<String> selectedAddonIds = {};

  int get addonTotal => addons
      .where((a) => selectedAddonIds.contains(a.id))
      .fold(0, (sum, a) => sum + a.price);

  void toggleAddon(String id) {
    if (!selectedAddonIds.remove(id)) selectedAddonIds.add(id);
    // Subtotal berubah → promo lama (divalidasi thd subtotal lama) tak lagi
    // valid. Reset seperti sisi admin agar grandTotal tidak basi.
    _resetPromo();
    notifyListeners();
    _schedulePreview();
  }

  /// item_ids untuk booking: paket utama dulu, lalu add-on terpilih (urutan
  /// penting - backend menganggap indeks 0 sebagai paket utama).
  List<String> get _itemIds => [
    if (pkg != null) pkg!.id,
    ...addons.where((a) => selectedAddonIds.contains(a.id)).map((a) => a.id),
  ];

  int get total => (pkg == null ? 0 : pkg!.price * duration) + addonTotal;
  int get grandTotal => (promo?.valid ?? false) ? promo!.finalAmount : total;

  bool get isToday =>
      date.year == DateTime.now().year &&
      date.month == DateTime.now().month &&
      date.day == DateTime.now().day;

  int get maxDuration {
    if (pkg != null && isInterday) return maxInterdayUnits(pkg!.priceUnit);
    if (pkg == null || slot == null) return 1;
    return maxUnitsFrom(
      startMin: _selStartMin(), // menit-mentah (overnight → ≥24j)
      closeMin: _closeMin,
      stepMin: unitMinutes,
      busy: _busy,
    );
  }

  /// Apa yang membatasi [maxDuration]: 'busy' (slot terisi berikutnya) atau
  /// 'close' (jam tutup). Untuk hint di bawah pilihan durasi (selaras admin).
  String get maxDurationCapReason {
    if (pkg == null || slot == null || isInterday) return 'none';
    final startMin = _selStartMin();
    final closeRoom = _closeMin - startMin;
    final nextBusy = _busy
        .where((b) => b.startMin > startMin)
        .fold<int?>(
          null,
          (m, b) => m == null || b.startMin < m ? b.startMin : m,
        );
    final busyRoom = nextBusy == null ? null : nextBusy - startMin;
    if (busyRoom != null && busyRoom <= closeRoom) return 'busy';
    return 'close';
  }

  // Menit-mentah slot terpilih (cari di daftar slot; overnight → ≥24j).
  int _selStartMin() {
    for (final s in slots) {
      if (s.label == slot) return s.startMin;
    }
    return hmToMin(slot ?? '');
  }

  /// Slot mulai (per 1 unit) + status. Dihitung lewat slot-engine bersama.
  List<DaySlot> get slots {
    if (pkg == null || _dayClosed || isInterday) return const [];
    return buildDaySlots(
      openMin: _openMin,
      closeMin: _closeMin,
      stepMin: unitMinutes,
      startStepMin:
          _slotIntervalMin, // granularitas jam-mulai terpisah dari durasi
      date: date,
      busy: _busy,
    );
  }

  DateTime _startLocal() {
    if (isInterday) {
      return DateTime(date.year, date.month, date.day)
          .add(Duration(minutes: _openMin));
    }
    // Menit-mentah + Duration → slot dini hari (≥24j) jatuh ke tanggal berikutnya.
    return DateTime(
      date.year,
      date.month,
      date.day,
    ).add(Duration(minutes: _selStartMin()));
  }

  DateTime? get startAt => hasSchedule ? _startLocal() : null;
  DateTime? get endAt {
    final s = startAt;
    if (s == null) return null;
    return bookingEndAt(s, pkg?.priceUnit ?? 'hour', unitMinutes, duration);
  }

  bool get canSubmit =>
      hasSchedule &&
      !submitting &&
      !rangeConflict &&
      !(isInterday && (_dayClosed || interdayStartPast));

  Future<void> selectPackage(TenantPackage p) async {
    _previewVersion++;
    pkg = p;
    slot = null;
    duration = 1;
    _resetPromo();
    preview = null;
    previewing = false;
    previewFailed = false;
    _previewDebounce?.cancel();
    notifyListeners();
    await _loadAvailability();
  }

  Future<void> setDate(DateTime d) async {
    _previewVersion++;
    date = d;
    slot = null;
    _resetPromo();
    preview = null;
    previewing = false;
    previewFailed = false;
    _previewDebounce?.cancel();
    notifyListeners();
    if (pkg != null) await _loadAvailability();
  }

  @override
  void dispose() {
    _previewVersion++;
    _previewDebounce?.cancel();
    super.dispose();
  }

  void selectSlot(String s) {
    slot = s;
    if (duration > maxDuration) duration = 1;
    _resetPromo();
    notifyListeners();
    _schedulePreview();
  }

  void setDuration(int n) {
    duration = n.clamp(1, maxDuration);
    _resetPromo();
    notifyListeners();
    _schedulePreview();
  }

  /// Jadwalkan refresh preview (debounce) setelah pilihan berubah.
  void _schedulePreview() {
    final version = ++_previewVersion;
    _previewDebounce?.cancel();
    previewFailed = false;
    if (!hasSchedule) {
      preview = null; // clear hanya saat tak ada pilihan
      previewing = false;
      return;
    }
    // JANGAN null-kan preview lama → mencegah CTA "kedip" (jatuh ke estimasi
    // client tanpa info DP, lalu balik lagi saat server balas). Nilai lama tetap
    // tampil sampai hasil baru tiba, lalu diganti sekali.
    previewing = true;
    _previewDebounce = Timer(
      const Duration(milliseconds: 300),
      () => _refreshPreview(version),
    );
  }

  Future<void> _refreshPreview(int version) async {
    if (!hasSchedule) return;
    notifyListeners();
    try {
      final res = await _repo.preview(
        resourceId: resource.id,
        itemIds: _itemIds,
        startLocal: _startLocal(),
        durationUnits: duration,
        promoCode: (promo?.valid ?? false) ? promoCodeApplied : '',
        customerPhone: customerPhone,
        loyaltyPoints: hasPoints ? pointsToRedeem : 0,
        loyaltyReward: hasReward,
      );
      if (version == _previewVersion) {
        preview = res;
        if (res.hasRuleEffect) pricingRuleSeen = true;
      }
    } catch (_) {
      if (version == _previewVersion) previewFailed = true;
    }
    if (version != _previewVersion) return;
    previewing = false;
    notifyListeners();
  }

  Future<void> _loadAvailability() async {
    busyLoading = true;
    notifyListeners();
    try {
      final res = await _repo.availability(resource.id, date);
      _busy = res.busy;
      _slotIntervalMin = res.intervalMin;
      _dayClosed = res.isClosed;
      // Window per-tanggal dari server (jadwal per-hari + hari libur). Bila
      // server tak mengirim (klien/endpoint lama), pertahankan window global.
      if (res.openTime.isNotEmpty || res.closeTime.isNotEmpty || res.is24h) {
        final window = operatingWindow(
          res.openTime,
          res.closeTime,
          is24h: res.is24h,
        );
        _openMin = window.open;
        _closeMin = window.close;
      }
    } catch (_) {
      _busy = const [];
    }
    busyLoading = false;
    _consumePendingSlot();
    notifyListeners();
    // Inter-hari tak punya slot → jadwal langsung lengkap; segarkan preview.
    if (isInterday) _schedulePreview();
  }

  /// Pre-select slot yg dibawa dari PDP (peek) sekali availability termuat.
  /// Hanya bila slotnya benar-benar ada, tersedia & belum lewat - kalau tidak,
  /// diam (fallback ke perilaku pilih manual, tanpa regresi).
  void _consumePendingSlot() {
    final target = _pendingStartMin;
    if (target == null || pkg == null) return;
    _pendingStartMin = null;
    for (final s in slots) {
      if (s.startMin == target && s.available && !s.past) {
        slot = s.label;
        if (duration > maxDuration) duration = 1;
        _schedulePreview();
        return;
      }
    }
  }

  Future<void> applyPromo(String code) async {
    final trimmed = code.trim();
    if (trimmed.isEmpty || !hasSchedule) {
      promo = null;
      notifyListeners();
      return;
    }
    checkingPromo = true;
    notifyListeners();
    try {
      final res = await _repo.promoPreview(
        code: trimmed.toUpperCase(),
        tenantId: tenant.id,
        resourceId: resource.id,
        startLocal: _startLocal(),
        subtotal: total,
      );
      promo = res;
      promoCodeApplied = res.valid ? trimmed.toUpperCase() : '';
      if (res.valid) pointsToRedeem = 0; // promo XOR poin
    } catch (_) {
      promo = (
        valid: false,
        discount: 0,
        finalAmount: total,
        label: '',
        message: 'Gagal memvalidasi promo.',
      );
      promoCodeApplied = '';
    }
    checkingPromo = false;
    notifyListeners();
    _schedulePreview();
  }

  void _resetPromo() {
    promo = null;
    promoCodeApplied = '';
    pointsToRedeem = 0; // subtotal berubah → tukar poin di-reset (clamp bisa basi)
    useReward = false; // subtotal berubah → tebus hadiah di-reset
  }

  /// Ambil saldo poin customer di tenant ini (sekali saat init). No-op bila
  /// belum login / program bukan poin.
  Future<void> _loadPoints() async {
    try {
      final info = await _repo.pointsAtTenant(tenant.id);
      pointsAvailable = info.available;
      pointsBalance = info.balance;
      rpPerPoint = info.rpPerPoint;
      minRedeemPoints = info.minRedeemPoints;
      rewardReady = info.rewardReady;
      rewardValue = info.rewardValue;
      rewardLabel = info.rewardLabel;
      notifyListeners();
    } catch (_) {
      // abaikan - opsi tukar poin tak muncul
    }
  }

  /// Pilih jumlah poin yang ditukar (clamp ke maksimum berguna). Poin XOR promo.
  void setPointsToRedeem(int points) {
    final max = maxRedeemablePoints;
    var p = points;
    if (p < 0) p = 0;
    if (p > max) p = max;
    // Di bawah ambang minimum tidak sah → anggap tak menukar (0).
    if (p > 0 && p < effectiveMinRedeem) p = 0;
    pointsToRedeem = p;
    if (p > 0) {
      promo = null; // poin XOR promo
      promoCodeApplied = '';
    }
    notifyListeners();
    _schedulePreview(); // DP + total ikut net poin (server-authoritative)
  }

  void clearPoints() {
    pointsToRedeem = 0;
    notifyListeners();
    _schedulePreview();
  }

  /// Buat booking. Kembalikan hasil (id) atau null bila gagal.
  Future<CreatedBooking?> submit({
    required String customerName,
    required String customerPhone,
  }) async {
    if (!canSubmit || pkg == null) return null;
    submitting = true;
    submitError = null;
    submitException = null;
    notifyListeners();
    try {
      final created = await _repo.createBooking(
        tenantSlug: tenant.slug,
        resourceId: resource.id,
        customerName: customerName,
        customerPhone: customerPhone,
        itemIds: _itemIds,
        startLocal: _startLocal(),
        durationUnits: duration,
        promoCode: (promo?.valid ?? false) ? promoCodeApplied : '',
        loyaltyPoints: hasPoints ? pointsToRedeem : 0,
        loyaltyReward: hasReward,
        formAnswers: _questions == null ? null : answersPayload(questions, answers),
        customerNote: customerNote,
      );
      submitting = false;
      notifyListeners();
      return created;
    } catch (e) {
      submitError = e.toString();
      submitException = e;
      submitting = false;
      notifyListeners();
      return null;
    }
  }

  DateTime _dateOnly(DateTime d) => DateTime(d.year, d.month, d.day);
}
