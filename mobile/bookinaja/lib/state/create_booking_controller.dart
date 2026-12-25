import '../models/booking_question.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/booking.dart';
import '../models/catalog.dart';
import '../repositories/catalog_repository.dart';
import '../repositories/booking_repository.dart';
import '../repositories/customer_reservation_repository.dart'
    show BookingPreview;
import '../repositories/customers_repository.dart';
import '../models/customer.dart';
import '../models/price_units.dart';
import '../utils/slot_engine.dart';
import 'async_value.dart';
import '../models/pos_promo_option.dart';

/// Status validasi nomor WA di form booking (mengikuti flow customer web).
enum PhoneStatus { idle, validating, valid, invalid }

/// Flow buat booking: resource → paket → tanggal → slot → durasi → addon → submit.
class CreateBookingController extends ChangeNotifier {
  CreateBookingController(
    this._catalog,
    this._bookings,
    this._customers, {
    this.initialResourceId = '',
    this.initialStartMin,
    required bool Function() pricingFeatureEnabled,
  }) : _pricingFeatureEnabled = pricingFeatureEnabled,
       _prefillStartMin = initialStartMin;
  final CatalogRepository _catalog;
  final BookingRepository _bookings;
  final CustomersRepository _customers;
  final bool Function() _pricingFeatureEnabled;

  /// Resource yang langsung dipilih (dari Ops "Mulai"). Kosong = pilih manual.
  final String initialResourceId;

  /// Jam mulai (menit) yang di-tap dari Okupansi. Diterapkan sekali saat paket
  /// pertama dipilih; kalau slot-nya tak tersedia, pilihan jam dibiarkan manual.
  final int? initialStartMin;
  int? _prefillStartMin;

  // Jam operasional (menit) - diisi dari profil tenant saat load(). Server tetap validasi.
  int _openMin = 8 * 60;
  int _closeMin = 24 * 60;
  String _tenantId = ''; // untuk preview promo

  /// Alur booking tenant: mulai dari paket (true) atau dari ruang.
  bool packageFirst = false;

  /// Pelanggan terdeteksi dari nomor WA (CRM). Null kalau baru.
  ({String id, String name, String tier})? foundCustomer;

  // Tukar poin loyalti (Fase 1b). Poin XOR promo. Saldo diambil saat pelanggan
  // terdeteksi (butuh id). Diskon dihitung client utk tampilan; server otentik.
  bool pointsAvailable = false;
  int pointsBalance = 0;
  int rpPerPoint = 0;
  int pointsToRedeem = 0;
  bool get hasPoints => pointsToRedeem > 0;

  // Tebus hadiah stempel (kartu penuh → diskon ber-cap). XOR promo/poin.
  bool rewardReady = false;
  int rewardValue = 0;
  String rewardLabel = '';
  bool useReward = false;
  bool get hasReward => useReward && rewardReady;

  int get rewardDiscount {
    if (!hasReward || rewardValue <= 0) return 0;
    final sub = effectiveBase;
    return rewardValue > sub ? sub : rewardValue;
  }

  /// Potongan hadiah untuk preview (tak bergantung useReward) agar tombol
  /// "tebus" menampilkan nilai nyata = min(nilai hadiah, subtotal).
  int get rewardDiscountPreview {
    if (!rewardReady || rewardValue <= 0) return 0;
    final sub = effectiveBase;
    return rewardValue > sub ? sub : rewardValue;
  }

  /// true bila hadiah menutup penuh tagihan (potongan = seluruh subtotal) -
  /// untuk copy "sesi ini gratis" vs "potongan RpX". Pakai subtotal/ nilai
  /// hadiah langsung (tak bergantung useReward) agar tombol pun akurat.
  bool get rewardFullyFree {
    final sub = effectiveBase;
    return rewardReady && rewardValue > 0 && sub > 0 && rewardValue >= sub;
  }

  void setUseReward(bool v) {
    useReward = v && rewardReady;
    if (useReward) pointsToRedeem = 0;
    notifyListeners();
  }

  int get pointsDiscount {
    if (pointsToRedeem <= 0 || rpPerPoint <= 0) return 0;
    final sub = effectiveBase;
    final disc = pointsToRedeem * rpPerPoint;
    return disc > sub ? sub : disc;
  }

