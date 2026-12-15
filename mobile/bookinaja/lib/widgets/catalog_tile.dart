import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../theme.dart';
import '../utils/cdn_image.dart';

/// Grid delegate katalog yang sama dgn kasir: HP 2 kolom, tablet ±160px/kolom.
/// [sheet]: kartu sedikit lebih pendek agar lebih banyak baris muat di sheet.
SliverGridDelegate catalogGridDelegate(bool tablet, {bool sheet = false}) =>
    tablet
    ? SliverGridDelegateWithMaxCrossAxisExtent(
        maxCrossAxisExtent: 160,
        childAspectRatio: sheet ? 0.95 : 0.80,
        mainAxisSpacing: 12,
        crossAxisSpacing: 12,
      )
    : const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 2,
        childAspectRatio: 0.80,
        mainAxisSpacing: 12,
        crossAxisSpacing: 12,
      );

/// Kartu katalog menu (gambar, badge stok, nama, harga, kontrol qty) - satu
/// tampilan untuk grid kasir & sheet "Tambah item/menu" (pesanan & booking)
/// agar konsisten. State qty dipegang pemanggil lewat callback.
class CatalogTile extends StatelessWidget {
  final MenuItem m;
  final int qty;
  final VoidCallback onAdd;
  final VoidCallback? onRemove;
  final VoidCallback? onEditQty;
  const CatalogTile({
    super.key,
    required this.m,
    required this.qty,
    required this.onAdd,
    this.onRemove,
    this.onEditQty,
  });

