import '../api/api_client.dart';

/// Program kartu stempel/membership tenant (Loyalty Fase 2).
class MembershipProgram {
  final String name;
  final bool enabled; // status == 'active'
  final int threshold; // pembelian eligible per 1 reward
  final String countMode; // visit | item
  final List<String> itemFnbIds; // item fnb yang disyaratkan (count_mode=item)
  final String rewardType; // free_item | discount
  final int rewardValue; // nilai reward (Rp), disimpan reward_value.amount
  final int? maxDiscountAmount;

  const MembershipProgram({
    this.name = 'Kartu Stempel',
    this.enabled = false,
    this.threshold = 5,
    this.countMode = 'visit',
    this.itemFnbIds = const [],
    this.rewardType = 'free_item',
    this.rewardValue = 0,
    this.maxDiscountAmount,
  });

  factory MembershipProgram.fromJson(Map<String, dynamic> j) {
    int rv = 0;
    final raw = j['reward_value'];
    if (raw is Map && raw['amount'] is num) rv = (raw['amount'] as num).round();
    final scope = j['item_scope'];
    final ids = (scope is Map && scope['fnb_item_ids'] is List)
        ? (scope['fnb_item_ids'] as List).map((e) => '$e').toList()
        : <String>[];
    return MembershipProgram(
      name: '${j['name'] ?? 'Kartu Stempel'}',
      enabled: '${j['status'] ?? ''}' == 'active',
      threshold: (j['threshold'] is num) ? (j['threshold'] as num).round() : 5,
      countMode: '${j['count_mode'] ?? 'visit'}',
      itemFnbIds: ids,
      rewardType: '${j['reward_type'] ?? 'free_item'}',
      rewardValue: rv,
      maxDiscountAmount: (j['max_discount_amount'] is num)
          ? (j['max_discount_amount'] as num).round()
          : null,
    );
  }

  Map<String, dynamic> toUpsertJson() => {
        'name': name,
        'enabled': enabled,
        'threshold': threshold,
        'count_mode': countMode,
        if (countMode == 'item')
          'item_scope': {'fnb_item_ids': itemFnbIds}
        else
          'item_scope': null,
        'reward_type': rewardType,
        'reward_value': {'amount': rewardValue},
        if (maxDiscountAmount != null) 'max_discount_amount': maxDiscountAmount,
      };

  MembershipProgram copyWith({
    String? name,
    bool? enabled,
    int? threshold,
    String? countMode,
    List<String>? itemFnbIds,
    String? rewardType,
    int? rewardValue,
    int? maxDiscountAmount,
  }) =>
      MembershipProgram(
        name: name ?? this.name,
        enabled: enabled ?? this.enabled,
        threshold: threshold ?? this.threshold,
        countMode: countMode ?? this.countMode,
        itemFnbIds: itemFnbIds ?? this.itemFnbIds,
        rewardType: rewardType ?? this.rewardType,
        rewardValue: rewardValue ?? this.rewardValue,
        maxDiscountAmount: maxDiscountAmount ?? this.maxDiscountAmount,
      );
}

class MembershipRepository {
  MembershipRepository(this._api);
  final ApiClient _api;

  Future<MembershipProgram> getProgram() async {
    final res = await _api.get('/admin/membership/program');
    return MembershipProgram.fromJson(
        res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<MembershipProgram> updateProgram(MembershipProgram p) async {
    final res =
        await _api.put('/admin/membership/program', body: p.toUpsertJson());
    return MembershipProgram.fromJson(
        res is Map ? Map<String, dynamic>.from(res) : p.toUpsertJson());
  }
}
