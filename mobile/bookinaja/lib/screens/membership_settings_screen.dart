import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../repositories/membership_repository.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';

/// Setelan program Kartu Stempel / Membership (Loyalty Fase 2, Pro+). Aktifkan
/// program, atur berapa transaksi per reward, dan nilai reward. Pelanggan yang
/// tercatat di transaksi otomatis jadi member & mengumpulkan stempel.
class MembershipSettingsScreen extends StatefulWidget {
  const MembershipSettingsScreen({super.key});

  @override
  State<MembershipSettingsScreen> createState() =>
      _MembershipSettingsScreenState();
}

class _MembershipSettingsScreenState extends State<MembershipSettingsScreen> {
  MembershipProgram _p = const MembershipProgram();
  bool _loading = true;
  bool _busy = false;
  String? _error;
  final _rewardCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _rewardCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final p = await context.read<MembershipRepository>().getProgram();
      if (!mounted) return;
      setState(() {
        _p = p;
        _rewardCtrl.text = p.rewardValue > 0 ? '${p.rewardValue}' : '';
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
    final reward = int.tryParse(_rewardCtrl.text.trim()) ?? 0;
    if (_p.enabled && reward <= 0) {
      BkToast.info(context, 'Nilai reward wajib',
          subtitle: 'Isi nilai reward (Rp) sebelum mengaktifkan.');
      return;
    }
    setState(() => _busy = true);
    try {
      final next = _p.copyWith(rewardValue: reward);
      final saved =
          await context.read<MembershipRepository>().updateProgram(next);
      if (!mounted) return;
      setState(() => _p = saved);
      BkToast.success(context, 'Tersimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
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
          title: Text('Kartu Stempel', style: BKText.title),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(_error!,
                          textAlign: TextAlign.center,
                          style: BKText.bodyN.copyWith(color: BK.ink2)),
                    ),
                  )
                : _form(),
      ),
    );
  }

  Widget _form() {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        Text(
          'Kartu stempel "beli sekian, gratis satu". Pelanggan yang tercatat di '
          'transaksi otomatis mengumpulkan stempel; saat penuh, reward bisa '
          'dipakai sebagai potongan di transaksi berikutnya.',
          style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
        ),
        const SizedBox(height: 14),
        BKCard(
          padding: EdgeInsets.zero,
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              child: Row(children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Aktifkan Kartu Stempel', style: BKText.bodyStrong),
                      const SizedBox(height: 2),
                      Text('Mulai kumpulkan stempel & terbitkan reward.',
                          style: BKText.hintN),
                    ],
                  ),
                ),
                Switch(
                  value: _p.enabled,
                  activeThumbColor: BK.accent,
                  onChanged: _busy
                      ? null
                      : (v) => setState(() => _p = _p.copyWith(enabled: v)),
                ),
              ]),
            ),
            if (_p.enabled) ...[
              const Divider(height: 1, color: BK.line),
              _stepperRow(
                'Stempel per reward',
                'Jumlah transaksi untuk 1 reward.',
                _p.threshold,
                (v) => setState(() => _p = _p.copyWith(threshold: v)),
              ),
              const Divider(height: 1, color: BK.line),
              _rewardTypeRow(),
              const Divider(height: 1, color: BK.line),
              _rewardValueRow(),
            ],
          ]),
        ),
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          height: 50,
          child: ElevatedButton(
            onPressed: _busy ? null : _save,
            child: _busy
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                        strokeWidth: 2, color: Colors.white),
                  )
                : const Text('Simpan',
                    style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          'Fitur membership tersedia pada paket Pro ke atas.',
          style: BKText.hintN,
        ),
      ],
    );
  }

  Widget _stepperRow(
      String title, String sub, int value, ValueChanged<int> onChanged) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text(sub, style: BKText.hintN),
          ]),
        ),
        IconButton(
          icon: const Icon(Icons.remove_circle_outline, color: BK.ink3),
          onPressed:
              (_busy || value <= 1) ? null : () => onChanged(value - 1),
        ),
        Text('$value',
            style: BKText.title.copyWith(fontWeight: FontWeight.w800)),
        IconButton(
          icon: const Icon(Icons.add_circle_outline, color: BK.accent),
          onPressed:
              (_busy || value >= 50) ? null : () => onChanged(value + 1),
        ),
      ]),
    );
  }

  Widget _rewardTypeRow() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Jenis reward', style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('Item gratis atau potongan nominal.', style: BKText.hintN),
          ]),
        ),
        SegmentedButton<String>(
          style: const ButtonStyle(visualDensity: VisualDensity.compact),
          segments: const [
            ButtonSegment(value: 'free_item', label: Text('Item gratis')),
            ButtonSegment(value: 'discount', label: Text('Diskon')),
          ],
          selected: {_p.rewardType},
          onSelectionChanged: _busy
              ? null
              : (s) => setState(() => _p = _p.copyWith(rewardType: s.first)),
        ),
      ]),
    );
  }

  Widget _rewardValueRow() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
              _p.rewardType == 'free_item'
                  ? 'Nilai item gratis (Rp)'
                  : 'Nilai diskon reward (Rp)',
              style: BKText.bodyStrong),
          const SizedBox(height: 2),
          Text('Potongan yang diberikan saat reward ditebus.',
              style: BKText.hintN),
          const SizedBox(height: 8),
          TextField(
            controller: _rewardCtrl,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            enabled: !_busy,
            decoration: InputDecoration(
              hintText: 'mis. 25000',
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              isDense: true,
              filled: true,
              fillColor: BK.card2,
              prefixText: 'Rp ',
              contentPadding:
                  const EdgeInsets.symmetric(vertical: 13, horizontal: 12),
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
            ),
          ),
        ],
      ),
    );
  }
}
