import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/pos_order.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import '../ui/error_text.dart';
import '../ui/toast.dart';
import 'ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;

/// Sheet refund pesanan: uang dikembalikan tenant sendiri (tunai/transfer) -
/// QRIS otomatis tak punya API refund, sistem mencatat. [cancel] = sekaligus
/// batalkan pesanan (nominal terkunci = seluruh pembayaran). PIN manajer
/// diminta otomatis oleh API client bila tenant mengaturnya.
/// Hasil: true bila refund tercatat.
Future<bool> showOrderRefundSheet(
  BuildContext context,
  PosOrder order, {
  bool cancel = false,
  int? amount,
  String? reason,
}) async {
  final ok = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
    ),
    builder: (_) => _OrderRefundSheet(
      order: order,
      cancel: cancel,
      amount: amount,
      reason: reason,
    ),
  );
  return ok == true;
}

class _OrderRefundSheet extends StatefulWidget {
  const _OrderRefundSheet({
    required this.order,
    required this.cancel,
    this.amount,
    this.reason,
  });
  final PosOrder order;
  final bool cancel;
  final int? amount;
  final String? reason;

  @override
  State<_OrderRefundSheet> createState() => _OrderRefundSheetState();
}

class _OrderRefundSheetState extends State<_OrderRefundSheet> {
  late final TextEditingController _amount;
  late final TextEditingController _reason;
  String _method = 'cash';
  bool _busy = false;

  int get _max => widget.order.paidAmount;

  @override
  void initState() {
    super.initState();
    final o = widget.order;
    final initial = widget.cancel
        ? _max
        : (widget.amount ?? (o.overpaid > 0 ? o.overpaid : _max));
    _amount = TextEditingController(text: '${initial.clamp(0, _max)}');
    _reason = TextEditingController(
      text:
          widget.reason ??
          (o.overpaid > 0 && !widget.cancel ? 'Kelebihan bayar' : ''),
    );
  }

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  int get _n => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), '')) ?? 0;
  bool get _valid => _n > 0 && _n <= _max && _reason.text.trim().isNotEmpty;

  Future<void> _submit() async {
    if (!_valid || _busy) return;
    setState(() => _busy = true);
    try {
      await context.read<PosController>().refundOrder(
        widget.order.id,
        amount: _n,
        method: _method,
        reason: _reason.text.trim(),
        cancel: widget.cancel,
      );
      if (!mounted) return;
      BkToast.success(
        context,
        widget.cancel
            ? 'Pesanan dibatalkan & refund dicatat'
            : 'Refund Rp${rupiah(_n)} dicatat',
      );
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted)
        BkToast.error(
          context,
          'Gagal mencatat refund',
          subtitle: friendlyError(e),
        );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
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
    final o = widget.order;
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
              Text(
                widget.cancel ? 'Batalkan & refund' : 'Refund',
                style: BKText.title,
              ),
              const SizedBox(height: 2),
              Text(
                '${o.orderNumber} · dibayar Rp${rupiah(o.paidAmount)}',
                style: BKText.hintN,
              ),
              const SizedBox(height: BK.s3),
              Container(
                padding: const EdgeInsets.all(BK.s3),
                decoration: BoxDecoration(
                  color: BK.pendSoft,
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
                child: Text(
                  widget.cancel
                      ? 'Kembalikan seluruh pembayaran ke pelanggan, lalu pesanan dibatalkan. '
                            'Uang dikembalikan langsung dari kasir - sistem hanya mencatat.'
                      : 'Kembalikan uangnya langsung dari kasir (tunai atau transfer). Sistem hanya mencatat; '
                            'pembayaran pesanan berkurang sebesar nominal ini.',
                  style: BKText.bodySm,
                ),
              ),
              const SizedBox(height: BK.s3),
              bkFieldLabel('Dikembalikan lewat', required: true),
              Row(
                children: [
                  _methodChip('cash', 'Tunai', Icons.payments_outlined),
                  const SizedBox(width: BK.s2),
                  _methodChip(
                    'transfer',
                    'Transfer',
                    Icons.account_balance_outlined,
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                _method == 'cash'
                    ? 'Uang diambil dari laci - tercatat sebagai refund tunai di shift yang sedang buka.'
                    : 'Ditransfer dari rekening usaha - laci & shift tidak terpengaruh.',
                style: BKText.hintN,
              ),
              if (o.paymentMethod == 'bookinaja_qris') ...[
                const SizedBox(height: 2),
                Text(
                  'Dana QRIS otomatis tetap masuk saldo & ikut dicairkan.',
                  style: BKText.hintN,
                ),
              ],
              const SizedBox(height: BK.s3),
              bkFieldLabel('Nominal', required: true),
              TextField(
                controller: _amount,
                enabled: !widget.cancel,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: bkInputDecoration('0', prefix: 'Rp '),
                onChanged: (_) => setState(() {}),
              ),
              if (!widget.cancel) ...[
                const SizedBox(height: 4),
                Text('Maksimal Rp${rupiah(_max)}', style: BKText.hintN),
              ],
              const SizedBox(height: BK.s3),
              bkFieldLabel('Alasan', required: true),
              TextField(
                controller: _reason,
                decoration: bkInputDecoration(
                  widget.cancel
                      ? 'Mis. menu habis, pelanggan batal'
                      : 'Mis. bayar dobel, item habis',
                ),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: BK.s4),
              FilledButton(
                style: widget.cancel
                    ? FilledButton.styleFrom(backgroundColor: BK.crit)
                    : null,
                onPressed: _valid && !_busy ? _submit : null,
                child: _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(
                        widget.cancel
                            ? 'Batalkan & catat refund Rp${rupiah(_n)}'
                            : 'Catat refund Rp${rupiah(_n)}',
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
