import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../models/bogo_promo.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/feature_gate_wall.dart';
import '../ui/time_picker_sheet.dart';

/// Promo BOGO (beli 1 gratis 1 lintas-booking, Pro): 403 → paywall. Paritas
/// dengan web bogo-promos & pricing_rules_screen.
class BogoPromosScreen extends StatefulWidget {
  const BogoPromosScreen({super.key});
  @override
  State<BogoPromosScreen> createState() => _BogoPromosState();
}

class _BogoPromosState extends State<BogoPromosScreen> {
  bool _loading = true;
  bool _paywall = false;
  String? _error;
  List<BogoPromo> _promos = const [];

  SettingsRepository get _repo => context.read<SettingsRepository>();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _paywall = false;
    });
    try {
      final r = await _repo.bogoPromos();
      if (!mounted) return;
      setState(() {
        _promos = r;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (e.statusCode == 403) {
          _paywall = true;
        } else {
          _error = e.message;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _openForm([BogoPromo? existing]) async {
    final saved = await Navigator.of(context).push<bool>(
      adaptiveRoute(_PromoForm(existing: existing)),
    );
    if (saved == true) _load();
  }

  Future<void> _toggleActive(BogoPromo p) async {
    try {
      await _repo.updateBogoPromo(p.id, p.copyWith(active: !p.active));
      _load();
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui');
    }
  }

  Future<void> _deletePromo(BogoPromo p) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hapus promo BOGO?'),
        content: Text('Promo “${p.name}” akan dihapus. Transaksi lama tetap tersimpan.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Batal'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await _repo.deleteBogoPromo(p.id);
      if (mounted) _load();
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, e.message);
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menghapus promo');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        title: const Text('Promo BOGO', style: BKText.title),
      ),
      floatingActionButton: (_loading || _paywall || _error != null)
          ? null
          : FloatingActionButton.extended(
              backgroundColor: BK.accent,
              onPressed: () => _openForm(),
              icon: const Icon(Icons.add, color: Colors.white),
              label: const Text(
                'Tambah promo',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
              ),
            ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: BKInlineListSkeleton(rows: 3),
              )
            : _paywall
                ? const FeatureGateWall(
                    title: 'Promo BOGO',
                    description:
                        'Beli 1 lapangan gratis 1 di jam yang sama. Aktif mulai paket Pro.',
                    planLabel: 'Pro',
                  )
                : _error != null
                    ? _errView()
                    : _promos.isEmpty
                        ? _empty()
                        : RefreshIndicator(
                            color: BK.accent,
                            onRefresh: _load,
                            child: ListView(
                              padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
                              children: [
                                _hint(),
                                const SizedBox(height: 10),
                                for (final p in _promos) ...[
                                  _card(p),
                                  const SizedBox(height: 10),
                                ],
                              ],
                            ),
                          ),
      ),
    );
  }

  Widget _hint() => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: BK.pendSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Text(
          'Gratisnya dihitung antar-booking pelanggan yang sama: lapangan ke-2 di jam & durasi yang sama (pakai nomor HP sama) menjadi gratis.',
          style: BKText.captionN.copyWith(color: BK.pend),
        ),
      );

  Widget _card(BogoPromo p) => InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => _openForm(p),
        child: BKCard(
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            p.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.t145,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: BK.liveSoft,
                            borderRadius: BorderRadius.circular(BK.rPill),
                          ),
                          child: Text(
                            p.bogoLabel,
                            style: BKText.hintN.copyWith(
                              color: BK.live,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(p.scheduleLabel, style: BKText.captionN),
                    Text('Prioritas ${p.priority}', style: BKText.captionN),
                  ],
                ),
              ),
              Switch(
                value: p.active,
                activeThumbColor: BK.accent,
                onChanged: (_) => _toggleActive(p),
              ),
              IconButton(
                tooltip: 'Hapus promo',
                icon: const Icon(Icons.delete_outline_rounded),
                onPressed: () => _deletePromo(p),
              ),
            ],
          ),
        ),
      );

  Widget _empty() => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 60),
          const Icon(Icons.card_giftcard_outlined, size: 40, color: BK.ink3),
          const SizedBox(height: 12),
          Text('Belum ada promo', textAlign: TextAlign.center, style: BKText.title),
          const SizedBox(height: 6),
          Text(
            'Buat promo beli 1 gratis 1 untuk window jam tertentu.',
            textAlign: TextAlign.center,
            style: BKText.hintN,
          ),
        ],
      );

  Widget _errView() => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.cloud_off_rounded, size: 40, color: BK.ink3),
              const SizedBox(height: 12),
              Text('$_error', textAlign: TextAlign.center, style: BKText.hintN),
              const SizedBox(height: 16),
              BKButton('Coba lagi', onPressed: _load),
            ],
          ),
        ),
      );
}

// ── Form tambah/ubah promo ──────────────────────────────────────────────────
class _PromoForm extends StatefulWidget {
  final BogoPromo? existing;
  const _PromoForm({this.existing});
  @override
  State<_PromoForm> createState() => _PromoFormState();
}

class _PromoFormState extends State<_PromoForm> {
  late final TextEditingController _name;
  late final TextEditingController _priority;
  late final TextEditingController _buy;
  late final TextEditingController _get;
  final Set<int> _days = {};
  int _startMinute = 16 * 60;
  int _endMinute = 19 * 60;
  bool _saving = false;

