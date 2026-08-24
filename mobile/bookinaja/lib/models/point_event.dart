/// Satu baris riwayat poin loyalti (GET /user/me/points).
class PointEvent {
  final String id;
  final String tenantName;
  final String eventType; // earn | redeem | adjust | ...
  final int points; // bisa negatif (redeem)
  final String description;
  final DateTime createdAt;

  const PointEvent({
    required this.id,
    this.tenantName = '',
    this.eventType = '',
    this.points = 0,
    this.description = '',
    required this.createdAt,
  });

  factory PointEvent.fromJson(Map<String, dynamic> j) {
    int p(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
    return PointEvent(
      id: '${j['id'] ?? ''}',
      tenantName: '${j['tenant_name'] ?? ''}',
      eventType: '${j['event_type'] ?? ''}',
      points: p(j['points']),
      description: '${j['description'] ?? ''}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.toLocal() ?? DateTime.now(),
    );
  }
}