  @override
  Widget build(BuildContext context) {
    // Seluruh kartu adalah tombol tambah - ketuk di mana pun menambah 1.
    // Kontrol qty ringkas mengambang di sudut gambar (bukan CTA "Tambah"
    // besar yang membuat katalog ramai & tinggi kartu tak seragam).
    return InkWell(
      onTap: onAdd,
      borderRadius: BorderRadius.circular(BK.radius),
      child: BKCard(
        padding: EdgeInsets.zero,
        border: qty > 0 ? BK.accent : BK.line,
        // Gambar FLEKSIBEL (Expanded) mengisi sisa tinggi sel, teks tinggi
        // natural di bawah → kartu boleh dipendekkan tanpa overflow: gambar
        // yang menyusut, bukan teks yang ke-clip.
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ClipRRect(
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(BK.radius),
                    ),
                    child: m.hasImage
                        ? CachedNetworkImage(
                            // cache disk → tak re-download tiap scroll/rebuild.
                            imageUrl: cdnImage(m.imageUrl, width: 320),
                            fit: BoxFit.cover,
                            fadeInDuration: const Duration(milliseconds: 150),
                            placeholder: (ctx, _) => CatalogThumbPlaceholder(
                              loading: true,
                              label: m.name,
                            ),
                            errorWidget: (ctx, _, _) =>
                                CatalogThumbPlaceholder(label: m.name),
                          )
                        : CatalogThumbPlaceholder(label: m.name),
                  ),
                  // Kontrol qty di sudut kanan-bawah gambar (di luar ClipRRect
                  // → shadow tak ke-clip): "+" bulat saat 0, stepper pil saat dipilih.
                  Positioned(
                    right: 8,
                    bottom: 8,
                    child: qty == 0
                        ? _addFab(onAdd)
                        : (m.hasOptions || m.hasVariants || onRemove == null)
                        // Ber-opsi: tiap kombinasi = baris sendiri di keranjang;
                        // di kartu cukup jumlah total + tambah (buka pemilih).
                        ? _optionCountPill(qty, onAdd)
                        : _qtyPill(qty, onRemove!, onAdd, onEditQty ?? () {}),
                  ),
                  // Badge stok (item dilacak atau ber-resep): sisa/menipis/habis.
                  if (m.trackStock || m.hasRecipe)
                    Positioned(left: 8, top: 8, child: _stockBadge(m)),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(11, 8, 11, 9),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    m.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyMd.copyWith(
                      fontWeight: FontWeight.w800,
                      height: 1.1,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    priceRangeLabel(m.price, m.variants, rupiah),
                    style: BKText.bodySm.copyWith(
                      fontWeight: FontWeight.w800,
                      color: BK.accent,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Badge stok kecil di kartu katalog untuk item yang dilacak.
  Widget _stockBadge(MenuItem m) {
    final (Color color, String label) = switch (m.stockStatus) {
      'out' => (BK.crit, 'Habis'),
      'low' => (BK.pend, 'Sisa ${m.qtyLabel}'),
      _ => (BK.live, 'Sisa ${m.qtyLabel}'),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(BK.r20),
      ),
      child: Text(
        label,
        style: BKText.micro.copyWith(
          color: Colors.white,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  /// "+" bulat mengambang - penanda kartu bisa diketuk untuk menambah.
  Widget _optionCountPill(int qty, VoidCallback onAdd) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onAdd,
    child: Container(
      height: 44,
      padding: const EdgeInsets.only(left: 14, right: 10),
      decoration: BoxDecoration(
        color: BK.accent,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('$qty', style: BKText.bodyStrong.copyWith(color: Colors.white)),
          const SizedBox(width: 4),
          const Icon(Icons.add_rounded, color: Colors.white, size: 22),
        ],
      ),
    ),
  );

  Widget _addFab(VoidCallback onTap) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onTap,
    child: Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: BK.accent,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: const Icon(Icons.add_rounded, color: Colors.white, size: 24),
    ),
  );

  /// Stepper pil [− n +] mengambang saat item sudah di keranjang. Dibungkus
  /// GestureDetector opaque agar ketukan di sela tombol TIDAK tembus ke tap
  /// "tambah" kartu di belakangnya (dulu bikin pencet kurang malah nambah).
  Widget _qtyPill(
    int qty,
    VoidCallback onRemove,
    VoidCallback onAdd,
    VoidCallback onEditQty,
  ) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () {},
    child: Container(
      height: 44,
      padding: const EdgeInsets.symmetric(horizontal: 5),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _stepBtn(
            qty > 1 ? Icons.remove : Icons.delete_outline_rounded,
            onRemove,
          ),
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: onEditQty,
            child: Container(
              height: 40,
              constraints: const BoxConstraints(minWidth: 34),
              alignment: Alignment.center,
              child: Text(
                '$qty',
                style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900),
              ),
            ),
          ),
          _stepBtn(Icons.add, onAdd),
        ],
      ),
    ),
  );

  Widget _stepBtn(IconData i, VoidCallback onTap) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onTap,
    child: Container(
      width: 40,
      height: 40,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: BK.accent,
        borderRadius: BorderRadius.circular(BK.r10),
      ),
      child: Icon(i, color: Colors.white, size: 20),
    ),
  );
}

class CatalogThumbPlaceholder extends StatelessWidget {
  final bool loading;
  final String label;
  const CatalogThumbPlaceholder({
    super.key,
    this.loading = false,
    this.label = '',
  });

  @override
  Widget build(BuildContext context) {
    // Saat memuat gambar → shimmer (bukan spinner) - lebih halus & konsisten.
    if (loading) {
      return const BKSkeleton(
        width: double.infinity,
        height: double.infinity,
        radius: 0,
      );
    }
    final initials = _placeholderInitials(label);
    return Container(
      // Placeholder biru-muda brand (bukan biru pekat) agar tombol + & harga
      // tetap menonjol - tenang, on-brand, sementara sampai ada foto asli.
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [BK.accentSoft, BK.accent.withValues(alpha: 0.22)],
        ),
      ),
      child: Center(
        child: Text(
          initials,
          style: BKText.h1.copyWith(
            fontWeight: FontWeight.w900,
            color: BK.accent,
            letterSpacing: 1,
          ),
        ),
      ),
    );
  }

  String _placeholderInitials(String name) {
    final words = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty)
        .toList();
    if (words.isEmpty) return 'M';
    if (words.length == 1) {
      final word = words.first;
      if (word.length <= 2) return word.toUpperCase();
      return word.substring(0, 2).toUpperCase();
    }
    final first = words.first[0];
    final second = words[1][0];
    return (first + second).toUpperCase();
  }
}
