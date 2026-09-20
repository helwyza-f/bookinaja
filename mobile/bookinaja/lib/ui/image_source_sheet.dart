import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../theme.dart';

/// Pemilih sumber gambar yang KONSISTEN se-app: dua kartu bersanding — Kamera &
/// Galeri. Dirender sebagai CENTER DIALOG (bukan bottom sheet) agar aman dipanggil
/// dari dalam bottom sheet lain (mis. form pengeluaran, sheet pembayaran) tanpa
/// menumpuk sheet. Mengembalikan [ImageSource] terpilih atau null bila batal.
Future<ImageSource?> pickImageSource(
  BuildContext context, {
  String title = 'Tambah foto',
}) {
  return showDialog<ImageSource>(
    context: context,
    builder: (ctx) => Dialog(
      backgroundColor: BK.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: BKText.t17),
          const SizedBox(height: 14),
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
