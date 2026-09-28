import '../api/api_client.dart';

/// Akses loyalitas customer: kartu stempel/membership per-tenant. (Poin global
/// lama diparkir — tak lagi ditampilkan, lihat keputusan D1b.)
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
            ? DateTime.tryParse('${j['last_activity_at']}')?.toLocal()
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
            ? DateTime.tryParse('${j['created_at']}')?.toLocal()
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
