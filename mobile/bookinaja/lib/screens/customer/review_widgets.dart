import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/review.dart';
import '../../repositories/favorites_repository.dart';
import '../../repositories/reviews_repository.dart';
import '../../state/auth_controller.dart';
import '../../ui/toast.dart';
import 'customer_auth_screen.dart';

/// Bintang rating. [onRate] non-null → interaktif (form ulasan).
class RatingStars extends StatelessWidget {
  const RatingStars({super.key, required this.value, this.size = 16, this.onRate, this.color = BK.pend});
  final int value;
  final double size;
  final Color color;
  final ValueChanged<int>? onRate;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: List.generate(5, (i) {
        final filled = i < value;
        final star = Icon(filled ? Icons.star_rounded : Icons.star_outline_rounded, size: size, color: filled ? color : BK.ink3);
        if (onRate == null) return star;
        return GestureDetector(
          onTap: () => onRate!(i + 1),
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 2), child: Icon(filled ? Icons.star_rounded : Icons.star_outline_rounded, size: size, color: filled ? color : BK.ink3)),
        );
      }),
    );
  }
}

/// Tombol hati favorit tenant. Memuat status awal dari daftar favorit.
class FavoriteHeart extends StatefulWidget {
  const FavoriteHeart({super.key, required this.tenantId});
  final String tenantId;

  @override
  State<FavoriteHeart> createState() => _FavoriteHeartState();
}

class _FavoriteHeartState extends State<FavoriteHeart> {
  late final FavoritesRepository _repo = context.read<FavoritesRepository>();
  bool _fav = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadStatus();
  }

  Future<void> _loadStatus() async {
    if (widget.tenantId.isEmpty) return;
    // Guest: favorit butuh akun → jangan panggil endpoint authed (hindari 401
    // & heart tetap kosong). Status dimuat setelah login.
    if (!context.read<AuthController>().isCustomer) return;
    try {
      final fav = await _repo.isFavorite(widget.tenantId);
      if (!mounted) return;
      setState(() => _fav = fav);
    } catch (_) {}
  }

  Future<void> _toggle() async {
    if (_busy || widget.tenantId.isEmpty) return;
    // Guest tap favorit = titik commit → arahkan login, lalu muat status.
    if (!context.read<AuthController>().isCustomer) {
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const CustomerAuthScreen()),
      );
      if (!mounted) return;
      if (context.read<AuthController>().isCustomer) _loadStatus();
      return;
    }
    final next = !_fav;
    setState(() {
      _fav = next;
      _busy = true;
    });
    try {
      if (next) {
        await _repo.add(widget.tenantId);
      } else {
        await _repo.remove(widget.tenantId);
      }
      if (mounted) {
        next
            ? BkToast.success(context, 'Ditambahkan ke favorit')
            : BkToast.info(context, 'Dihapus dari favorit');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _fav = !next);
        BkToast.error(context, 'Gagal memperbarui favorit', subtitle: 'Coba lagi.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return IconButton(
      icon: Icon(_fav ? Icons.favorite : Icons.favorite_border, color: _fav ? BK.crit : Colors.white),
      tooltip: _fav ? 'Hapus dari favorit' : 'Tambah ke favorit',
      onPressed: _toggle,
    );
  }
}

/// Ringkasan ulasan di halaman tenant: rata-rata + beberapa ulasan + tautan
/// "lihat semua".
class TenantReviewsSection extends StatefulWidget {
  const TenantReviewsSection({super.key, required this.tenantId, required this.tenantName, this.initial});
  final String tenantId;
  final String tenantName;

  /// Ringkasan ulasan yang sudah dibundel dari /public/landing. Bila ada, widget
  /// tak fetch ulang (hemat 1 request saat buka profil).
  final TenantReviews? initial;

  @override
  State<TenantReviewsSection> createState() => _TenantReviewsSectionState();
}

class _TenantReviewsSectionState extends State<TenantReviewsSection> {
  late final ReviewsRepository _repo = context.read<ReviewsRepository>();
  TenantReviews? _data;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    if (widget.initial != null) {
      _data = widget.initial;
      _loading = false;
    } else {
      _load();
    }
  }

  Future<void> _load() async {
    try {
      final data = await _repo.forTenant(widget.tenantId, limit: 3);
      if (!mounted) return;
      setState(() {
        _data = data;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const SizedBox.shrink();
    final data = _data;
    if (data == null) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('ULASAN',
            style: BKText.micro.copyWith(letterSpacing: 0.8)),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
          child: data.count == 0
              ? Text('Belum ada ulasan. Jadilah yang pertama setelah booking selesai.',
                  style: BKText.bodyMdN.copyWith(color: BK.ink3))
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(data.average.toStringAsFixed(1),
                            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: BK.ink)),
                        const SizedBox(width: 8),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            RatingStars(value: data.average.round(), size: 15),
                            const SizedBox(height: 2),
                            Text('${data.count} ulasan', style: BKText.captionN),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    for (final r in data.items) ...[
                      const Divider(color: BK.line, height: 18),
                      _reviewRow(r),
                    ],
                    const SizedBox(height: 10),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => TenantReviewsScreen(tenantId: widget.tenantId, tenantName: widget.tenantName),
                        )),
                        child: const Text('Lihat semua ulasan', style: TextStyle(fontWeight: FontWeight.w700)),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}

Widget _reviewRow(Review r) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(r.customerName.isEmpty ? 'Pelanggan' : r.customerName,
                  maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
            ),
            RatingStars(value: r.rating, size: 13),
          ],
        ),
        if (r.comment.isNotEmpty) ...[
          const SizedBox(height: 3),
          Text(r.comment, style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.45)),
        ],
      ],
    );

/// Daftar lengkap ulasan sebuah tenant.
class TenantReviewsScreen extends StatefulWidget {
  const TenantReviewsScreen({super.key, required this.tenantId, required this.tenantName});
  final String tenantId;
  final String tenantName;

  @override
  State<TenantReviewsScreen> createState() => _TenantReviewsScreenState();
}

class _TenantReviewsScreenState extends State<TenantReviewsScreen> {
  late final ReviewsRepository _repo = context.read<ReviewsRepository>();
  TenantReviews? _data;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await _repo.forTenant(widget.tenantId, limit: 100);
      if (!mounted) return;
      setState(() {
        _data = data;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Ulasan', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: _loading
          ? const LoadingList()
          : data == null || data.items.isEmpty
              ? const Center(child: Text('Belum ada ulasan.', style: TextStyle(color: BK.ink3)))
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: data.items.length + 1,
                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                  itemBuilder: (_, i) {
                    if (i == 0) {
                      return Row(
                        children: [
                          Text(data.average.toStringAsFixed(1),
                              style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: BK.ink)),
                          const SizedBox(width: 10),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              RatingStars(value: data.average.round(), size: 18),
                              const SizedBox(height: 2),
                              Text('${data.count} ulasan', style: BKText.bodySmN),
                            ],
                          ),
                        ],
                      );
                    }
                    final r = data.items[i - 1];
                    return Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
                      child: _reviewRow(r),
                    );
                  },
                ),
    );
  }
}
