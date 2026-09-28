import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/menu_item.dart';
import '../repositories/membership_repository.dart';
import '../repositories/pos_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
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
  List<MenuItem> _menu = [];
  bool _menuLoaded = false;

  @override
  void initState() {
    super.initState();
    // Preview ikut hidup saat nilai reward diketik.
    _rewardCtrl.addListener(() {
      if (mounted) setState(() {});
    });
    _load();
  }

  Future<void> _ensureMenu() async {
    if (_menuLoaded) return;
    try {
      final items = await context.read<PosRepository>().listMenu();
      if (!mounted) return;
      setState(() {
        _menu = items;
        _menuLoaded = true;
      });
    } catch (_) {
      if (mounted) setState(() => _menuLoaded = true);
    }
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
      if (p.countMode == 'item') _ensureMenu();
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
    if (_p.enabled && _p.countMode == 'item' && _p.itemFnbIds.isEmpty) {
      BkToast.info(context, 'Pilih item dulu',
          subtitle: 'Mode "Item" butuh minimal satu item yang memberi stempel.');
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
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        _previewCard(),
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
              _countModeRow(),
              if (_p.countMode == 'item') ...[
                const Divider(height: 1, color: BK.line),
                _itemScopeRow(),
              ],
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

  /// Preview kartu stempel seperti yang dilihat pelanggan — hidup, ikut berubah
  /// saat threshold/nilai reward diubah.
  Widget _previewCard() {
    final total = _p.threshold.clamp(1, 12);
    final reward = int.tryParse(_rewardCtrl.text.trim()) ?? _p.rewardValue;
    final rewardText = _p.rewardType == 'discount'
        ? 'Diskon Rp$reward'
        : 'Item gratis${reward > 0 ? ' (Rp$reward)' : ''}';
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(BK.rLg),
        gradient: const LinearGradient(
          colors: BK.accentGradient,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        boxShadow: const [
          BoxShadow(color: BK.shadowAccent, blurRadius: 18, offset: Offset(0, 8)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            const Icon(Icons.card_giftcard_rounded, color: Colors.white, size: 18),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                _p.name.isEmpty ? 'Kartu Stempel' : _p.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong.copyWith(
                    color: Colors.white, fontWeight: FontWeight.w800),
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.18),
                borderRadius: BorderRadius.circular(BK.rPill),
              ),
              child: Text('Preview',
                  style: BKText.small.copyWith(
                      color: Colors.white, fontWeight: FontWeight.w800)),
            ),
          ]),
          const SizedBox(height: 14),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (int i = 0; i < total; i++)
                Container(
                  width: 26,
                  height: 26,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: i < 2 ? Colors.white : Colors.white.withValues(alpha: 0.16),
                    border: Border.all(color: Colors.white.withValues(alpha: 0.6)),
                  ),
                  child: i < 2
                      ? const Icon(Icons.check_rounded, size: 15, color: BK.accent)
                      : (i == total - 1
                          ? const Icon(Icons.card_giftcard_rounded,
                              size: 14, color: Colors.white)
                          : null),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text('Kumpulkan $total stempel → $rewardText',
              style: BKText.captionN.copyWith(color: Colors.white)),
        ],
      ),
    );
  }

  Widget _countModeRow() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Cara dapat stempel', style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('Per transaksi, atau hanya bila beli item tertentu.',
                style: BKText.hintN),
          ]),
        ),
        SegmentedButton<String>(
          style: const ButtonStyle(visualDensity: VisualDensity.compact),
          segments: const [
            ButtonSegment(value: 'visit', label: Text('Kunjungan')),
            ButtonSegment(value: 'item', label: Text('Item')),
          ],
          selected: {_p.countMode},
          onSelectionChanged: _busy
              ? null
              : (s) {
                  setState(() => _p = _p.copyWith(countMode: s.first));
                  if (s.first == 'item') _ensureMenu();
                },
        ),
      ]),
    );
  }

  Widget _itemScopeRow() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Item yang memberi stempel', style: BKText.bodyStrong),
          const SizedBox(height: 2),
          Text('Stempel hanya diberi bila transaksi memuat salah satu item ini.',
              style: BKText.hintN),
          const SizedBox(height: 10),
          if (!_menuLoaded)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: SizedBox(
                  width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (_menu.isEmpty)
            Text('Menu belum ada. Tambah item menu dulu.',
                style: BKText.captionN.copyWith(color: BK.ink3))
          else
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final m in _menu)
                  FilterChip(
                    label: Text(m.name),
                    selected: _p.itemFnbIds.contains(m.id),
                    onSelected: _busy
                        ? null
                        : (sel) {
                            final ids = List<String>.from(_p.itemFnbIds);
                            if (sel) {
                              if (!ids.contains(m.id)) ids.add(m.id);
                            } else {
                              ids.remove(m.id);
                            }
                            setState(() => _p = _p.copyWith(itemFnbIds: ids));
                          },
                    labelStyle: BKText.captionN.copyWith(
                      color: _p.itemFnbIds.contains(m.id) ? BK.accent : BK.ink2,
                      fontWeight: FontWeight.w700,
                    ),
                    selectedColor: BK.accentSoft,
                    backgroundColor: BK.card2,
                    showCheckmark: false,
                    side: BorderSide(
                        color: _p.itemFnbIds.contains(m.id) ? BK.accent : BK.line),
                  ),
              ],
            ),
        ],
      ),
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
