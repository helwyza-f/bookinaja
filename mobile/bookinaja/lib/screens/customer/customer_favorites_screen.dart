import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../utils/cdn_image.dart';
import '../../models/favorite_tenant.dart';
import '../../repositories/favorites_repository.dart';
import 'tenant_profile_screen.dart';

/// Daftar tenant favorit customer.
class CustomerFavoritesScreen extends StatefulWidget {
  const CustomerFavoritesScreen({super.key});

  @override
  State<CustomerFavoritesScreen> createState() => _CustomerFavoritesScreenState();
}

class _CustomerFavoritesScreenState extends State<CustomerFavoritesScreen> {
  late final FavoritesRepository _repo = context.read<FavoritesRepository>();
  List<FavoriteTenant> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await _repo.list();
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Gagal memuat favorit.';
        _loading = false;
      });
    }
  }

  Future<void> _remove(FavoriteTenant t) async {
    setState(() => _items = _items.where((e) => e.tenantId != t.tenantId).toList());
    try {
      await _repo.remove(t.tenantId);
    } catch (_) {
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Favorit', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? _center(_error!, Icons.error_outline)
                : _items.isEmpty
                    ? _center('Belum ada tenant favorit.\nTekan ikon hati di halaman tenant.', Icons.favorite_border)
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 12),
                        itemBuilder: (_, i) => _card(_items[i]),
                      ),
      ),
    );
  }

  Widget _center(String msg, IconData icon) => ListView(
        children: [
          const SizedBox(height: 120),
          Icon(icon, size: 46, color: BK.ink3),
          const SizedBox(height: 12),
          Center(child: Text(msg, textAlign: TextAlign.center, style: const TextStyle(color: BK.ink3))),
        ],
      );

  Widget _card(FavoriteTenant t) => Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.radius),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name)),
          ),
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    width: 56,
                    height: 56,
                    color: BK.card2,
                    child: t.logoUrl.isNotEmpty
                        ? Image.network(cdnImage(t.logoUrl, width: 56), fit: BoxFit.cover,
                            errorBuilder: (_, _, _) => const Icon(Icons.storefront, color: BK.ink3))
                        : const Icon(Icons.storefront, color: BK.ink3),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: BK.ink)),
                      if (t.category.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(t.category, style: const TextStyle(fontSize: 12, color: BK.ink3)),
                      ],
                      if (t.address.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(t.address,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
                      ],
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.favorite, color: BK.crit),
                  onPressed: () => _remove(t),
                  tooltip: 'Hapus dari favorit',
                ),
              ],
            ),
          ),
        ),
      );
}
