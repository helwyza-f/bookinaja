import 'package:flutter/material.dart';
import '../theme.dart';

/// Dialog konfirmasi hapus transaksi (booking/order) — warning tegas +
/// alasan wajib. Mengembalikan alasan (trim) bila dikonfirmasi, atau null bila
/// dibatalkan. Dipakai booking & kasir order detail.
Future<String?> showDeleteTxnDialog(BuildContext context, {required String label}) {
  return showDialog<String>(
    context: context,
    builder: (_) => _DeleteTxnDialog(label: label),
  );
}

class _DeleteTxnDialog extends StatefulWidget {
  const _DeleteTxnDialog({required this.label});
  final String label; // mis. 'booking' / 'order'

  @override
  State<_DeleteTxnDialog> createState() => _DeleteTxnDialogState();
}

class _DeleteTxnDialogState extends State<_DeleteTxnDialog> {
  final _reason = TextEditingController();
  bool _err = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  void _submit() {
    final r = _reason.text.trim();
    if (r.isEmpty) {
      setState(() => _err = true);
      return;
    }
    Navigator.of(context).pop(r);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Row(children: [
        const Icon(Icons.warning_amber_rounded, color: BK.crit),
        const SizedBox(width: 8),
        Expanded(child: Text('Hapus ${widget.label}?', style: BKText.title)),
      ]),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Transaksi akan dihapus dari SEMUA laporan (omzet, transaksi, dll) '
            'secara permanen. Tindakan ini TIDAK BISA dibalikkan dari aplikasi.',
            style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.4),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _reason,
            autofocus: true,
            minLines: 1,
            maxLines: 3,
            onChanged: (_) {
              if (_err) setState(() => _err = false);
            },
            decoration: InputDecoration(
              labelText: 'Alasan hapus (wajib)',
              hintText: 'mis. salah input, transaksi dobel',
              errorText: _err ? 'Isi alasan dulu' : null,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Batal')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.crit),
          onPressed: _submit,
          child: const Text('Hapus permanen'),
        ),
      ],
    );
  }
}
