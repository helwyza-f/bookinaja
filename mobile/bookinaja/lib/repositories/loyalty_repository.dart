import '../api/api_client.dart';
import '../models/point_event.dart';

/// Akses riwayat poin loyalti customer.
class LoyaltyRepository {
  LoyaltyRepository(this._api);
  final ApiClient _api;

  Future<List<PointEvent>> pointHistory({int limit = 30}) async {
    final res = await _api.get('/user/me/points?limit=$limit');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => PointEvent.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Kartu stempel/membership pelanggan lintas tenant (Loyalty Fase 2).
  Future<List<StampCard>> memberships() async {
    final res = await _api.get('/user/me/memberships');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => StampCard.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }
}

/// Kartu stempel satu tenant untuk app pelanggan.
class StampCard {
  final String tenantName;
  final String programName;
  final int threshold;
  final int progress;
  final int rewardAvailable;
  final String rewardType;

  const StampCard({
    this.tenantName = '',
    this.programName = 'Kartu Stempel',
    this.threshold = 0,
    this.progress = 0,
    this.rewardAvailable = 0,
    this.rewardType = 'free_item',
  });

  factory StampCard.fromJson(Map<String, dynamic> j) => StampCard(
        tenantName: '${j['tenant_name'] ?? ''}',
        programName: '${j['program_name'] ?? 'Kartu Stempel'}',
        threshold: (j['threshold'] as num?)?.round() ?? 0,
        progress: (j['current_cycle_progress'] as num?)?.round() ?? 0,
        rewardAvailable: (j['reward_credits_available'] as num?)?.round() ?? 0,
        rewardType: '${j['reward_type'] ?? 'free_item'}',
      );
}
