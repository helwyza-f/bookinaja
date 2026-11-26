import 'package:flutter/material.dart';
import '../theme.dart';

/// Sheet urut/filter bersama (Piutang): tiap grup = judul + opsi pilih-satu.
/// Mengembalikan pilihan baru per grup, atau null bila ditutup tanpa Terapkan.
Future<List<String>?> showFilterSheet(
  BuildContext context,
  List<(String title, List<(String key, String label)> opts, String selected)> groups,
) {
  final sel = [for (final g in groups) g.$3];
  return showModalBottomSheet<List<String>>(
    context: context,
    backgroundColor: BK.card,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, set) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Center(
              child: Container(
                width: 40, height: 4,
                margin: const EdgeInsets.only(bottom: 4),
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
              ),
            ),
            for (int gi = 0; gi < groups.length; gi++) ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 2),
                child: Text(groups[gi].$1.toUpperCase(), style: BKText.hintN.copyWith(fontWeight: FontWeight.w700)),
              ),
              for (final o in groups[gi].$2)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                  child: Material(
                    color: sel[gi] == o.$1 ? BK.accentSoft : Colors.transparent,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(BK.rSm),
                      onTap: () => set(() => sel[gi] = o.$1),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                        child: Row(children: [
                          Expanded(
                            child: Text(o.$2,
                                style: sel[gi] == o.$1
                                    ? BKText.bodyMd.copyWith(color: BK.accent, fontWeight: FontWeight.w700)
                                    : BKText.bodyMd),
                          ),
                          if (sel[gi] == o.$1) const Icon(Icons.check_rounded, color: BK.accent, size: 18),
                        ]),
                      ),
                    ),
                  ),
                ),
            ],
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: FilledButton(onPressed: () => Navigator.of(ctx).pop(sel), child: const Text('Terapkan')),
            ),
          ]),
        ),
      ),
    ),
  );
}

/// Tombol ikon filter (biru saat ada filter non-default).
Widget filterIconButton({required bool active, required VoidCallback onTap, double size = 44}) => Material(
      color: active ? BK.accent.withValues(alpha: 0.08) : BK.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(BK.rSm),
        side: BorderSide(color: active ? BK.accent : BK.line),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: onTap,
        child: SizedBox(
          width: size, height: size,
          child: Stack(alignment: Alignment.center, children: [
            Icon(Icons.tune_rounded, size: 20, color: active ? BK.accent : BK.ink2),
            if (active)
              Positioned(
                top: size * 0.18, right: size * 0.18,
                child: Container(
                  width: 7, height: 7,
                  decoration: BoxDecoration(color: BK.accent, shape: BoxShape.circle, border: Border.all(color: BK.card, width: 1.5)),
                ),
              ),
          ]),
        ),
      ),
    );


/// Kartu hero laporan (gradasi brand, 1 angka utama) — dipakai _DetailHero &
/// section yang memuat datanya sendiri (Stok).
Widget reportHeroCard(String cap, String big, String sub, double? delta) {
  return Container(
    width: double.infinity,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: BK.heroGradient,
      ),
      borderRadius: BorderRadius.circular(BK.radius),
    ),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Text(cap, style: BKText.bodySm.copyWith(color: Colors.white70)),
        const Spacer(),
        if (delta != null)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(BK.r20)),
            child: Text('${delta >= 0 ? '▲' : '▼'} ${delta.abs().toStringAsFixed(0)}%',
                style: BKText.small.copyWith(color: Colors.white)),
          ),
      ]),
      const SizedBox(height: 8),
      Text(big, style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
      const SizedBox(height: 4),
      Text(sub, style: BKText.hintN.copyWith(color: Colors.white70)),
    ]),
  );
}

