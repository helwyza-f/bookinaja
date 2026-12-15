import 'package:flutter/material.dart';

import '../theme.dart';
import 'ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;

/// Pilihan admin saat menandai refund booking selesai.
class BookingRefundChoice {
  const BookingRefundChoice(this.method, this.note);
  final String method; // cash | transfer
  final String note;
}

/// Sheet "Tandai sudah direfund" booking: dana dikembalikan penuh oleh tenant.
/// Bawaan Transfer (pelanggan booking biasanya tak di tempat); Tunai = uang
/// keluar dari laci shift yg sedang buka. Null bila dibatalkan.
Future<BookingRefundChoice?> showBookingRefundSheet(
  BuildContext context,
  int paidAmount,
) {
  return showModalBottomSheet<BookingRefundChoice>(
    context: context,
    isScrollControlled: true,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
    ),
    builder: (_) => _BookingRefundSheet(paidAmount: paidAmount),
  );
}

class _BookingRefundSheet extends StatefulWidget {
  const _BookingRefundSheet({required this.paidAmount});
  final int paidAmount;

  @override
  State<_BookingRefundSheet> createState() => _BookingRefundSheetState();
}

class _BookingRefundSheetState extends State<_BookingRefundSheet> {
  final _note = TextEditingController();
  String _method = 'transfer';

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Widget _methodChip(String value, String label, IconData icon) {
    final on = _method == value;
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: () => setState(() => _method = value),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: on ? BK.accentSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: on ? BK.accent : BK.line),
          ),
          child: Row(
            children: [
              Icon(icon, size: 18, color: on ? BK.accent : BK.ink3),
              const SizedBox(width: 8),
              Flexible(child: Text(label, style: BKText.bodyMd)),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        BK.s4,
        BK.s4,
        BK.s4,
        BK.s4 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Tandai sudah direfund', style: BKText.title),
              const SizedBox(height: 2),
              Text(
                'Dana dikembalikan penuh · Rp${rupiah(widget.paidAmount)}',
                style: BKText.hintN,
              ),
              const SizedBox(height: BK.s3),
              bkFieldLabel('Dikembalikan lewat', required: true),
              Row(
                children: [
                  _methodChip(
                    'transfer',
                    'Transfer',
                    Icons.account_balance_outlined,
                  ),
                  const SizedBox(width: BK.s2),
                  _methodChip('cash', 'Tunai', Icons.payments_outlined),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                _method == 'cash'
                    ? 'Uang diambil dari laci - tercatat sebagai refund tunai di shift yang sedang buka.'
                    : 'Ditransfer dari rekening usaha - laci & shift tidak terpengaruh.',
                style: BKText.hintN,
              ),
              const SizedBox(height: 2),
              Text(
                'Bila dibayar QRIS otomatis, dananya tetap masuk saldo & ikut dicairkan.',
                style: BKText.hintN,
              ),
              const SizedBox(height: BK.s3),
              bkFieldLabel('Catatan'),
              TextField(
                controller: _note,
                decoration: bkInputDecoration(
                  'Mis. transfer ke BCA a.n. pelanggan',
                ),
              ),
              const SizedBox(height: BK.s4),
              FilledButton(
                onPressed: () => Navigator.pop(
                  context,
                  BookingRefundChoice(_method, _note.text.trim()),
                ),
                child: Text('Tandai refund Rp${rupiah(widget.paidAmount)}'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
