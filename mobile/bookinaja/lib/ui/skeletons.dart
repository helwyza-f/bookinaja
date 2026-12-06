import 'package:flutter/material.dart';
import '../theme.dart';
import 'responsive.dart';

/// Kerangka skeleton shimmer per bentuk layar - pengganti loading spinner.
/// Semua memakai [BKSkeleton] (shimmer sweep) dari theme.dart, dibentuk agar
/// menyerupai tata letak layar tujuan sehingga transisi ke konten mulus.

/// Baris "kartu" generik: avatar + dua garis teks. Dipakai list & detail.
class _SkelRow extends StatelessWidget {
  final double avatar;
  const _SkelRow({this.avatar = 44});
  @override
  Widget build(BuildContext context) {
    return Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
      BKSkeleton(width: avatar, height: avatar, radius: 12),
      const SizedBox(width: 12),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
          BKSkeleton(width: 150, height: 12, radius: 6),
          SizedBox(height: 8),
          BKSkeleton(width: 90, height: 10, radius: 6),
        ]),
      ),
      const SizedBox(width: 12),
      const BKSkeleton(width: 48, height: 18, radius: 999),
    ]);
  }
}

/// Skeleton layar Resource - daftar kartu (thumb + nama + status switch),
/// menyerupai `_ResourceCard` supaya transisi loading→data tak "meloncat".
class BKResourceListSkeleton extends StatelessWidget {
  final int rows;
  const BKResourceListSkeleton({super.key, this.rows = 6});
  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
      itemCount: rows,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (_, _) => const _SkelCard(child: _SkelRow(avatar: 46)),
    );
  }
}

/// Skeleton grid katalog (pilih resource / menu) - kartu bergambar 2 kolom (HP)
/// / menyesuaikan lebar (tablet), aspect 0.74 - sama dgn grid aslinya sehingga
/// transisi loading→data mulus.
class BKResourceGridSkeleton extends StatelessWidget {
  final int count;
  const BKResourceGridSkeleton({super.key, this.count = 8});
  @override
  Widget build(BuildContext context) {
    return GridView.builder(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
      gridDelegate: context.isTablet
          ? const SliverGridDelegateWithMaxCrossAxisExtent(
              maxCrossAxisExtent: 200, childAspectRatio: 0.74, mainAxisSpacing: 12, crossAxisSpacing: 12)
          : const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2, childAspectRatio: 0.74, mainAxisSpacing: 12, crossAxisSpacing: 12),
      itemCount: count,
      itemBuilder: (_, _) => const _SkelCatalogCard(),
    );
  }
}

/// Kartu katalog skeleton: area gambar besar (shimmer) + dua baris teks pendek.
class _SkelCatalogCard extends StatelessWidget {
  const _SkelCatalogCard();
  @override
  Widget build(BuildContext context) {
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: const Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Expanded(child: BKSkeleton(width: double.infinity, height: double.infinity, radius: 0)),
        Padding(
          padding: EdgeInsets.fromLTRB(11, 9, 11, 11),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            BKSkeleton(width: 92, height: 11, radius: 6),
            SizedBox(height: 7),
            BKSkeleton(width: 56, height: 10, radius: 6),
          ]),
        ),
      ]),
    );
  }
}

/// Kartu putih pembungkus (senada [BKCard]) untuk skeleton.
class _SkelCard extends StatelessWidget {
  final Widget child;
  const _SkelCard({required this.child});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: child,
      );
}

/// Skeleton layar detail (Booking / Transaksi): hero + tile ringkasan + seksi.
class BKDetailSkeleton extends StatelessWidget {
  const BKDetailSkeleton({super.key});
  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      physics: const NeverScrollableScrollPhysics(),
      children: [
        // Hero
        BKSkeleton(width: double.infinity, height: 150, radius: BK.rLg),
        const SizedBox(height: 14),
        // Tile ringkasan (3)
        Row(children: const [
          Expanded(child: BKSkeleton(height: 58, radius: 16)),
          SizedBox(width: 10),
          Expanded(child: BKSkeleton(height: 58, radius: 16)),
          SizedBox(width: 10),
          Expanded(child: BKSkeleton(height: 58, radius: 16)),
        ]),
        const SizedBox(height: 20),
        // Seksi: header + kartu berisi baris
        const BKSkeleton(width: 140, height: 14, radius: 6),
        const SizedBox(height: 12),
        _SkelCard(
          child: Column(children: const [
            _SkelRow(avatar: 34),
            SizedBox(height: 14),
            _SkelRow(avatar: 34),
          ]),
        ),
        const SizedBox(height: 18),
        const BKSkeleton(width: 110, height: 14, radius: 6),
        const SizedBox(height: 12),
        _SkelCard(
          child: Column(children: const [
            _SkelRow(avatar: 30),
            SizedBox(height: 14),
            _SkelRow(avatar: 30),
            SizedBox(height: 14),
            _SkelRow(avatar: 30),
          ]),
        ),
      ],
    );
  }
}

/// Skeleton daftar INLINE (tanpa scroll sendiri) - aman disisipkan di dalam
/// Column/ListView yang sudah menggulir (mis. section "Riwayat poin").
class BKInlineListSkeleton extends StatelessWidget {
  final int rows;
  const BKInlineListSkeleton({super.key, this.rows = 3});
  @override
  Widget build(BuildContext context) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      for (int i = 0; i < rows; i++) ...[
        const _SkelRow(avatar: 38),
        if (i < rows - 1) const SizedBox(height: 16),
      ],
    ]);
  }
}

/// Skeleton layar setelan/form: judul + beberapa blok kartu berisi field.
class BKSettingsSkeleton extends StatelessWidget {
  final int groups;
  const BKSettingsSkeleton({super.key, this.groups = 3});
  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      physics: const NeverScrollableScrollPhysics(),
      children: [
        for (int g = 0; g < groups; g++) ...[
          const BKSkeleton(width: 120, height: 12, radius: 6), // label grup
          const SizedBox(height: 10),
          _SkelCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
              BKSkeleton(width: double.infinity, height: 14, radius: 6),
              SizedBox(height: 12),
              BKSkeleton(width: 220, height: 12, radius: 6),
              SizedBox(height: 16),
              BKSkeleton(width: double.infinity, height: 42, radius: 12), // field
            ]),
          ),
          const SizedBox(height: 20),
        ],
      ],
    );
  }
}
