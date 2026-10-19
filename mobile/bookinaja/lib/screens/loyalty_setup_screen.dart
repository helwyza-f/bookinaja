import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/loyalty_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../utils/money_input.dart';

/// Setup/Edit Program Loyalti. Pemilih tipe (7) + form config adaptif; dibuka
/// dari dashboard loyalti. Tipe belum tersedia tampil "segera hadir". Fase 0:
/// tipe Stempel penuh. Pop(true) saat tersimpan agar dashboard refresh.
class LoyaltySetupScreen extends StatefulWidget {
  const LoyaltySetupScreen({super.key});

  @override
  State<LoyaltySetupScreen> createState() => _LoyaltySetupScreenState();
}

class _LoyaltySetupScreenState extends State<LoyaltySetupScreen> {
  LoyaltyProgram _p = const LoyaltyProgram();
  bool _loading = true;
  bool _busy = false;
  String? _error;
  final _nameCtrl = TextEditingController();
  final _rewardCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _rewardCtrl.dispose();
    _amountCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final p = await context.read<LoyaltyRepository>().getProgram();
      if (!mounted) return;
      setState(() {
        _p = p ?? const LoyaltyProgram();
        _nameCtrl.text = _p.name == 'Kartu Loyalti' ? '' : _p.name;
        _rewardCtrl.text = _p.rewardLabel;
        _amountCtrl.text = _p.minAmount > 0 ? rupiah(_p.minAmount) : '';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e'.replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    if (_p.kind != 'stamp') {
      BkToast.info(context, 'Segera hadir',
          subtitle: 'Tipe ini belum tersedia. Pakai Stempel dulu.');
      return;
    }
    if (_p.active && _rewardCtrl.text.trim().isEmpty) {
      BkToast.info(context, 'Label hadiah wajib',
          subtitle: 'Isi hadiah saat kartu penuh sebelum mengaktifkan.');
      return;
    }
    if (_p.target < 2 || _p.target > 100) {
      BkToast.info(context, 'Target tidak valid',
          subtitle: 'Target stempel harus 2–100.');
      return;
    }
    setState(() => _busy = true);
    try {
      final amount =
          int.tryParse(_amountCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      final next = _p.copyWith(
        name: _nameCtrl.text.trim().isEmpty ? 'Kartu Loyalti' : _nameCtrl.text.trim(),
        rewardLabel: _rewardCtrl.text.trim(),
        minAmount: amount,
      );
      final saved = await context.read<LoyaltyRepository>().updateProgram(next);
      if (!mounted) return;
      setState(() => _p = saved);
      BkToast.success(context, 'Tersimpan');
      Navigator.of(context).pop(true);
      return;
    } catch (e) {
      if (mounted) {
        BkToast.error(context, 'Gagal menyimpan',
            subtitle: '$e'.replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Atur program', style: BKText.title),
        ),
        body: _loading
            ? const Padding(
                padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: BKSettingsSkeleton())
            : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(28),
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        Mascot(pose: MascotPose.error, size: 84, tint: BK.accent),
                        const SizedBox(height: 12),
                        Text(_error!,
                            textAlign: TextAlign.center,
                            style: BKText.bodyN.copyWith(color: BK.ink2)),
                      ]),
                    ),
                  )
                : _form(),
      ),
    );
  }

  Widget _form() {
    return Stack(children: [
      ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
        children: [
          Text('Pilih satu tipe kartu loyalti. Satu tenant = satu tipe.',
              style: BKText.hintN),
          const SizedBox(height: 14),
          _kindPicker(),
          const SizedBox(height: 20),
          if (_p.kind == 'stamp') _stampForm() else _comingSoon(),
        ],
      ),
      Positioned(
        bottom: 0,
        left: 0,
        right: 0,
        child: Container(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                BK.bg.withValues(alpha: 0),
                BK.bg.withValues(alpha: 0.95),
                BK.bg,
              ],
            ),
          ),
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 24),
          child: BKButton.primary(
            _busy ? 'Menyimpan...' : 'Simpan Perubahan',
            expand: true,
            size: BKSize.lg,
            loading: _busy,
            onPressed: _p.kind == 'stamp' ? _save : null,
          ),
        ),
      ),
    ]);
  }

  Widget _kindPicker() {
    return Wrap(
      spacing: 10,
      runSpacing: 10,
      children: [
        for (final k in loyaltyKinds)
          _KindCard(
            info: k,
            selected: _p.kind == k.kind,
            onTap: k.available
                ? () => setState(() => _p = _p.copyWith(kind: k.kind))
                : null,
          ),
      ],
    );
  }

  Widget _comingSoon() {
    return BKCard(
      child: Column(children: [
        Icon(Icons.lock_outline_rounded, size: 34, color: BK.ink3),
        const SizedBox(height: 10),
        Text('Segera hadir', style: BKText.bodyStrong),
        const SizedBox(height: 4),
        Text('Tipe ini sedang disiapkan. Untuk saat ini, pakai tipe Stempel.',
            textAlign: TextAlign.center, style: BKText.hintN),
      ]),
    );
  }

  Widget _stampForm() {
    return BKCard(
      padding: EdgeInsets.zero,
      child: Column(children: [
        // Aktifkan
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Aktifkan Kartu Stempel', style: BKText.bodyStrong),
                  const SizedBox(height: 2),
                  Text('Pelanggan mulai kumpulkan stempel & terima hadiah.',
                      style: BKText.hintN),
                ],
              ),
            ),
            Switch(
              value: _p.active,
              activeThumbColor: BK.accent,
              onChanged:
                  _busy ? null : (v) => setState(() => _p = _p.copyWith(active: v)),
            ),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        _field('Nama kartu', _nameCtrl, 'mis. Kartu Loyalti Kopi Senja'),
        const Divider(height: 1, color: BK.line),
        _triggerRow(),
        if (_p.trigger == 'amount') ...[
          const Divider(height: 1, color: BK.line),
          _amountField(),
        ],
        const Divider(height: 1, color: BK.line),
        _targetRow(),
        const Divider(height: 1, color: BK.line),
        _field('Hadiah saat penuh', _rewardCtrl, 'mis. Gratis 1 jam / Kopi gratis',
            onChanged: (_) => setState(() {})),
      ]),
    );
  }

  Widget _field(String label, TextEditingController ctrl, String hint,
      {ValueChanged<String>? onChanged}) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: BKText.bodyStrong),
          const SizedBox(height: 8),
          TextField(
            controller: ctrl,
            enabled: !_busy,
            onChanged: onChanged,
            decoration: _dec(hint),
          ),
        ],
      ),
    );
  }

  Widget _amountField() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Nominal per stempel (Rp)', style: BKText.bodyStrong),
          const SizedBox(height: 2),
          Text('Tiap kelipatan nominal ini memberi 1 stempel.', style: BKText.hintN),
          const SizedBox(height: 8),
          TextField(
            controller: _amountCtrl,
            keyboardType: TextInputType.number,
            inputFormatters: [ThousandsInputFormatter()],
            enabled: !_busy,
            decoration: _dec('mis. 50000', prefix: 'Rp '),
          ),
        ],
      ),
    );
  }

  Widget _triggerRow() {
    const opts = [
      ['booking', 'Per booking'],
      ['sale', 'Per transaksi'],
      ['amount', 'Per nominal'],
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Cara dapat stempel', style: BKText.bodyStrong),
          const SizedBox(height: 10),
          SegmentedButton<String>(
            style: ButtonStyle(
              visualDensity: VisualDensity.compact,
              minimumSize:
                  WidgetStateProperty.all(const Size(double.infinity, 36)),
            ),
            segments: [
              for (final o in opts)
                ButtonSegment(value: o[0], label: Text(o[1])),
            ],
            selected: {_p.trigger},
            onSelectionChanged: _busy
                ? null
                : (s) => setState(() => _p = _p.copyWith(trigger: s.first)),
          ),
        ],
      ),
    );
  }

  Widget _targetRow() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Stempel untuk 1 hadiah', style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('Jumlah stempel untuk menebus 1 hadiah.', style: BKText.hintN),
            ],
          ),
        ),
        IconButton(
          onPressed: (_busy || _p.target <= 2)
              ? null
              : () => setState(() => _p = _p.copyWith(target: _p.target - 1)),
          icon: const Icon(Icons.remove_circle_outline_rounded),
          color: BK.accent,
        ),
        Text('${_p.target}',
            style: BKText.h2.copyWith(fontWeight: FontWeight.w900, color: BK.accent)),
        IconButton(
          onPressed: (_busy || _p.target >= 100)
              ? null
              : () => setState(() => _p = _p.copyWith(target: _p.target + 1)),
          icon: const Icon(Icons.add_circle_outline_rounded),
          color: BK.accent,
        ),
      ]),
    );
  }

  InputDecoration _dec(String hint, {String? prefix}) => InputDecoration(
        hintText: hint,
        hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
        isDense: true,
        filled: true,
        fillColor: BK.card2,
        prefixText: prefix,
        contentPadding: const EdgeInsets.symmetric(vertical: 13, horizontal: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: const BorderSide(color: BK.accent, width: 1.4),
        ),
      );
}

class _KindCard extends StatelessWidget {
  const _KindCard({required this.info, required this.selected, this.onTap});
  final LoyaltyKindInfo info;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final w = (MediaQuery.of(context).size.width.clamp(0, 560) - 32 - 10) / 2;
    return Opacity(
      opacity: info.available ? 1 : 0.6,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.r16),
        child: Container(
          width: w,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: selected ? BK.accentSoft : BK.card2,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(
                color: selected ? BK.accent : BK.line,
                width: selected ? 1.5 : 1),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                Expanded(
                  child: Text(info.label,
                      style: BKText.bodyStrong,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis),
                ),
                if (selected)
                  const Icon(Icons.check_circle_rounded, size: 18, color: BK.accent)
                else if (!info.available)
                  Icon(Icons.lock_outline_rounded, size: 15, color: BK.ink3),
              ]),
              const SizedBox(height: 4),
              Text(info.blurb, style: BKText.captionN.copyWith(color: BK.ink3)),
              if (!info.available) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: BK.line.withValues(alpha: 0.5),
                    borderRadius: BorderRadius.circular(BK.rPill),
                  ),
                  child: Text('Segera hadir',
                      style: BKText.captionN
                          .copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
