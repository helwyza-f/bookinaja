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
  const CustomerFavoritesScreen({super.key, this.embedded = false});
  /// Di dalam tab Tempat (tanpa AppBar sendiri).
  final bool embedded;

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
      appBar: widget.embedded ? null : AppBar(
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
                  borderRadius: BorderRadius.circular(BK.r14),
                  child: BkImage(
                    t.logoUrl,
                    width: 64,
                    height: 64,
                    cdnWidth: 128,
                    error: Container(
                      width: 64, height: 64, color: BK.card2,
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
                          style: BKText.h3),
                      if (t.category.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: BK.accentSoft,
                            borderRadius: BorderRadius.circular(BK.rPill),
                          ),
                          child: Text(_prettyCategory(t.category),
                              style: BKText.micro.copyWith(
                                  color: BK.accent, fontWeight: FontWeight.w700, letterSpacing: 0)),
                        ),
                      ],
                      if (t.address.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(Icons.place_outlined, size: 13, color: BK.ink3),
                            const SizedBox(width: 3),
                            Expanded(
                              child: Text(t.address,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: BKText.hintN),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                _HeartButton(onTap: () => _remove(t)),
              ],
            ),
          ),
        ),
      );

  /// Kategori mentah (mis. "gaming_hub") → ramah dibaca ("Gaming Hub").
  String _prettyCategory(String raw) => raw
      .replaceAll('_', ' ')
      .split(' ')
      .where((w) => w.isNotEmpty)
      .map((w) => '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');
}

/// Tombol hati "hapus favorit" - ikon dalam lingkaran lembut agar tak terlihat
/// telanjang di pojok kartu.
class _HeartButton extends StatelessWidget {
  const _HeartButton({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Hapus dari favorit',
      child: InkResponse(
        onTap: onTap,
        radius: 24,
        child: Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(
            color: BK.crit.withValues(alpha: 0.10),
            shape: BoxShape.circle,
          ),
          child: const Icon(Icons.favorite, color: BK.crit, size: 19),
        ),
      ),
    );
  }
}
