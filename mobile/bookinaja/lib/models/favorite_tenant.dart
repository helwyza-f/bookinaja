/// Tenant yang difavoritkan customer (GET /user/me/favorites).
class FavoriteTenant {
  final String tenantId;
  final String name;
  final String slug;
  final String category;
  final String logoUrl;
  final String bannerUrl;
  final String address;

  const FavoriteTenant({
    required this.tenantId,
    required this.name,
    this.slug = '',
    this.category = '',
    this.logoUrl = '',
    this.bannerUrl = '',
    this.address = '',
  });

  factory FavoriteTenant.fromJson(Map<String, dynamic> j) => FavoriteTenant(
        tenantId: '${j['tenant_id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        slug: '${j['slug'] ?? ''}',
        category: '${j['business_category'] ?? ''}',
        logoUrl: '${j['logo_url'] ?? ''}',
        bannerUrl: '${j['banner_url'] ?? ''}',
        address: '${j['address'] ?? ''}',
      );
}
