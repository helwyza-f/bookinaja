import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/review.dart';
import '../../repositories/reviews_repository.dart';
import '../../ui/error_text.dart';
import 'review_widgets.dart';

/// Menampilkan bottom sheet form ulasan untuk sebuah booking selesai.
/// Mengembalikan true bila ulasan tersimpan.
Future<bool> showReviewSheet(
  BuildContext context, {
  required String bookingId,
  String subtitle = '',
  int initialRating = 0,
  String initialComment = '',
}) async {
  final repo = context.read<ReviewsRepository>();
  final result = await showModalBottomSheet<bool>(
    context: context,
    backgroundColor: BK.card,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (ctx) => _ReviewSheet(
      repo: repo,
      bookingId: bookingId,
      subtitle: subtitle,
      initialRating: initialRating,
      initialComment: initialComment,
    ),
  );
  return result ?? false;
}

class _ReviewSheet extends StatefulWidget {
  const _ReviewSheet({
    required this.repo,
    required this.bookingId,
    required this.subtitle,
    required this.initialRating,
    required this.initialComment,
  });
  final ReviewsRepository repo;
  final String bookingId;
  final String subtitle;
  final int initialRating;
  final String initialComment;

  @override
  State<_ReviewSheet> createState() => _ReviewSheetState();
}

class _ReviewSheetState extends State<_ReviewSheet> {
  late int _rating = widget.initialRating;
  late final TextEditingController _comment = TextEditingController(text: widget.initialComment);
  bool _busy = false;
  String? _err;

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_rating < 1) {
      setState(() => _err = 'Pilih rating bintang dulu.');
      return;
    }
    setState(() {
      _busy = true;
      _err = null;
    });
    try {
      await widget.repo.submit(bookingId: widget.bookingId, rating: _rating, comment: _comment.text.trim());
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      setState(() {
        _busy = false;
        _err = friendlyError(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(left: 20, right: 20, top: 18, bottom: MediaQuery.of(context).viewInsets.bottom + 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Beri ulasan', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: BK.ink)),
          if (widget.subtitle.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(widget.subtitle, style: const TextStyle(fontSize: 12.5, color: BK.ink3)),
          ],
          const SizedBox(height: 16),
          Center(
            child: RatingStars(
              value: _rating,
              size: 38,
              onRate: (v) => setState(() {
                _rating = v;
                _err = null;
              }),
            ),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _comment,
            maxLines: 4,
            maxLength: 500,
            style: const TextStyle(fontSize: 14, color: BK.ink),
            decoration: InputDecoration(
              hintText: 'Ceritakan pengalamanmu (opsional)',
              isDense: true,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
            ),
          ),
          if (_err != null) ...[
            const SizedBox(height: 6),
            Text(_err!, style: const TextStyle(color: BK.crit, fontSize: 12.5)),
          ],
          const SizedBox(height: 8),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
            onPressed: _busy ? null : _submit,
            child: Text(_busy ? 'Menyimpan…' : 'Kirim ulasan', style: const TextStyle(fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
  }
}

/// Daftar booking selesai yang belum diulas — pintu masuk cepat memberi ulasan.
class CustomerPendingReviewsScreen extends StatefulWidget {
  const CustomerPendingReviewsScreen({super.key});

  @override
  State<CustomerPendingReviewsScreen> createState() => _CustomerPendingReviewsScreenState();
}

class _CustomerPendingReviewsScreenState extends State<CustomerPendingReviewsScreen> {
  late final ReviewsRepository _repo = context.read<ReviewsRepository>();
  List<PendingReview> _items = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final items = await _repo.pending();
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _review(PendingReview p) async {
    final ok = await showReviewSheet(
      context,
      bookingId: p.bookingId,
      subtitle: '${p.tenantName}${p.resourceName.isNotEmpty ? ' · ${p.resourceName}' : ''}',
    );
    if (ok) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Terima kasih atas ulasannya!')));
      }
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
        title: const Text('Beri ulasan', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _items.isEmpty
                ? ListView(children: const [
                    SizedBox(height: 120),
                    Icon(Icons.rate_review_outlined, size: 46, color: BK.ink3),
                    SizedBox(height: 12),
                    Center(child: Text('Tidak ada booking yang menunggu ulasan.', style: TextStyle(color: BK.ink3))),
                  ])
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: _items.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 12),
                    itemBuilder: (_, i) {
                      final p = _items[i];
                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(p.tenantName.isEmpty ? 'Tenant' : p.tenantName,
                                      maxLines: 1, overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: BK.ink)),
                                  if (p.resourceName.isNotEmpty) ...[
                                    const SizedBox(height: 2),
                                    Text(p.resourceName, style: const TextStyle(fontSize: 12.5, color: BK.ink3)),
                                  ],
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            FilledButton(
                              style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10)),
                              onPressed: () => _review(p),
                              child: const Text('Ulas', style: TextStyle(fontWeight: FontWeight.w800)),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
      ),
    );
  }
}