  int get maxRedeemablePoints {
    if (!pointsAvailable || rpPerPoint <= 0) return 0;
    final byBill = effectiveBase ~/ rpPerPoint;
    return pointsBalance < byBill ? pointsBalance : byBill;
  }

  // Status validasi nomor WA + apakah pelanggan lama (mengikuti web).
  PhoneStatus phoneStatus = PhoneStatus.idle;
  bool isReturning = false;

  /// Nomor terdaftar & punya nama tersimpan → nama dikunci (backend memakai
  /// nama tersimpan, input admin diabaikan). Paritas form publik & web admin.
  bool get nameLocked => isReturning && (foundCustomer?.name.trim().isNotEmpty ?? false);

  // Promo (opsional). Di-preview sebelum submit.
  ({bool valid, int discount, int finalAmount, String label, String message})?
  promo;
  bool checkingPromo = false;
  String promoCodeApplied = ''; // kode (uppercase) yang tervalidasi valid

  AsyncValue<List<ResourceEntry>> resources = const AsyncValue.loading();

  // Pertanyaan booking kustom tenant + jawaban yang sedang diisi.
  List<BookingQuestion> _allQuestions = const [];

  /// Pertanyaan yang berlaku utk resource terpilih.
  List<BookingQuestion> get questions =>
      _allQuestions.where((q) => q.appliesTo(resource?.resourceId)).toList();
  Map<String, AnswerDraft> answers = {};
  bool showQuestionErrors = false;

  void setAnswers(Map<String, AnswerDraft> next) {
    answers = next;
    notifyListeners();
  }

  /// Label pertanyaan wajib yang belum diisi (dan nyalakan tanda error).
  String? checkQuestions() {
    final m = missingRequiredAnswer(questions, answers);
    if (m != null) {
      showQuestionErrors = true;
      notifyListeners();
    }
    return m;
  }
  List<Addon> _allAddons = const [];

  ResourceEntry? resource;
  ResourcePackage? pkg;
  DateTime date = DateTime.now();
  List<BusySlot> _busy = const [];
  // Granularitas jam-mulai (menit) dari resource. Default 30; server bisa timpa.
  int _slotIntervalMin = 0; // 0 = Auto (step ikut durasi)
  bool busyLoading = false;
  String? slot; // "HH:mm" (hanya untuk paket berbasis jam/sesi)
  // Start dari jam-bebas (walk-in: "Mulai sekarang" / "Jam custom"), bukan dari
  // grid slot. Endpoint /bookings/manual membolehkan jam bebas & start lewat,
  // jadi ini murni penanda UI agar chip terpilih tampil di luar grid.
  bool slotIsCustom = false;
  // Menit-mentah start custom (bisa ≥ 24j untuk overnight). Dipakai _selStartMin
  // agar tanggal start overnight tak ambigu dari label "HH:mm".
  int _customStartMin = 0;

  /// Menit-mentah start saat mode jam-custom aktif (untuk highlight span di
  /// slot picker); null bila start mengikuti grid.
  int? get customStartMin => slotIsCustom ? _customStartMin : null;
  int duration = 1;
  final Set<String> selectedAddonIds = {};

  bool submitting = false;
  String? submitError;

  bool get isInterday => pkg?.isInterday ?? false;
  int get unitMinutes => pkg?.unitDuration ?? 60;
  String get unitLabel => pkg?.unitLabel ?? 'unit';

  List<Addon> get addons => resource == null
      ? const []
      : _allAddons.where((a) => a.resourceId == resource!.resourceId).toList();

  int get total {
    if (pkg == null) return 0;
    final base = pkg!.price * duration;
    final add = addons
        .where((a) => selectedAddonIds.contains(a.itemId))
        .fold(0, (s, a) => s + a.price);
    return base + add;
  }

  // Preview harga server-authoritative (aturan harga fleksibel diterapkan pada
  // harga baris dasar). null = belum ada / tak berlaku → fallback hitung klien.
  BookingPreview? preview;
  Timer? _previewDebounce;
  int _previewVersion = 0;
  bool previewingPrice = false;
  bool previewPriceFailed = false;

  /// Harga efektif sebelum promo (aturan harga sudah diterapkan bila ada).
  int get effectiveBase => preview?.grandTotal ?? total;

