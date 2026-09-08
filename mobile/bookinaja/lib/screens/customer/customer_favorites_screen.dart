import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/bk_image.dart';
import '../../ui/mascot.dart';
import '../../ui/toast.dart';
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
      if (mounted) BkToast.info(context, 'Dihapus dari favorit');
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menghapus favorit', subtitle: 'Coba lagi.');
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
            ? const LoadingList()
            : _error != null
                ? _refreshable(StateView(
                    mascot: MascotPose.error,
                    icon: Icons.wifi_off_rounded,
                    color: BK.crit,
                    title: 'Gagal memuat favorit',
                    hint: _error,
                    action: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent),
                      onPressed: _load,
                      child: const Text('Coba lagi'),
                    ),
                  ))
                : _items.isEmpty
                    ? _refreshable(const StateView(
                        mascot: MascotPose.empty,
                        icon: Icons.favorite_border,
                        title: 'Belum ada favorit',
                        hint: 'Tekan ikon hati ♡ di halaman tenant untuk menyimpannya di sini.',
                      ))
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 12),
                        itemBuilder: (_, i) => _card(_items[i]),
                      ),
      ),
    );
  }

  /// Bungkus state (StateView) agar tetap bisa ditarik-untuk-refresh.
  Widget _refreshable(Widget child) => LayoutBuilder(
        builder: (_, c) => SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: c.maxHeight),
            child: child,
          ),
        ),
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
                  child: BkImage(
                    t.logoUrl,
                    width: 56,
                    height: 56,
                    cdnWidth: 56,
                    error: Container(
                      width: 56, height: 56, color: BK.card2,
                      alignment: Alignment.center,
                      child: const Icon(Icons.storefront, color: BK.ink3),
                    ),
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
