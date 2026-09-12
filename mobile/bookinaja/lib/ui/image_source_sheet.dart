import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../theme.dart';

/// Sheet pilih sumber gambar yang KONSISTEN se-app: dua kartu bersanding
/// (kiri-kanan) — Kamera & Galeri. Dipakai di sisi admin maupun customer supaya
/// tampilannya seragam. Mengembalikan [ImageSource] terpilih atau null bila batal.
Future<ImageSource?> pickImageSource(
  BuildContext context, {
  String title = 'Tambah foto',
}) {
  return showModalBottomSheet<ImageSource>(
    context: context,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
    ),
    builder: (ctx) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(
            child: Container(
              width: 40, height: 4,
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4)),
            ),
          ),
          const SizedBox(height: 14),
          Text(title, style: BKText.t17),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: _SourceCard(
                icon: Icons.photo_camera_outlined,
                label: 'Kamera',
                onTap: () => Navigator.pop(ctx, ImageSource.camera),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _SourceCard(
                icon: Icons.photo_library_outlined,
                label: 'Galeri',
                onTap: () => Navigator.pop(ctx, ImageSource.gallery),
              ),
            ),
          ]),
        ]),
      ),
    ),
  );
}

class _SourceCard extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  const _SourceCard({required this.icon, required this.label, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r14),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 20),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line),
        ),
        child: Column(children: [
          Icon(icon, size: 28, color: BK.accent),
          const SizedBox(height: 8),
          Text(label, style: BKText.bodyStrong),
        ]),
      ),
    );
  }
}
