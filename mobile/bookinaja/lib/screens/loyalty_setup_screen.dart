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
  // Tipe program tersimpan saat halaman dimuat (null = belum ada program).
  // Dipakai utk peringatan ganti tipe (reset semua progres kartu pelanggan).
  String? _initialKind;
  bool _loading = true;
  bool _busy = false;
  String? _error;
  final _nameCtrl = TextEditingController();
  final _rewardCtrl = TextEditingController();
  final _rewardValueCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _bookingMinCtrl = TextEditingController();
  final _perAmountCtrl = TextEditingController();
  final _pointsCtrl = TextEditingController();
  final _rpPerPointCtrl = TextEditingController();
  final _minRedeemCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _rewardCtrl.dispose();
    _rewardValueCtrl.dispose();
    _amountCtrl.dispose();
    _bookingMinCtrl.dispose();
    _perAmountCtrl.dispose();
    _pointsCtrl.dispose();
    _rpPerPointCtrl.dispose();
    _minRedeemCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final p = await context.read<LoyaltyRepository>().getProgram();
      if (!mounted) return;
      setState(() {
        _p = p ?? const LoyaltyProgram();
        _initialKind = p?.kind; // null bila belum ada program tersimpan
        _nameCtrl.text = _p.name == 'Kartu Loyalti' ? '' : _p.name;
        _rewardCtrl.text = _p.rewardLabel;
        _rewardValueCtrl.text = _p.rewardValue > 0 ? rupiah(_p.rewardValue) : '';
        _amountCtrl.text = _p.minAmount > 0 ? rupiah(_p.minAmount) : '';
        _bookingMinCtrl.text = _p.bookingMinAmount > 0 ? rupiah(_p.bookingMinAmount) : '';
        _perAmountCtrl.text = _p.earnPerAmount > 0 ? rupiah(_p.earnPerAmount) : '';
        _pointsCtrl.text = '${_p.earnPoints}';
        _rpPerPointCtrl.text = _p.rpPerPoint > 0 ? rupiah(_p.rpPerPoint) : '';
        _minRedeemCtrl.text = _p.minRedeemPoints > 0 ? '${_p.minRedeemPoints}' : '';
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
    if (_p.kind != 'stamp' && _p.kind != 'points') {
      BkToast.info(context, 'Segera hadir',
          subtitle: 'Tipe ini belum tersedia. Pakai Stempel/Poin dulu.');
      return;
    }
    LoyaltyProgram next;
    final name = _nameCtrl.text.trim().isEmpty ? 'Kartu Loyalti' : _nameCtrl.text.trim();
    if (_p.kind == 'points') {
      final per = int.tryParse(_perAmountCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      final pts = int.tryParse(_pointsCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      if (per < 1000) {
        BkToast.info(context, 'Nilai belanja tidak valid',
            subtitle: 'Nilai belanja per poin minimal Rp1.000.');
        return;
      }
      if (pts < 1) {
        BkToast.info(context, 'Poin tidak valid', subtitle: 'Poin per kelipatan minimal 1.');
        return;
      }
      final rpp = int.tryParse(_rpPerPointCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      if (rpp < 1) {
        BkToast.info(context, 'Nilai tukar tidak valid',
            subtitle: 'Nilai tukar minimal Rp1 per poin.');
        return;
      }
      final minR = int.tryParse(_minRedeemCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      next = _p.copyWith(
          name: name, earnPerAmount: per, earnPoints: pts, rpPerPoint: rpp, minRedeemPoints: minR);
    } else {
      if (_p.active && _rewardCtrl.text.trim().isEmpty) {
        BkToast.info(context, 'Label hadiah wajib',
            subtitle: 'Isi hadiah saat kartu penuh sebelum mengaktifkan.');
        return;
      }
      if (_p.target < 2 || _p.target > 100) {
        BkToast.info(context, 'Target tidak valid', subtitle: 'Target stempel harus 2–100.');
        return;
      }
      final amount = int.tryParse(_amountCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      final rewardVal = int.tryParse(_rewardValueCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      final bookingMin = int.tryParse(_bookingMinCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      next = _p.copyWith(
          name: name,
          rewardLabel: _rewardCtrl.text.trim(),
          minAmount: amount,
          bookingMinAmount: bookingMin,
          rewardValue: rewardVal);
    }
    // Ganti tipe dari program yang sudah ada → reset SEMUA progres kartu
    // pelanggan. Konfirmasi dulu.
    if (_initialKind != null && _initialKind != _p.kind) {
      final ok = await _confirmSwitch();
      if (ok != true || !mounted) return;
    }
    setState(() => _busy = true);
    try {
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

  String _kindLabel(String? kind) {
    switch (kind) {
      case 'stamp':
        return 'Stempel';
      case 'points':
        return 'Poin';
      default:
        return kind ?? '-';
    }
  }

  /// Dialog konfirmasi ganti tipe - reset semua progres kartu pelanggan.
  Future<bool?> _confirmSwitch() {
    return showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
        title: Row(children: [
          const Icon(Icons.warning_amber_rounded, color: BK.gold, size: 22),
          const SizedBox(width: 8),
          Expanded(child: Text('Ganti tipe program?', style: BKText.h3)),
        ]),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Kamu mengubah tipe dari ${_kindLabel(_initialKind)} ke ${_kindLabel(_p.kind)}.',
              style: BKText.bodyN.copyWith(color: BK.ink2)),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: BK.gold.withValues(alpha: 0.10),
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: BK.gold.withValues(alpha: 0.4)),
            ),
            child: Text(
              'Semua stempel/poin pelanggan yang sedang berjalan akan hangus '
              '(riwayat tetap tersimpan). Tindakan ini tidak bisa dibatalkan.',
              style: BKText.captionN.copyWith(color: BK.ink, height: 1.4),
            ),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.gold),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Ya, ganti & reset'),
          ),
        ],
      ),
    );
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
          _sectionHeader('Tipe program'),
          const SizedBox(height: 4),
          Text('Satu tenant = satu tipe kartu loyalti.', style: BKText.hintN),
          const SizedBox(height: 12),
          _kindPicker(),
          const SizedBox(height: 22),
          if (_p.kind == 'stamp') ...[
            _previewCard(),
            const SizedBox(height: 16),
            _sectionHeader('Pengaturan'),
            const SizedBox(height: 12),
            _stampForm(),
          ] else if (_p.kind == 'points') ...[
            _sectionHeader('Pengaturan'),
            const SizedBox(height: 12),
            _pointsForm(),
          ] else
            _comingSoon(),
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
            onPressed: (_p.kind == 'stamp' || _p.kind == 'points') ? _save : null,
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

  Widget _sectionHeader(String title) {
    return Text(title,
        style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800));
  }

  /// Pratinjau kartu stempel ter-brand yang hidup mengikuti input.
  Widget _previewCard() {
    final total = _p.target.clamp(1, 12);
    final reward = _rewardCtrl.text.trim();
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(BK.rLg),
        gradient: const LinearGradient(
          colors: BK.accentGradient,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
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
                _nameCtrl.text.trim().isEmpty
                    ? 'Kartu Loyalti'
                    : _nameCtrl.text.trim(),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong.copyWith(
                    color: Colors.white, fontWeight: FontWeight.w800),
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.2),
                borderRadius: BorderRadius.circular(BK.rPill),
              ),
              child: Text('Pratinjau',
                  style: BKText.captionN.copyWith(
                      color: Colors.white, fontWeight: FontWeight.w700)),
            ),
          ]),
          const SizedBox(height: 16),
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
                    color: i < 2
                        ? Colors.white
                        : Colors.white.withValues(alpha: 0.14),
                    border: Border.all(
                        color: Colors.white
                            .withValues(alpha: i < 2 ? 0.9 : 0.4),
                        width: 1.6),
                  ),
                  child: i < 2
                      ? const Icon(Icons.check_rounded, size: 14, color: BK.accent)
                      : (i == total - 1
                          ? const Icon(Icons.card_giftcard_rounded,
                              size: 13, color: Colors.white)
                          : null),
                ),
            ],
          ),
          const SizedBox(height: 14),
          Text(
              'Kumpulkan ${_p.target} stempel → ${reward.isEmpty ? 'hadiah' : reward}',
              style: BKText.captionN.copyWith(
                  color: Colors.white, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }

  Widget _pointsForm() {
    return BKCard(
      padding: EdgeInsets.zero,
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Aktifkan Kartu Poin', style: BKText.bodyStrong),
                  const SizedBox(height: 2),
                  Text('Pelanggan kumpulkan poin dari nilai belanja.', style: BKText.hintN),
                ],
              ),
            ),
            Switch(
              value: _p.active,
              activeThumbColor: BK.accent,
              onChanged: _busy ? null : (v) => setState(() => _p = _p.copyWith(active: v)),
            ),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        _field('Nama kartu', _nameCtrl, 'mis. Poin Kopi Senja'),
        const Divider(height: 1, color: BK.line),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Tiap belanja (Rp)', style: BKText.bodyStrong),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _perAmountCtrl,
                    keyboardType: TextInputType.number,
                    inputFormatters: [ThousandsInputFormatter()],
                    enabled: !_busy,
                    onChanged: (_) => setState(() {}),
                    decoration: _dec('mis. 10000', prefix: 'Rp '),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            SizedBox(
              width: 96,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Dapat poin', style: BKText.bodyStrong),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _pointsCtrl,
                    keyboardType: TextInputType.number,
                    enabled: !_busy,
                    onChanged: (_) => setState(() {}),
                    decoration: _dec('mis. 1'),
                  ),
                ],
              ),
            ),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Nilai tukar 1 poin (Rp)', style: BKText.bodyStrong),
              const SizedBox(height: 8),
              TextField(
                controller: _rpPerPointCtrl,
                keyboardType: TextInputType.number,
                inputFormatters: [ThousandsInputFormatter()],
                enabled: !_busy,
                onChanged: (_) => setState(() {}),
                decoration: _dec('mis. 100', prefix: 'Rp '),
              ),
              const SizedBox(height: 16),
              Text('Minimal poin per penukaran', style: BKText.bodyStrong),
              const SizedBox(height: 8),
              TextField(
                controller: _minRedeemCtrl,
                keyboardType: TextInputType.number,
                inputFormatters: [ThousandsInputFormatter()],
                enabled: !_busy,
                onChanged: (_) => setState(() {}),
                decoration: _dec('0 = bebas'),
              ),
              const SizedBox(height: 6),
              Text(
                'Pelanggan baru bisa tukar kalau poinnya sudah cukup. Kosongkan / isi 0 untuk bebas.',
                style: BKText.captionN.copyWith(color: BK.ink3),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Text(
              'Di kasir, poin pelanggan bisa ditukar jadi diskon sesuai nilai tukar ini.',
              style: BKText.captionN.copyWith(color: BK.ink3),
            ),
          ),
        ),
      ]),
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
        _field('Nama kartu', _nameCtrl, 'mis. Kartu Loyalti Kopi Senja',
            onChanged: (_) => setState(() {})),
        const Divider(height: 1, color: BK.line),
        _triggerRow(),
        if (_p.trigger == 'amount') ...[
          const Divider(height: 1, color: BK.line),
          _amountField(),
        ],
        if (_p.trigger == 'booking') ...[
          const Divider(height: 1, color: BK.line),
          _field('Minimal total booking (opsional)', _bookingMinCtrl, 'mis. 500.000',
              money: true,
              helper: '1 booking = 1 stempel, berapa pun totalnya. Booking di bawah nominal ini tidak dapat stempel. Kosongkan = semua booking dapat.'),
        ],
        const Divider(height: 1, color: BK.line),
        const Divider(height: 1, color: BK.line),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Hanya member terdaftar', style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text('Stempel hanya untuk pelanggan yang ditandai member di detail pelanggan.',
                    style: BKText.hintN),
              ]),
            ),
            Switch(
              value: _p.membersOnly,
              activeThumbColor: BK.accent,
              onChanged: _busy ? null : (v) => setState(() => _p = _p.copyWith(membersOnly: v)),
            ),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        _targetRow(),
        const Divider(height: 1, color: BK.line),
        _field('Hadiah saat penuh', _rewardCtrl, 'mis. Gratis 1 jam / Kopi gratis',
            onChanged: (_) => setState(() {})),
        const Divider(height: 1, color: BK.line),
        _field('Nilai hadiah (maks potongan)', _rewardValueCtrl, 'mis. 50.000',
            money: true,
            helper: _p.trigger == 'booking'
                ? 'Potongan maksimal saat tebus hadiah - otomatis muncul saat pelanggan booking lagi & kartu penuh. Booking lebih besar bayar sisanya. 💡 Isi = harga 1 sesi/jam normal (mis. Rp50.000) supaya sesi itu gratis.'
                : 'Potongan maksimal saat pelanggan tebus hadiah (di kasir atau booking). Tagihan lebih besar bayar sisanya. 💡 Isi = harga item normal. Isi 0 kalau ditangani manual.'),
      ]),
    );
  }

  Widget _field(String label, TextEditingController ctrl, String hint,
      {ValueChanged<String>? onChanged, bool money = false, String? helper}) {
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
            keyboardType: money ? TextInputType.number : null,
            inputFormatters: money ? [ThousandsInputFormatter()] : null,
            decoration: money ? _dec(hint, prefix: 'Rp ') : _dec(hint),
          ),
          if (helper != null) ...[
            const SizedBox(height: 6),
            Text(helper, style: BKText.captionN.copyWith(color: BK.ink3)),
          ],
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
          Text('Tiap kelipatan nominal ini memberi 1 stempel (mis. Rp1jt = 2 stempel bila nominal Rp500rb).', style: BKText.hintN),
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
          Container(
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Row(
              children: [
                for (final o in opts)
                  Expanded(
                    child: GestureDetector(
                      onTap: _busy
                          ? null
                          : () => setState(() => _p = _p.copyWith(trigger: o[0])),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 160),
                        height: 36,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: _p.trigger == o[0] ? BK.accent : Colors.transparent,
                          borderRadius: BorderRadius.circular(BK.rSm),
                        ),
                        child: Text(
                          o[1],
                          style: BKText.captionN.copyWith(
                            fontWeight: FontWeight.w700,
                            color: _p.trigger == o[0] ? Colors.white : BK.ink2,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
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