  /// Total setelah promo (kalau ada & valid) atau setelah tukar poin (XOR promo).
  /// Dipakai di ringkasan & submit bar.
  int get grandTotal {
    if (promo?.valid ?? false) return promo!.finalAmount;
    final t = effectiveBase - pointsDiscount - rewardDiscount;
    return t < 0 ? 0 : t;
  }

  /// Ada efek aturan harga pada pilihan ini?
  bool get hasRuleEffect => preview?.hasRuleEffect ?? false;

  bool _disposed = false;

  @override
  void dispose() {
    _disposed = true;
    _previewVersion++;
    _previewDebounce?.cancel();
    super.dispose();
  }

  // Jendela efektif slot = jam operasional ∩ jam paket (bila dikunci).
  int get _winOpen {
    final f = pkg?.lockFromMin;
    return (pkg?.hasTimeLock ?? false) && f! > _openMin ? f : _openMin;
  }

  int get _winClose {
    final t = pkg?.lockToMin;
    return (pkg?.hasTimeLock ?? false) && t! < _closeMin ? t : _closeMin;
  }

  /// Paket berlaku di tanggal terpilih (day_lock)?
  bool get packageDayAllowed {
    final days = pkg?.lockDays;
    if (days == null) return true;
    return days.contains(date.weekday);
  }