  bool get _isEdit => widget.existing != null;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?.name ?? '');
    _priority = TextEditingController(text: '${e?.priority ?? 0}');
    _buy = TextEditingController(text: '${e?.buyQty ?? 1}');
    _get = TextEditingController(text: '${e?.getQty ?? 1}');
    if (e != null) {
      _days.addAll(e.days);
      _startMinute = e.startMinute;
      _endMinute = e.endMinute;
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _priority.dispose();
    _buy.dispose();
    _get.dispose();
    super.dispose();
  }

  String _hhmm(int m) =>
      '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';

  Future<void> _pickTime(bool start) async {
    final init = start ? _startMinute : _endMinute;
    final res = await showBkTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: (init ~/ 60) % 24, minute: init % 60),
    );
    if (res == null) return;
    setState(() {
      final m = res.hour * 60 + res.minute;
      if (start) {
        _startMinute = m;
      } else {
        _endMinute = m == 0 ? 1440 : m;
      }
    });
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final priority = int.tryParse(_priority.text.trim());
    final buy = int.tryParse(_buy.text.trim()) ?? 0;
    final get = int.tryParse(_get.text.trim()) ?? 0;
    if (name.isEmpty) {
      BkToast.info(context, 'Nama wajib diisi');
      return;
    }
    if (priority == null) {
      BkToast.info(context, 'Prioritas harus berupa angka bulat');
      return;
    }
    if (buy < 1 || get < 1) {
      BkToast.info(context, 'Beli & gratis minimal 1');
      return;
    }
    if (_endMinute == _startMinute) {
      BkToast.info(context, 'Jam mulai dan selesai tidak boleh sama');
      return;
    }
    setState(() => _saving = true);
    final promo = BogoPromo(
      id: widget.existing?.id ?? '',
      name: name,
      active: widget.existing?.active ?? true,
      priority: priority,
      days: _days.toList()..sort(),
      startMinute: _startMinute,
      endMinute: _endMinute,
      buyQty: buy,
      getQty: get,
    );
    try {
      final repo = context.read<SettingsRepository>();
      if (_isEdit) {
        await repo.updateBogoPromo(promo.id, promo);
      } else {
        await repo.createBogoPromo(promo);
      }
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, e.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan');
    }
  }

  @override
  Widget build(BuildContext context) {
    const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const dayIdx = [1, 2, 3, 4, 5, 6, 0];
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        title: Text(_isEdit ? 'Ubah promo' : 'Promo baru', style: BKText.title),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _label('Nama promo'),
            TextField(controller: _name, decoration: _dec('mis. BOGO sore')),
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _label('Beli (lapangan)'),
                      TextField(
                        controller: _buy,
                        keyboardType: TextInputType.number,
                        decoration: _dec('1'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _label('Gratis (lapangan)'),
                      TextField(
                        controller: _get,
                        keyboardType: TextInputType.number,
                        decoration: _dec('1'),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Default beli 1 gratis 1: lapangan ke-2 di jam sama gratis.',
              style: BKText.captionN,
            ),
            const SizedBox(height: 18),
            _label('Prioritas'),
            TextField(
              controller: _priority,
              keyboardType: const TextInputType.numberWithOptions(signed: true),
              decoration: _dec('mis. 0'),
            ),
            const SizedBox(height: 18),
            _label('Hari berlaku'),
            Text('Tak dipilih = setiap hari', style: BKText.captionN),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (var i = 0; i < 7; i++) _dayChip(dayNames[i], dayIdx[i]),
              ],
            ),
            const SizedBox(height: 18),
            _label('Jam berlaku'),
            Row(
              children: [
                Expanded(child: _timeBtn('Mulai', _startMinute, () => _pickTime(true))),
                const SizedBox(width: 10),
                Expanded(child: _timeBtn('Selesai', _endMinute, () => _pickTime(false))),
              ],
            ),
            const SizedBox(height: 28),
            BKButton(
              _isEdit ? 'Simpan perubahan' : 'Buat promo',
              expand: true,
              size: BKSize.lg,
              loading: _saving,
              onPressed: _saving ? null : _save,
            ),
          ],
        ),
      ),
    );
  }

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(t, style: BKText.bodyStrong),
      );

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        filled: true,
        fillColor: BK.card,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: const BorderSide(color: BK.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: const BorderSide(color: BK.line),
        ),
      );

  Widget _dayChip(String label, int idx) {
    final on = _days.contains(idx);
    return GestureDetector(
      onTap: () => setState(() => on ? _days.remove(idx) : _days.add(idx)),
      child: Container(
        width: 44,
        padding: const EdgeInsets.symmetric(vertical: 10),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(
          label,
          style: BKText.bodySm.copyWith(
            color: on ? Colors.white : BK.ink2,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
    );
  }

  Widget _timeBtn(String label, int minute, VoidCallback onTap) => GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: Row(
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: BKText.captionN),
                  Text(_hhmm(minute), style: BKText.t145),
                ],
              ),
              const Spacer(),
              const Icon(Icons.access_time_rounded, color: BK.ink3, size: 18),
            ],
          ),
        ),
      );
}
