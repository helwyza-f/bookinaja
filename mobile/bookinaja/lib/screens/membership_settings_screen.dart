import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/menu_item.dart';
import '../repositories/membership_repository.dart';
import '../repositories/pos_repository.dart';
import '../theme.dart';
import '../utils/money_input.dart';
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

class _MembershipSettingsScreenState extends State<MembershipSettingsScreen>
    with TickerProviderStateMixin {
  MembershipProgram _p = const MembershipProgram();
  bool _loading = true;
  bool _busy = false;
  String? _error;
  final _rewardCtrl = TextEditingController();
  List<MenuItem> _menu = [];
  bool _menuLoaded = false;
  late AnimationController _pulseController;

  @override
  void initState() {
    super.initState();
    _pulseController = AnimationController(
      duration: const Duration(milliseconds: 2000),
      vsync: this,
    )..repeat(reverse: true);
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
    _pulseController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final p = await context.read<MembershipRepository>().getProgram();
      if (!mounted) return;
      setState(() {
        _p = p;
        _rewardCtrl.text = p.rewardValue > 0 ? rupiah(p.rewardValue) : '';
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
    final reward = int.tryParse(_rewardCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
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
    return Stack(
      children: [
        ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
          children: [
            _previewCard(),
            const SizedBox(height: 24),
            _sectionHeader('Pengaturan Program', Icons.settings_rounded, BK.accent),
            const SizedBox(height: 12),
            BKCard(
              padding: EdgeInsets.zero,
              child: Column(children: [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  child: Row(children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(children: [
                            Text('Aktifkan Kartu Stempel', style: BKText.bodyStrong),
                            const SizedBox(width: 6),
                            Tooltip(
                              message: 'Mulai kumpulkan stempel & terbitkan reward.',
                              child: Icon(Icons.info_outline, size: 16, color: BK.ink3),
                            ),
                          ]),
                          const SizedBox(height: 2),
                          Text('Mulai kumpulkan stempel & terbitkan reward.',
                              style: BKText.hintN),
                        ],
                      ),
                    ),
                    Tooltip(
                      message: _p.enabled ? 'Matikan program' : 'Aktifkan program',
                      child: AnimatedScale(
                        scale: _p.enabled ? 1.0 : 0.95,
                        duration: const Duration(milliseconds: 200),
                        child: Switch(
                          value: _p.enabled,
                          activeThumbColor: BK.accent,
                          onChanged: _busy
                              ? null
                              : (v) => setState(() => _p = _p.copyWith(enabled: v)),
                        ),
                      ),
                    ),
                  ]),
                ),
                if (_p.enabled) ...[
                  const Divider(height: 1, color: BK.line),
                  _sectionDividerSmall(),
                  _countModeRow(),
                  if (_p.countMode == 'item') ...[
                    const Divider(height: 1, color: BK.line),
                    _sectionDividerSmall(),
                    _itemScopeRow(),
                  ],
                  const Divider(height: 1, color: BK.line),
                  _sectionDividerSmall(),
                  _stepperRow(
                    'Stempel per reward',
                    'Jumlah transaksi untuk 1 reward.',
                    _p.threshold,
                    (v) => setState(() => _p = _p.copyWith(threshold: v)),
                  ),
                  const Divider(height: 1, color: BK.line),
                  _sectionDividerSmall(),
                  _rewardTypeRow(),
                  const Divider(height: 1, color: BK.line),
                  _sectionDividerSmall(),
                  _rewardValueRow(),
                ],
              ]),
            ),
            const SizedBox(height: 24),
            if (_p.enabled) ...[
              _sectionHeader('Ringkasan', Icons.summarize_rounded, BK.gold),
              const SizedBox(height: 12),
              _summaryCard(),
              const SizedBox(height: 24),
            ],
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text(
                'Fitur membership tersedia pada paket Pro ke atas.',
                style: BKText.captionN.copyWith(color: BK.ink3),
                textAlign: TextAlign.center,
              ),
            ),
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
              onPressed: _save,
            ),
          ),
        ),
      ],
    );
  }

  Widget _sectionHeader(String title, IconData icon, Color color) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Row(
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Icon(icon, size: 18, color: color),
          ),
          const SizedBox(width: 12),
          Text(title, style: BKText.h3.copyWith(color: BK.ink)),
        ],
      ),
    );
  }

  Widget _sectionDividerSmall() {
    return const Padding(
      padding: EdgeInsets.symmetric(vertical: 2),
      child: SizedBox.shrink(),
    );
  }

  Widget _summaryCard() {
    final reward = int.tryParse(_rewardCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? _p.rewardValue;
    final rewardText = _p.rewardType == 'discount'
        ? 'Diskon Rp${rupiah(reward)}'
        : 'Item gratis${reward > 0 ? ' (Rp${rupiah(reward)})' : ''}';
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _summaryRow('Metode Pengumpulan',
            _p.countMode == 'visit' ? 'Per Kunjungan' : 'Per Item Tertentu',
            BK.accent),
          const SizedBox(height: 12),
          _summaryRow('Transaksi per Reward',
            '${_p.threshold} transaksi',
            BK.accent),
          const SizedBox(height: 12),
          _summaryRow('Jenis Reward',
            rewardText,
            BK.gold),
        ],
      ),
    );
  }

  Widget _summaryRow(String label, String value, Color color) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: BKText.captionN.copyWith(color: BK.ink3)),
            const SizedBox(height: 4),
            Text(value,
              style: BKText.bodyStrong.copyWith(color: color),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
        Container(
          width: 3,
          height: 24,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(BK.r8),
          ),
        ),
      ],
    );
  }

  Widget _stepperRow(
      String title, String sub, int value, ValueChanged<int> onChanged) {
    final isMobile = MediaQuery.of(context).size.width < 600;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: isMobile
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              Text(title, style: BKText.bodyStrong),
                              const SizedBox(width: 6),
                              Tooltip(
                                message: sub,
                                child: Icon(Icons.info_outline,
                                    size: 16, color: BK.ink3),
                              ),
                            ]),
                            const SizedBox(height: 2),
                            Text(sub, style: BKText.hintN),
                          ]),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    decoration: BoxDecoration(
                      color: BK.accentSoft,
                      borderRadius: BorderRadius.circular(BK.r16),
                      border: Border.all(color: BK.accent.withValues(alpha: 0.2)),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _stepperButton(
                          Icons.remove_rounded,
                          () => onChanged(value - 1),
                          (_busy || value <= 1),
                          'Kurangi',
                        ),
                        const SizedBox(width: 16),
                        AnimatedSwitcher(
                          duration: const Duration(milliseconds: 200),
                          transitionBuilder: (child, animation) =>
                              ScaleTransition(scale: animation, child: child),
                          child: Text(
                            '$value',
                            key: ValueKey<int>(value),
                            style: BKText.h2.copyWith(
                              fontWeight: FontWeight.w900,
                              fontSize: 28,
                              color: BK.accent,
                            ),
                          ),
                        ),
                        const SizedBox(width: 16),
                        _stepperButton(
                          Icons.add_rounded,
                          () => onChanged(value + 1),
                          (_busy || value >= 50),
                          'Tambah',
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            )
          : Row(children: [
              Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(children: [
                        Text(title, style: BKText.bodyStrong),
                        const SizedBox(width: 6),
                        Tooltip(
                          message: sub,
                          child: Icon(Icons.info_outline,
                              size: 16, color: BK.ink3),
                        ),
                      ]),
                      const SizedBox(height: 2),
                      Text(sub, style: BKText.hintN),
                    ]),
              ),
              _stepperButton(
                Icons.remove_rounded,
                () => onChanged(value - 1),
                (_busy || value <= 1),
                'Kurangi',
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 200),
                  transitionBuilder: (child, animation) =>
                      ScaleTransition(scale: animation, child: child),
                  child: Text(
                    '$value',
                    key: ValueKey<int>(value),
                    style: BKText.h2.copyWith(
                      fontWeight: FontWeight.w900,
                      color: BK.accent,
                    ),
                  ),
                ),
              ),
              _stepperButton(
                Icons.add_rounded,
                () => onChanged(value + 1),
                (_busy || value >= 50),
                'Tambah',
              ),
            ]),
    );
  }

  Widget _stepperButton(
    IconData icon,
    VoidCallback onPressed,
    bool isDisabled,
    String tooltip,
  ) {
    return Tooltip(
      message: tooltip,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        width: 44,
        height: 44,
        decoration: BoxDecoration(
          color: isDisabled ? BK.card2 : Colors.white,
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(
            color: isDisabled ? BK.line : BK.accent.withValues(alpha: 0.3),
            width: 1.5,
          ),
          boxShadow: !isDisabled
              ? [
                  BoxShadow(
                    color: BK.accent.withValues(alpha: 0.1),
                    blurRadius: 6,
                    offset: const Offset(0, 2),
                  )
                ]
              : null,
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: isDisabled ? null : onPressed,
            borderRadius: BorderRadius.circular(BK.r10),
            child: Icon(
              icon,
              color: isDisabled ? BK.ink3 : BK.accent,
              size: 22,
            ),
          ),
        ),
      ),
    );
  }

  /// Preview kartu stempel dengan animasi pulse untuk reward circle.
  Widget _previewCard() {
    final isMobile = MediaQuery.of(context).size.width < 600;
    final total = _p.threshold.clamp(1, 12);
    final reward = int.tryParse(_rewardCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? _p.rewardValue;
    final rewardText = _p.rewardType == 'discount'
        ? 'Diskon Rp${rupiah(reward)}'
        : 'Item gratis${reward > 0 ? ' (Rp${rupiah(reward)})' : ''}';

    final circleSize = isMobile ? 24.0 : 28.0;
    final spacing = isMobile ? 8.0 : 10.0;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(BK.rLg),
        gradient: const LinearGradient(
          colors: BK.accentGradient,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        boxShadow: [
          BoxShadow(
            color: BK.shadowAccent,
            blurRadius: 20,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Container(
              width: 32,
              height: 32,
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.2),
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: const Icon(Icons.card_giftcard_rounded,
                  color: Colors.white, size: 18),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                _p.name.isEmpty ? 'Kartu Stempel' : _p.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong.copyWith(
                    color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15),
              ),
            ),
            AnimatedOpacity(
              opacity: 0.8,
              duration: const Duration(milliseconds: 300),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
                child: Text('Preview',
                    style: BKText.captionN.copyWith(
                        color: Colors.white, fontWeight: FontWeight.w700)),
              ),
            ),
          ]),
          const SizedBox(height: 18),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Wrap(
              spacing: spacing,
              runSpacing: spacing,
              children: [
                for (int i = 0; i < total; i++)
                  AnimatedScale(
                    scale: i == total - 1 ? 1.0 : 0.9,
                    duration: Duration(milliseconds: 300 + (i * 50)),
                    child: _stampCircle(i, total, circleSize, i == total - 1 && _p.enabled),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Text('Kumpulkan $total stempel → $rewardText',
              style: BKText.captionN.copyWith(
                  color: Colors.white, fontSize: isMobile ? 12 : 13, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }

  Widget _stampCircle(int index, int total, double size, bool isReward) {
    final isStamped = index < 2;
    return ScaleTransition(
      scale: isReward
          ? Tween<double>(begin: 1.0, end: 1.08).animate(_pulseController)
          : AlwaysStoppedAnimation(1.0),
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: isStamped ? Colors.white : Colors.white.withValues(alpha: 0.12),
          border: Border.all(
            color: Colors.white.withValues(alpha: isStamped ? 0.8 : 0.4),
            width: 2,
          ),
          boxShadow: isStamped
              ? [
                  BoxShadow(
                    color: Colors.white.withValues(alpha: 0.3),
                    blurRadius: 8,
                    spreadRadius: 1,
                  )
                ]
              : null,
        ),
        child: isStamped
            ? const Icon(Icons.check_rounded, size: 14, color: BK.accent)
            : (index == total - 1
                ? const Icon(Icons.card_giftcard_rounded, size: 14, color: Colors.white)
                : null),
      ),
    );
  }

  Widget _countModeRow() {
    final isMobile = MediaQuery.of(context).size.width < 600;
    final description =
        'Per transaksi, atau hanya bila beli item tertentu.';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: isMobile
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  Text('Cara dapat stempel', style: BKText.bodyStrong),
                  const SizedBox(width: 6),
                  Tooltip(
                    message: description,
                    child: Icon(Icons.info_outline, size: 16, color: BK.ink3),
                  ),
                ]),
                const SizedBox(height: 2),
                Text(description, style: BKText.hintN),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  style: ButtonStyle(
                    visualDensity: VisualDensity.compact,
                    minimumSize: MaterialStateProperty.all(
                        Size(double.infinity, 36)),
                  ),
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
              ],
            )
          : Row(children: [
              Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(children: [
                        Text('Cara dapat stempel', style: BKText.bodyStrong),
                        const SizedBox(width: 6),
                        Tooltip(
                          message: description,
                          child:
                              Icon(Icons.info_outline, size: 16, color: BK.ink3),
                        ),
                      ]),
                      const SizedBox(height: 2),
                      Text(description, style: BKText.hintN),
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
    final description = 'Stempel hanya diberi bila transaksi memuat salah satu item ini.';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Text('Item yang memberi stempel', style: BKText.bodyStrong),
            const SizedBox(width: 6),
            Tooltip(
              message: description,
              child: Icon(Icons.info_outline, size: 16, color: BK.ink3),
            ),
          ]),
          const SizedBox(height: 2),
          Text(description, style: BKText.hintN),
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
                    label: Text(m.name, maxLines: 1, overflow: TextOverflow.ellipsis),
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
    final isMobile = MediaQuery.of(context).size.width < 600;
    final description = 'Item gratis atau potongan nominal.';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: isMobile
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  Text('Jenis reward', style: BKText.bodyStrong),
                  const SizedBox(width: 6),
                  Tooltip(
                    message: description,
                    child: Icon(Icons.info_outline, size: 16, color: BK.ink3),
                  ),
                ]),
                const SizedBox(height: 2),
                Text(description, style: BKText.hintN),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  style: ButtonStyle(
                    visualDensity: VisualDensity.compact,
                    minimumSize: MaterialStateProperty.all(
                        Size(double.infinity, 36)),
                  ),
                  segments: const [
                    ButtonSegment(value: 'free_item', label: Text('Item gratis')),
                    ButtonSegment(value: 'discount', label: Text('Diskon')),
                  ],
                  selected: {_p.rewardType},
                  onSelectionChanged: _busy
                      ? null
                      : (s) =>
                          setState(() => _p = _p.copyWith(rewardType: s.first)),
                ),
              ],
            )
          : Row(children: [
              Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(children: [
                        Text('Jenis reward', style: BKText.bodyStrong),
                        const SizedBox(width: 6),
                        Tooltip(
                          message: description,
                          child:
                              Icon(Icons.info_outline, size: 16, color: BK.ink3),
                        ),
                      ]),
                      const SizedBox(height: 2),
                      Text(description, style: BKText.hintN),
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
                    : (s) =>
                        setState(() => _p = _p.copyWith(rewardType: s.first)),
              ),
            ]),
    );
  }

  Widget _rewardValueRow() {
    final description = 'Potongan yang diberikan saat reward ditebus.';
    final labelText = _p.rewardType == 'free_item'
        ? 'Nilai item gratis (Rp)'
        : 'Nilai diskon reward (Rp)';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Text(labelText, style: BKText.bodyStrong),
            const SizedBox(width: 6),
            Tooltip(
              message: description,
              child: Icon(Icons.info_outline, size: 16, color: BK.ink3),
            ),
          ]),
          const SizedBox(height: 2),
          Text(description, style: BKText.hintN),
          const SizedBox(height: 8),
          TextField(
            controller: _rewardCtrl,
            keyboardType: TextInputType.number,
            inputFormatters: [ThousandsInputFormatter()],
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