  /// Keterangan penguncian paket untuk UI ('' bila tak dikunci).
  String get packageLockNote {
    final p = pkg;
    if (p == null || p.isInterday) return '';
    const names = {1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis', 5: 'Jumat', 6: 'Sabtu', 7: 'Minggu'};
    final dayText = p.lockDays?.map((d) => names[d]).join(', ');
    if (!packageDayAllowed) return 'Paket ini tidak berlaku di hari ini, hanya $dayText.';
    if (!p.hasTimeLock && dayText == null) return '';
    return 'Paket ini berlaku${p.hasTimeLock ? ' jam ${p.timeLockLabel}' : ''}${dayText != null ? ' · hari $dayText' : ''}.';
  }

  /// Maksimum durasi yang muat dari slot terpilih sampai busy berikutnya / jam
  /// tutup (mengikuti maxAvailableSessions di web). Interday dibatasi per satuan (maxInterdayUnits).
  int get maxDuration {
    if (pkg == null) return 1;
    if (isInterday) return maxInterdayUnits(pkg!.priceUnit);
    if (slot == null) return 30;
    final startMin = _selStartMin(); // menit-mentah (bisa ≥24j utk overnight)
    final step = unitMinutes;
    int availableMin = _winClose - startMin;
    final nextBusy = _busy
        .where((b) => b.startMin > startMin)
        .fold<int?>(
          null,
          (m, b) => m == null || b.startMin < m ? b.startMin : m,
        );
    if (nextBusy != null)
      availableMin = availableMin < (nextBusy - startMin)
          ? availableMin
          : (nextBusy - startMin);
    final max = availableMin ~/ step;
    return max > 0 ? max : 1;
  }

  /// Apa yang membatasi [maxDuration]: 'busy' (slot terisi berikutnya) atau
  /// 'close' (jam tutup). Dipakai untuk hint di bawah pilihan durasi - pengganti
  /// ringan dari timeline (kenapa durasi tak bisa lebih panjang). 'none' = tak
  /// relevan (interday / slot belum dipilih).
  String get maxDurationCapReason {
    if (pkg == null || isInterday || slot == null) return 'none';
    final startMin = _selStartMin();
    final closeRoom = _winClose - startMin;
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

  // Menit-mentah slot terpilih (cari di daftar slot; overnight → ≥24j). Fallback
  // parse label bila tak ketemu.
  int _selStartMin() {
    if (slotIsCustom) return _customStartMin;
    for (final s in slots) {
      if (s.label == slot) return s.startMin;
    }
    final p = slot!.split(':');
    return (int.tryParse(p[0]) ?? 0) * 60 + (int.tryParse(p[1]) ?? 0);
  }

  DateTime _startLocal() {
    if (isInterday)
      return DateTime(
        date.year,
        date.month,
        date.day,
        _openMin ~/ 60,
        _openMin % 60,
      );
    // Pakai menit-mentah + Duration → slot dini hari (mis. 1470 = 00:30) otomatis
    // jatuh ke tanggal berikutnya, bukan tanggal yang sama.
    return DateTime(
      date.year,
      date.month,
      date.day,
    ).add(Duration(minutes: _selStartMin()));
  }

  /// Waktu mulai/selesai booking (untuk kartu Rangkuman Jadwal).
  /// null kalau paket/slot belum lengkap.
  DateTime? get startAt {
    if (pkg == null || (!isInterday && slot == null)) return null;
    return _startLocal();
  }

  DateTime? get endAt {
    final s = startAt;
    if (s == null) return null;
    return bookingEndAt(s, pkg?.priceUnit ?? 'hour', unitMinutes, duration);
  }

  bool get isToday =>
      date.year == DateTime.now().year &&
      date.month == DateTime.now().month &&
      date.day == DateTime.now().day;

  /// Slot mulai (HH:mm) + status - hanya untuk paket non-interday.
  /// Ketersediaan dihitung per 1 unit (bukan durasi penuh) supaya slot tidak
  /// berubah warna saat durasi diubah; durasi dibatasi terpisah (maxDuration).
  /// `past` = slot sudah lewat (dibedakan visual dari `busy`).
  List<({String label, int startMin, bool available, bool past})> get slots {
    if (pkg == null || isInterday || !packageDayAllowed) return const [];
    final window = unitMinutes; // durasi 1 unit = window overlap
    // Granularitas jam-mulai per resource, tapi tak pernah lebih kasar dari
    // durasi sesi (effectiveStartStep) - sesi pendek tetap rapat.
    final startStep = effectiveStartStep(_slotIntervalMin, window);
    final out = <({String label, int startMin, bool available, bool past})>[];
    final nowMin = DateTime.now().hour * 60 + DateTime.now().minute;
    // _closeMin bisa > 24j (overnight) → s ikut > 24j; label di-wrap oleh _fmt,
    // startMin tetap mentah agar picker bisa kelompokkan ke "Dini hari".
    for (int s = _winOpen; s + window <= _winClose; s += startStep) {
      final end = s + window;
      final overlaps = _busy.any((b) => s < b.endMin && end > b.startMin);
      final past = isToday && s < nowMin;
      out.add((
        label: _fmt(s),
        startMin: s,
        available: !overlaps && !past,
        past: past,
      ));
    }
    return out;
  }

  Future<void> load() async {
    resources = const AsyncValue.loading();
    notifyListeners();
    // Pertanyaan booking - tak menghalangi form bila gagal dimuat.
    unawaited(_bookings.bookingQuestions().then((qs) {
      if (_disposed) return;
      _allQuestions = qs;
      notifyListeners();
    }).catchError((_) {}));
    try {
      final r = await Future.wait([
        _catalog.pricingCatalog(),
        _catalog.addonsCatalog(),
        _catalog.operatingHours(),
      ]);
      _allAddons = r[1] as List<Addon>;
      final hours = r[2]
          as ({int openMin, int closeMin, String tenantId, bool packageFirst});
      _openMin = hours.openMin;
      _closeMin = hours.closeMin;
      _tenantId = hours.tenantId;
      packageFirst = hours.packageFirst;
      final list = r[0] as List<ResourceEntry>;
      resources = AsyncValue.data(list);
      notifyListeners();
      // Pre-select resource kalau datang dari Ops "Mulai".
      if (initialResourceId.isNotEmpty) {
        final match = list
            .where((e) => e.resourceId == initialResourceId)
            .toList();
        if (match.isNotEmpty) await selectResource(match.first);
      }
    } catch (e) {
      resources = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Validasi nomor WA + deteksi pelanggan lama (mengikuti web). Set phoneStatus.
  /// Kembalikan nama untuk auto-fill kalau pelanggan lama & nama masih kosong.
  Future<String?> validatePhoneNumber(String phone) async {
    final trimmed = phone.trim();
    if (trimmed.length < 9) {
      phoneStatus = PhoneStatus.idle;
      isReturning = false;
      if (foundCustomer != null) foundCustomer = null;
      notifyListeners();
      return null;
    }
    phoneStatus = PhoneStatus.validating;
    notifyListeners();
    try {
      final found = await _customers.validate(trimmed);
      if (found != null) {
        foundCustomer = found;
        isReturning = true;
        phoneStatus = PhoneStatus.valid;
        notifyListeners();
        unawaited(_loadPoints(found.id));
        return found.name;
      }
      foundCustomer = null;
      isReturning = false;
      _clearPointsState();
      final ok = await _customers.validatePhone(trimmed);
      phoneStatus = ok ? PhoneStatus.valid : PhoneStatus.invalid;
    } catch (_) {
      phoneStatus = PhoneStatus.invalid;
    }
    notifyListeners();
    return null;
  }

  /// Daftar promo utk picker (tanpa ketik kode). Kosong bila jadwal belum lengkap.
  Future<List<PosPromoOption>> availablePromos() async {
    if (pkg == null || (!isInterday && slot == null) || resource == null) return const [];
    return _bookings.availablePromos(
      subtotal: effectiveBase,
      resourceId: resource!.resourceId,
      startLocal: _startLocal(),
      customerId: foundCustomer?.id,
    );
  }

  /// Preview kode promo. Butuh paket & slot (untuk non-interday) sudah dipilih.
  Future<void> applyPromo(String code) async {
    final trimmed = code.trim();
    if (trimmed.isEmpty ||
        pkg == null ||
        (!isInterday && slot == null) ||
        resource == null) {
      promo = null;
      notifyListeners();
      return;
    }
    checkingPromo = true;
    notifyListeners();
    try {
      final res = await _bookings.promoPreview(
        code: trimmed.toUpperCase(),
        tenantId: _tenantId,
        resourceId: resource!.resourceId,
        startLocal: _startLocal(),
        subtotal: effectiveBase,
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
  }

  /// Ambil saldo poin pelanggan (admin) utk tawaran tukar poin. No-op bila id kosong.
  Future<void> _loadPoints(String customerId) async {
    _clearPointsState();
    if (customerId.isEmpty) return;
    try {
      final info = await _bookings.pointsBalance(customerId);
      pointsAvailable = info.available;
      pointsBalance = info.balance;
      rpPerPoint = info.rpPerPoint;
      rewardReady = info.rewardReady;
      rewardValue = info.rewardValue;
      rewardLabel = info.rewardLabel;
      notifyListeners();
    } catch (_) {
      // abaikan
    }
  }

  void _clearPointsState() {
    pointsAvailable = false;
    pointsBalance = 0;
    rpPerPoint = 0;
    pointsToRedeem = 0;
    rewardReady = false;
    rewardValue = 0;
    rewardLabel = '';
    useReward = false;
  }

  /// Pilih jumlah poin yang ditukar (clamp ke maksimum berguna). Poin XOR promo.
  void setPointsToRedeem(int points) {
    final max = maxRedeemablePoints;
    var p = points;
    if (p < 0) p = 0;
    if (p > max) p = max;
    pointsToRedeem = p;
    if (p > 0) {
      promo = null;
      promoCodeApplied = '';
    }
    notifyListeners();
  }

  void clearPoints() {
    pointsToRedeem = 0;
    notifyListeners();
  }

  // Batalkan promo yang sudah diterapkan (dipanggil saat pilihan berubah).
  void _resetPromo() {
    if (promo != null) promo = null;
    promoCodeApplied = '';
    pointsToRedeem = 0; // subtotal berubah → tukar poin di-reset
    _schedulePreview();
  }

  /// Jadwalkan refresh harga efektif (aturan harga fleksibel) setelah pilihan
  /// berubah. Preview lama langsung dibuang agar UI tak menampilkan angka basi.
  void _schedulePreview() {
    final version = ++_previewVersion;
    _previewDebounce?.cancel();
    preview = null;
    previewingPrice = false;
    previewPriceFailed = false;
    if (!_pricingFeatureEnabled()) return;
    if (pkg == null || (!isInterday && slot == null)) return;
    final resourceId = resource?.resourceId ?? '';
    if (resourceId.isEmpty) return;
    final itemIds = [pkg!.itemId, ...selectedAddonIds];
    final startLocal = _startLocal();
    final dur = duration;
    previewingPrice = true;
    _previewDebounce = Timer(const Duration(milliseconds: 300), () async {
      try {
        final res = await _bookings.previewBooking(
          resourceId: resourceId,
          itemIds: itemIds,
          startLocal: startLocal,
          durationUnits: dur,
        );
        // Abaikan hasil basi bila pilihan sudah berubah sejak request dikirim.
        if (version == _previewVersion) {
          preview = res;
          previewingPrice = false;
          notifyListeners();
        }
      } catch (_) {
        if (version == _previewVersion) {
          previewingPrice = false;
          previewPriceFailed = true;
          notifyListeners();
        }
      }
    });
  }

  /// Langkah 1: pilih resource → masuk builder.
  /// [package] diisi bila paketnya sudah dipilih lebih dulu (alur Paket dulu).
  Future<void> selectResource(ResourceEntry r, {ResourcePackage? package}) async {
    _previewVersion++;
    _previewDebounce?.cancel();
    preview = null;
    previewingPrice = false;
    previewPriceFailed = false;
    resource = r;
    pkg = null;
    slot = null;
    slotIsCustom = false;
    duration = 1;
    selectedAddonIds.clear();
    date = DateTime.now();
    // Auto-pilih kalau paketnya cuma satu.
    final first = package ?? (r.packages.length == 1 ? r.packages.first : null);
    if (first != null) {
      await selectPackage(first);
    } else {
      notifyListeners();
    }
  }

  /// Kembali ke daftar resource.
  void clearResource() {
    resource = null;
    pkg = null;
    slot = null;
    slotIsCustom = false;
    submitError = null;
    _resetPromo();
    notifyListeners();
  }

  Future<void> selectPackage(ResourcePackage p) async {
    pkg = p;
    slot = null;
    slotIsCustom = false;
    duration = 1;
    _resetPromo();
    notifyListeners();
    if (p.isInterday) return;
    await _loadAvailability();
    _applyPrefillStart();
  }

  /// Prefill jam dari Okupansi: pilih slot terjadwal kalau masih tersedia.
  /// Slot yang bentrok tak diisi otomatis agar user tak tanpa sadar booking jam sibuk.
  void _applyPrefillStart() {
    final min = _prefillStartMin;
    if (min == null) return;
    _prefillStartMin = null;
    final label = _fmt(min);
    if (slots.any((s) => s.label == label && s.available)) selectSlot(label);
  }

  Future<void> setDate(DateTime d) async {
    date = d;
    slot = null;
    slotIsCustom = false;
    _resetPromo();
    notifyListeners();
    if (pkg != null && !isInterday) await _loadAvailability();
  }

  Future<void> _loadAvailability() async {
    if (resource == null) return;
    busyLoading = true;
    notifyListeners();
    try {
      final res = await _catalog.availability(resource!.resourceId, date);
      _busy = res.busy;
      _slotIntervalMin = res.intervalMin;
    } catch (_) {
      _busy = const [];
    }
    busyLoading = false;
    notifyListeners();
  }

  void selectSlot(String s) {
    slot = s;
    slotIsCustom = false; // tap grid → kembali ke mode slot terjadwal
    // Slot baru bisa mengubah durasi maksimum - kembalikan ke 1 kalau tak muat.
    if (duration > maxDuration) duration = 1;
    _resetPromo();
    notifyListeners();
  }

  /// Walk-in: mulai pada jam saat ini (hari berjalan). Jam bebas, tak terikat
  /// interval slot - endpoint /bookings/manual menerima start di masa lalu.
  /// false bila jam sekarang di luar jam/hari paket (UI menampilkan pesan).
  bool setStartNow() {
    final now = DateTime.now();
    final min = now.hour * 60 + now.minute;
    if (!packageDayAllowed) return false;
    if ((pkg?.hasTimeLock ?? false) && (min < _winOpen || min + unitMinutes > _winClose)) return false;
    _setCustomStartMinutes(min);
    return true;
  }

  /// Walk-in: set jam mulai manual (HH:mm). Dibatasi dalam jam operasional
  /// tenant (termasuk overnight via menit-mentah ≥ 24j); start di masa lalu pada
  /// hari berjalan diizinkan. Kembalikan false bila di luar jam buka.
  bool setCustomStart(int hour, int minute) {
    var min = hour * 60 + minute;
    // Overnight: jam dini hari (< buka) termasuk bagian setelah tengah malam →
    // geser ke domain menit-mentah (≥ 24j) agar lolos rentang [open, close].
    if (_closeMin > 24 * 60 && min < _openMin) min += 24 * 60;
    if (min < _openMin || min + unitMinutes > _closeMin) return false;
    if (!packageDayAllowed) return false;
    if ((pkg?.hasTimeLock ?? false) && (min < _winOpen || min + unitMinutes > _winClose)) return false;
    _setCustomStartMinutes(min);
    return true;
  }

  void _setCustomStartMinutes(int startMin) {
    slot = _fmt(startMin);
    _customStartMin = startMin;
    slotIsCustom = true;
    if (duration > maxDuration) duration = 1;
    _resetPromo();
    notifyListeners();
  }

  void setDuration(int n) {
    duration = n.clamp(1, maxDuration);
    _resetPromo();
    notifyListeners();
  }

  /// Isi customer langsung dari daftar (picker) - nomor + nama sekaligus.
  void pickCustomer({
    required String name,
    required String phone,
    String tier = '',
    String id = '',
  }) {
    foundCustomer = name.isNotEmpty ? (id: id, name: name, tier: tier) : null;
    notifyListeners();
    if (name.isNotEmpty) unawaited(_loadPoints(id));
  }

  /// Daftar pelanggan lengkap (kunjungan, terakhir datang) utk picker.
  /// Cari di server (50 teratas, terbaru datang dulu) - tak memuat semua pelanggan.
  Future<List<Customer>> customerModels([String q = '']) async =>
      (await _customers.page(q: q, sort: 'recent', limit: 50)).items;

  /// Muat daftar pelanggan (untuk picker "pilih dari daftar").
  Future<List<({String id, String name, String phone, String tier})>>
  customerList() async {
    final list = await _customers.list();
    return list
        .map((c) => (id: c.id, name: c.name, phone: c.phone, tier: c.tier))
        .toList();
  }

  void toggleAddon(String id) {
    if (!selectedAddonIds.add(id)) selectedAddonIds.remove(id);
    _resetPromo();
    notifyListeners();
  }

  bool get canSubmit =>
      pkg != null &&
      (isInterday || slot != null) &&
      !submitting &&
      !rangeConflict;

  /// Rentang terpilih bentrok (dari preview server, sepanjang durasi).
  bool get rangeConflict => preview?.rangeAvailable == false;

  /// Jam buka (HH:mm) tanggal terpilih - untuk teks jadwal inter-hari.
  String get openTimeLabel =>
      '${(_openMin ~/ 60 % 24).toString().padLeft(2, '0')}:${(_openMin % 60).toString().padLeft(2, '0')}';

  /// Submit → kembalikan Booking untuk daftar (null kalau gagal).
  Future<Booking?> submit({required String name, required String phone}) async {
    if (pkg == null || !canSubmit) return null;
    submitting = true;
    submitError = null;
    notifyListeners();

    final startLocal = _startLocal();
    final promoApplied = (promo?.valid ?? false) ? promoCodeApplied : '';

    try {
      final created = await _bookings.create(
        resourceId: resource!.resourceId,
        customerName: name.trim(),
        customerPhone: phone.trim(),
        itemIds: [pkg!.itemId, ...selectedAddonIds],
        startLocal: startLocal,
        durationUnits: duration,
        promoCode: promoApplied,
        loyaltyPoints: hasPoints ? pointsToRedeem : 0,
        loyaltyReward: hasReward,
        formAnswers: questions.isEmpty ? null : answersPayload(questions, answers),
      );
      submitting = false;
      notifyListeners();
      final timeLabel = isInterday
          ? '${_dmy(date)} · $duration ${pkg!.unitLabel}'
          : '$slot · $duration ${pkg!.unitLabel}';
      // Pakai UUID asli dari server agar detail langsung bisa dibuka.
      final id = created.id.isNotEmpty
          ? created.id
          : 'BKN-${DateTime.now().millisecondsSinceEpoch % 10000}';
      final code = created.code.isNotEmpty
          ? created.code
          : (id.length > 8 ? id.substring(0, 8).toUpperCase() : id);
      return Booking(
        id: id,
        code: code,
        customer: name.trim(),
        resource: resource!.resourceName,
        time: timeLabel,
        status: BookingStatus.pending,
        total: grandTotal,
        paid: 0,
      );
    } catch (e) {
      submitError = e.toString();
      submitting = false;
      notifyListeners();
      return null;
    }
  }

  // Wrap ke 0..24j → slot overnight (min ≥ 24j) tampil 00:00–02:00, bukan 25:00.
  String _fmt(int min) {
    final m = min % (24 * 60);
    return '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
  }

  String _dmy(DateTime d) => '${d.day}/${d.month}';
}
