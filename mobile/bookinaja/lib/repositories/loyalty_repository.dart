import '../api/api_client.dart';
import '../utils/biz_time.dart';

/// Akses loyalitas customer: kartu stempel/membership per-tenant. (Poin global
/// lama diparkir - tak lagi ditampilkan, lihat keputusan D1b.)
class LoyaltyRepository {
  LoyaltyRepository(this._api);
  final ApiClient _api;

  /// Kartu stempel/membership pelanggan lintas tenant (Loyalty Fase 2).
  Future<List<StampCard>> memberships() async {
    final res = await _api.get('/user/me/memberships');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => StampCard.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  /// Histori stempel satu kartu (per bisnis).
  Future<List<StampEvent>> membershipHistory(String membershipId) async {
    final res = await _api.get('/user/me/memberships/$membershipId/history');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => StampEvent.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  /// Kartu loyalti pelanggan lintas tenant (modul loyalti terpadu, DTO seragam).
  Future<List<LoyaltyCardView>> cards() async {
    final res = await _api.get('/user/me/loyalty/cards');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => LoyaltyCardView.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  /// Riwayat poin/stempel pelanggan di satu tenant (earn, tukar, pembatalan).
  Future<List<LoyaltyLedgerEntry>> ledger(String tenantId) async {
    final res = await _api.get(
        '/user/me/loyalty/ledger?tenant_id=${Uri.encodeQueryComponent(tenantId)}');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => LoyaltyLedgerEntry.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  // --- Admin: Program Loyalti terpadu (greenfield) -------------------------

  /// Program loyalti tenant (null bila belum diset).
  Future<LoyaltyProgram?> getProgram() async {
    final res = await _api.get('/admin/loyalty/program');
    if (res is! Map || res.isEmpty) return null;
    return LoyaltyProgram.fromJson(Map<String, dynamic>.from(res));
  }

  /// Dashboard admin: program + metrik + aktivitas terbaru.
  Future<LoyaltyDashboard> dashboard() async {
    final res = await _api.get('/admin/loyalty/dashboard');
    final m = res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
    return LoyaltyDashboard.fromJson(m);
  }

  /// Simpan/ubah program loyalti tenant.
  Future<LoyaltyProgram> updateProgram(LoyaltyProgram p) async {
    final res = await _api.put('/admin/loyalty/program', body: p.toUpsertJson());
    return LoyaltyProgram.fromJson(
        res is Map ? Map<String, dynamic>.from(res) : p.toUpsertJson());
  }

  /// Kasir: pratinjau kartu via token QR (read-only) sebelum aksi.
  /// Kartu stempel pelanggan (detail pelanggan admin). null = tak ada program aktif.
  Future<({LoyaltyCardView? card, int counter})> customerCard(String customerId) async {
    final res = await _api.get('/admin/loyalty/customer?customer_id=$customerId');
    final m = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final c = m['card'];
    return (
      card: c is Map ? LoyaltyCardView.fromJson(Map<String, dynamic>.from(c)) : null,
      counter: (m['counter'] as num?)?.round() ?? 0,
    );
  }

  /// Riwayat stempel pelanggan (ledger) - terbaru dulu, dgn saldo setelahnya.
  Future<List<StampHistoryEntry>> customerHistory(String customerId) async {
    final res = await _api.get('/admin/loyalty/customer/history?customer_id=$customerId&limit=100');
    final list = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return list.whereType<Map>().map((e) => StampHistoryEntry.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Admin atur jumlah stempel (migrasi catatan lama / koreksi).
  Future<void> setStamps(String customerId, int count) async {
    await _api.post('/admin/loyalty/cards/set', body: {'customer_id': customerId, 'count': count});
  }

  Future<LoyaltyLookup> lookupCard(String token) async {
    final res = await _api.get('/admin/loyalty/card?token=$token');
    final m = res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
    return LoyaltyLookup(
      card: LoyaltyCardView.fromJson(
          (m['card'] is Map) ? Map<String, dynamic>.from(m['card'] as Map) : {}),
      redeemable: m['redeemable'] == true,
    );
  }

  /// Kasir: jalankan aksi scan (redeem | earn). Mengembalikan state kartu baru.
  Future<LoyaltyScanResult> scan(String token, String action) async {
    final res = await _api.post('/admin/loyalty/scan',
        body: {'card_token': token, 'action': action});
    final m = res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
    return LoyaltyScanResult(
      card: LoyaltyCardView.fromJson(
          (m['card'] is Map) ? Map<String, dynamic>.from(m['card'] as Map) : {}),
      message: '${m['message'] ?? 'Berhasil'}',
      rewardLabel: '${m['reward_label'] ?? ''}',
    );
  }
}

/// Pratinjau kartu kasir (state + aksi tersedia).
class LoyaltyLookup {
  final LoyaltyCardView card;
  final bool redeemable;
  const LoyaltyLookup({required this.card, required this.redeemable});
}

/// Hasil aksi scan kasir.
class LoyaltyScanResult {
  final LoyaltyCardView card;
  final String message;
  final String rewardLabel;
  const LoyaltyScanResult(
      {required this.card, required this.message, this.rewardLabel = ''});
}

/// DTO seragam kartu loyalti (render per-kind). Cermin backend CardView.
class LoyaltyCardView {
  final String kind;
  final String tenantId;
  final String tenantName;
  final String primaryValue;
  final String primaryLabel;
  final String secondary;
  final double? progressCurrent;
  final double? progressTarget;
  final bool rewardReady;
  final String rewardLabel;
  final int rewardValue; // potongan maks saat tebus (0 = manual)
  final int rewardReserved; // hadiah terpasang di booking/order belum selesai
  final String qrToken;
  final String cardholder;
  // Konfig poin (kind=points): nilai tukar & cara dapat poin - utk detail gamified.
  final int rpPerPoint;
  final int earnPerAmount;
  final int earnPoints;
  // Minimal poin per penukaran (0 = tanpa minimum). Gating tombol tukar + kasir.
  final int minRedeemPoints;

  const LoyaltyCardView({
    this.kind = 'stamp',
    this.tenantId = '',
    this.tenantName = '',
    this.primaryValue = '0',
    this.primaryLabel = '',
    this.secondary = '',
    this.progressCurrent,
    this.progressTarget,
    this.rewardReady = false,
    this.rewardLabel = '',
    this.rewardValue = 0,
    this.rewardReserved = 0,
    this.qrToken = '',
    this.cardholder = '',
    this.rpPerPoint = 0,
    this.earnPerAmount = 0,
    this.earnPoints = 0,
    this.minRedeemPoints = 0,
  });

  /// Saldo poin sebagai angka (kind=points).
  int get pointsBalance => int.tryParse(primaryValue) ?? 0;

  /// Nilai rupiah saldo poin saat ditukar (balance × rp_per_point).
  int get pointsValueRp => pointsBalance * rpPerPoint;

  factory LoyaltyCardView.fromJson(Map<String, dynamic> j) {
    final primary = (j['primary'] is Map)
        ? Map<String, dynamic>.from(j['primary'] as Map)
        : const <String, dynamic>{};
    final prog = (j['progress'] is Map)
        ? Map<String, dynamic>.from(j['progress'] as Map)
        : null;
    return LoyaltyCardView(
      kind: '${j['kind'] ?? 'stamp'}',
      tenantId: '${j['tenant_id'] ?? ''}',
      tenantName: '${j['tenant_name'] ?? ''}',
      primaryValue: '${primary['value'] ?? '0'}',
      primaryLabel: '${primary['label'] ?? ''}',
      secondary: '${j['secondary'] ?? ''}',
      progressCurrent: (prog?['current'] as num?)?.toDouble(),
      progressTarget: (prog?['target'] as num?)?.toDouble(),
      rewardReady: j['reward_ready'] == true,
      rewardLabel: '${j['reward_label'] ?? ''}',
      rewardValue: (j['reward_value'] as num?)?.round() ?? 0,
      rewardReserved: (j['reward_reserved'] as num?)?.toInt() ?? 0,
      qrToken: '${j['qr_token'] ?? ''}',
      cardholder: '${j['cardholder'] ?? ''}',
      rpPerPoint: (j['rp_per_point'] as num?)?.round() ?? 0,
      earnPerAmount: (j['earn_per_amount'] as num?)?.round() ?? 0,
      earnPoints: (j['earn_points'] as num?)?.round() ?? 0,
      minRedeemPoints: (j['min_redeem_points'] as num?)?.round() ?? 0,
    );
  }
}

/// Satu baris riwayat poin/stempel pelanggan (ledger loyalti terpadu).
class LoyaltyLedgerEntry {
  final double delta;
  final String reason;
  final DateTime? at;

  const LoyaltyLedgerEntry({this.delta = 0, this.reason = '', this.at});

  factory LoyaltyLedgerEntry.fromJson(Map<String, dynamic> j) => LoyaltyLedgerEntry(
        delta: (j['delta'] as num?)?.toDouble() ?? 0,
        reason: '${j['reason'] ?? ''}',
        at: j['created_at'] != null
            ? DateTime.tryParse('${j['created_at']}')?.biz
            : null,
      );

  bool get isPositive => delta >= 0;

  /// Judul baris, ramah customer (poin). Stempel pakai istilah stempel.
  String labelFor(bool isPoints) {
    final unit = isPoints ? 'poin' : 'stempel';
    switch (reason) {
      case 'earn_booking':
      case 'earn_sale':
        return 'Dapat $unit dari transaksi';
      case 'earn_manual':
        return 'Dapat $unit dari kasir';
      case 'redeem_points':
        return 'Tukar poin jadi diskon';
      case 'redeem_reward':
        return 'Tebus hadiah';
      case 'reverse':
        return isPositive ? '$unit dikembalikan' : '$unit ditarik (batal)';
      default:
        return isPositive ? 'Dapat $unit' : 'Pakai $unit';
    }
  }
}

/// Dashboard admin loyalti: program + metrik + aktivitas.
class LoyaltyDashboard {
  final LoyaltyProgram? program;
  final int cardholders;
  final int stampsMonth;
  final int redeemedTotal;
  final List<LoyaltyActivity> recent;

  const LoyaltyDashboard({
    this.program,
    this.cardholders = 0,
    this.stampsMonth = 0,
    this.redeemedTotal = 0,
    this.recent = const [],
  });

  factory LoyaltyDashboard.fromJson(Map<String, dynamic> j) {
    final prog = (j['program'] is Map)
        ? LoyaltyProgram.fromJson(Map<String, dynamic>.from(j['program'] as Map))
        : null;
    final stats = (j['stats'] is Map)
        ? Map<String, dynamic>.from(j['stats'] as Map)
        : const <String, dynamic>{};
    final rec = (j['recent'] is List) ? j['recent'] as List : const [];
    return LoyaltyDashboard(
      program: prog,
      cardholders: (stats['cardholders'] as num?)?.round() ?? 0,
      stampsMonth: (stats['stamps_month'] as num?)?.round() ?? 0,
      redeemedTotal: (stats['redeemed_total'] as num?)?.round() ?? 0,
      recent: rec
          .map((e) => LoyaltyActivity.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
    );
  }
}

/// Satu baris aktivitas terbaru (ledger + nama pelanggan).
class LoyaltyActivity {
  final String customerName;
  final double delta;
  final String reason;
  final DateTime? at;

  const LoyaltyActivity(
      {this.customerName = '', this.delta = 0, this.reason = '', this.at});

  factory LoyaltyActivity.fromJson(Map<String, dynamic> j) => LoyaltyActivity(
        customerName: '${j['customer_name'] ?? ''}',
        delta: (j['delta'] as num?)?.toDouble() ?? 0,
        reason: '${j['reason'] ?? ''}',
        at: j['created_at'] != null
            ? DateTime.tryParse('${j['created_at']}')?.biz
            : null,
      );

  String get label {
    final who = customerName.isEmpty ? 'Pelanggan' : customerName;
    switch (reason) {
      case 'redeem_reward':
        return '$who: tebus hadiah';
      case 'reverse':
        return '$who: stempel dibatalkan';
      default:
        return '$who: +${delta.round()} stempel';
    }
  }
}

/// Tipe (kind) loyalti + status ketersediaan (Fase 0: hanya stamp aktif).
class LoyaltyKindInfo {
  final String kind;
  final String label;
  final String blurb;
  final bool available;
  const LoyaltyKindInfo(this.kind, this.label, this.blurb, this.available);
}

const loyaltyKinds = <LoyaltyKindInfo>[
  LoyaltyKindInfo('stamp', 'Stempel', 'Kumpulkan stempel, tukar hadiah.', true),
  LoyaltyKindInfo('points', 'Poin', 'Poin dari belanja, tukar diskon.', true),
  LoyaltyKindInfo('tier', 'Tier', 'Level status + benefit.', false),
  LoyaltyKindInfo('coupon', 'Kupon', 'Voucher personal di kartu.', false),
  LoyaltyKindInfo('visit_pack', 'Paket kunjungan', 'Beli N sesi di muka.', false),
  LoyaltyKindInfo('balance', 'Saldo', 'Dompet prabayar (top-up).', false),
  LoyaltyKindInfo('membership', 'Membership', 'Langganan berkala + perks.', false),
];

/// Program loyalti tenant (Fase 0: config khusus stamp).
class LoyaltyProgram {
  final String kind;
  final bool active;
  final String name;
  final String brandColor;
  // config stamp
  final int target;
  final String trigger; // booking | sale | amount
  final int minAmount;
  final int bookingMinAmount; // trigger=booking: 1 stempel bila total ≥ ini (0 = semua)
  final bool membersOnly; // hanya pelanggan bertanda member yang dapat stempel
  final String rewardLabel;
  final int rewardValue; // nilai rupiah hadiah → diskon saat tebus (0 = manual)
  // config poin
  final int earnPerAmount; // tiap Rp sekian → earnPoints poin
  final int earnPoints;
  final int rpPerPoint; // nilai tukar 1 poin (Rp) di kasir (Fase 1b)
  final int minRedeemPoints; // minimal poin per penukaran (0 = bebas)

  const LoyaltyProgram({
    this.kind = 'stamp',
    this.active = false,
    this.name = 'Kartu Loyalti',
    this.brandColor = '',
    this.target = 10,
    this.trigger = 'booking',
    this.minAmount = 50000,
    this.bookingMinAmount = 0,
    this.membersOnly = false,
    this.rewardLabel = '',
    this.rewardValue = 0,
    this.earnPerAmount = 10000,
    this.earnPoints = 1,
    this.rpPerPoint = 100,
    this.minRedeemPoints = 0,
  });

  factory LoyaltyProgram.fromJson(Map<String, dynamic> j) {
    final cfg = (j['config'] is Map)
        ? Map<String, dynamic>.from(j['config'] as Map)
        : const <String, dynamic>{};
    return LoyaltyProgram(
      kind: '${j['kind'] ?? 'stamp'}',
      active: j['active'] == true,
      name: '${j['name'] ?? 'Kartu Loyalti'}',
      brandColor: '${j['brand_color'] ?? ''}',
      target: (cfg['target'] as num?)?.round() ?? 10,
      trigger: '${cfg['trigger'] ?? 'booking'}',
      minAmount: (cfg['min_amount'] as num?)?.round() ?? 50000,
      bookingMinAmount: (cfg['booking_min_amount'] as num?)?.round() ?? 0,
      membersOnly: cfg['members_only'] == true,
      rewardLabel: '${cfg['reward_label'] ?? ''}',
      rewardValue: (cfg['reward_value'] as num?)?.round() ?? 0,
      earnPerAmount: (cfg['earn_per_amount'] as num?)?.round() ?? 10000,
      earnPoints: (cfg['earn_points'] as num?)?.round() ?? 1,
      rpPerPoint: (cfg['rp_per_point'] as num?)?.round() ?? 100,
      minRedeemPoints: (cfg['min_redeem_points'] as num?)?.round() ?? 0,
    );
  }

  Map<String, dynamic> toUpsertJson() => {
        'kind': kind,
        'active': active,
        'name': name,
        'brand_color': brandColor,
        'config': kind == 'points'
            ? {
                'earn_per_amount': earnPerAmount,
                'earn_points': earnPoints,
                'rp_per_point': rpPerPoint,
                'min_redeem_points': minRedeemPoints,
              }
            : {
                'target': target,
                'trigger': trigger,
                'min_amount': trigger == 'amount' ? minAmount : 0,
                'booking_min_amount': trigger == 'booking' ? bookingMinAmount : 0,
                'members_only': membersOnly,
                'reward_label': rewardLabel,
                'reward_value': rewardValue,
              },
      };

  LoyaltyProgram copyWith({
    String? kind,
    bool? active,
    String? name,
    String? brandColor,
    int? target,
    String? trigger,
    int? minAmount,
    int? bookingMinAmount,
    bool? membersOnly,
    String? rewardLabel,
    int? rewardValue,
    int? earnPerAmount,
    int? earnPoints,
    int? rpPerPoint,
    int? minRedeemPoints,
  }) =>
      LoyaltyProgram(
        kind: kind ?? this.kind,
        active: active ?? this.active,
        name: name ?? this.name,
        brandColor: brandColor ?? this.brandColor,
        target: target ?? this.target,
        trigger: trigger ?? this.trigger,
        minAmount: minAmount ?? this.minAmount,
        bookingMinAmount: bookingMinAmount ?? this.bookingMinAmount,
        membersOnly: membersOnly ?? this.membersOnly,
        rewardLabel: rewardLabel ?? this.rewardLabel,
        rewardValue: rewardValue ?? this.rewardValue,
        earnPerAmount: earnPerAmount ?? this.earnPerAmount,
        earnPoints: earnPoints ?? this.earnPoints,
        rpPerPoint: rpPerPoint ?? this.rpPerPoint,
        minRedeemPoints: minRedeemPoints ?? this.minRedeemPoints,
      );
}

/// Kartu stempel satu tenant untuk app pelanggan.
class StampCard {
  final String membershipId;
  final String tenantName;
  final String programName;
  final int threshold;
  final int progress;
  final int rewardAvailable;
  final String rewardType;
  final DateTime? lastActivity;

  const StampCard({
    this.membershipId = '',
    this.tenantName = '',
    this.programName = 'Kartu Stempel',
    this.threshold = 0,
    this.progress = 0,
    this.rewardAvailable = 0,
    this.rewardType = 'free_item',
    this.lastActivity,
  });

  /// Aktif = ada aktivitas dalam 6 bulan terakhir (atau belum diketahui).
  bool get isActive {
    final la = lastActivity;
    if (la == null) return true;
    return DateTime.now().difference(la).inDays <= 183;
  }

  factory StampCard.fromJson(Map<String, dynamic> j) => StampCard(
        membershipId: '${j['membership_id'] ?? ''}',
        tenantName: '${j['tenant_name'] ?? ''}',
        programName: '${j['program_name'] ?? 'Kartu Stempel'}',
        threshold: (j['threshold'] as num?)?.round() ?? 0,
        progress: (j['current_cycle_progress'] as num?)?.round() ?? 0,
        rewardAvailable: (j['reward_credits_available'] as num?)?.round() ?? 0,
        rewardType: '${j['reward_type'] ?? 'free_item'}',
        lastActivity: j['last_activity_at'] != null
            ? DateTime.tryParse('${j['last_activity_at']}')?.biz
            : null,
      );
}

/// Satu baris histori stempel (ledger membership) untuk detail kartu.
class StampEvent {
  final String eventType;
  final int quantity;
  final String description;
  final DateTime? at;

  const StampEvent({
    this.eventType = '',
    this.quantity = 0,
    this.description = '',
    this.at,
  });

  factory StampEvent.fromJson(Map<String, dynamic> j) => StampEvent(
        eventType: '${j['event_type'] ?? ''}',
        quantity: (j['quantity'] as num?)?.round() ?? 0,
        description: '${j['description'] ?? ''}',
        at: j['created_at'] != null
            ? DateTime.tryParse('${j['created_at']}')?.biz
            : null,
      );

  /// Label ramah per event.
  String get label {
    switch (eventType) {
      case 'purchase_earned':
        return 'Dapat stempel';
      case 'reward_issued':
        return 'Reward terbit 🎁';
      case 'reward_redeemed':
        return 'Reward ditebus';
      case 'reward_reserved':
        return 'Reward dipakai (menunggu)';
      case 'reward_released':
        return 'Reward dikembalikan';
      case 'auto_joined':
        return 'Bergabung';
      case 'purchase_reversed':
        return 'Stempel dibatalkan';
      default:
        return description.isNotEmpty ? description : eventType;
    }
  }
}


/// Satu mutasi kartu stempel (riwayat di detail pelanggan admin).
class StampHistoryEntry {
  final double delta;
  final String reason;
  final String actor;
  final String actorName;
  final double balanceAfter;
  final DateTime? createdAt;
  final String refLabel; // mis. "Studio A · 03/12/2026 14:00" / no. order
  final int rewardValue; // potongan rupiah saat tebus via booking
  const StampHistoryEntry({
    this.refLabel = '',
    this.rewardValue = 0,
    required this.delta,
    required this.reason,
    required this.actor,
    required this.actorName,
    required this.balanceAfter,
    this.createdAt,
  });
  factory StampHistoryEntry.fromJson(Map<String, dynamic> j) => StampHistoryEntry(
        delta: (j['delta'] as num?)?.toDouble() ?? 0,
        reason: '${j['reason'] ?? ''}',
        actor: '${j['actor'] ?? ''}',
        actorName: '${j['actor_name'] ?? ''}',
        balanceAfter: (j['balance_after'] as num?)?.toDouble() ?? 0,
        createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.biz,
        refLabel: '${j['ref_label'] ?? ''}',
        rewardValue: (j['reward_value'] as num?)?.round() ?? 0,
      );

  bool get isClaim => reason == 'redeem_reward';

  String get title => switch (reason) {
        'earn_booking' => 'Booking selesai',
        'earn_sale' => 'Transaksi selesai',
        'earn_manual' => 'Tambah dari scan kasir',
        'redeem_reward' => 'Tebus hadiah',
        'adjust_manual' => 'Diatur manual',
        'reverse' => 'Dibatalkan (booking/transaksi batal)',
        _ => reason,
      };

  String get by => actorName.isNotEmpty
      ? actorName
      : actor == 'system'
          ? 'Otomatis'
          : '';
}
