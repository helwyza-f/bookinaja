import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../models/pricing_rule.dart';
import '../models/admin_resource.dart';
import '../repositories/resource_admin_repository.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/feature_gate_wall.dart';
import '../ui/time_picker_sheet.dart';

/// Aturan harga fleksibel (Pro): happy hour / peak berbasis waktu. 403 → wall.
class PricingRulesScreen extends StatefulWidget {
  const PricingRulesScreen({super.key});
  @override
  State<PricingRulesScreen> createState() => _PricingRulesState();
}

class _PricingRulesState extends State<PricingRulesScreen> {
  bool _loading = true;
  bool _paywall = false;
  String? _error;
  List<PricingRule> _rules = const [];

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
      final r = await _repo.pricingRules();
      if (!mounted) return;
      setState(() {
        _rules = r;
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

  Future<void> _openForm([PricingRule? existing]) async {
    final saved = await Navigator.of(context).push<bool>(
      adaptiveRoute(_RuleForm(existing: existing)),
    );
    if (saved == true) _load();
  }

  Future<void> _toggleActive(PricingRule r) async {
    try {
      await _repo.updatePricingRule(r.id, r.copyWith(active: !r.active));
      _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui');
    }
  }

  Future<void> _deleteRule(PricingRule r) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hapus aturan harga?'),
        content: Text(
          'Aturan “${r.name}” akan dihapus. Transaksi lama tetap menyimpan harga saat dibuat.',
        ),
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
      await _repo.deletePricingRule(r.id);
      if (mounted) _load();
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, e.message);
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menghapus aturan');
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
        title: const Text('Aturan harga', style: BKText.title),
      ),
      floatingActionButton: (_loading || _paywall || _error != null)
          ? null
          : FloatingActionButton.extended(
              backgroundColor: BK.accent,
              onPressed: () => _openForm(),
              icon: const Icon(Icons.add, color: Colors.white),
              label: const Text(
                'Tambah aturan',
                style: TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: BKInlineListSkeleton(rows: 4),
              )
            : _paywall
            ? const FeatureGateWall(
                title: 'Aturan harga fleksibel',
                description:
                    'Atur harga happy hour / peak otomatis berdasarkan hari & jam. Aktif mulai paket Pro.',
                planLabel: 'Pro',
              )
            : _error != null
            ? _errView()
            : _rules.isEmpty
            ? _empty()
            : RefreshIndicator(
                color: BK.accent,
                onRefresh: _load,
                child: ListView.separated(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
                  itemCount: _rules.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (_, i) => _card(_rules[i]),
                ),
              ),
      ),
    );
  }

  Widget _card(PricingRule r) {
    final discount = r.effectValue < 0;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => _openForm(r),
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
                          r.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t145,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: discount ? BK.liveSoft : BK.pendSoft,
                          borderRadius: BorderRadius.circular(BK.rPill),
                        ),
                        child: Text(
                          r.effectLabel,
                          style: BKText.hintN.copyWith(
                            color: discount ? BK.live : BK.pend,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(r.scheduleLabel, style: BKText.captionN),
                  Text(
                    '${r.scope == 'resource' ? 'Unit tertentu' : 'Semua unit'}${r.audience == 'member' ? ' · Khusus member' : ''} · Prioritas ${r.priority}',
                    style: BKText.captionN,
                  ),
                ],
              ),
            ),
            Switch(
              value: r.active,
              activeThumbColor: BK.accent,
              onChanged: (_) => _toggleActive(r),
            ),
            IconButton(
              tooltip: 'Hapus aturan',
              icon: const Icon(Icons.delete_outline_rounded),
              onPressed: () => _deleteRule(r),
            ),
          ],
        ),
      ),
    );
  }

  Widget _empty() => ListView(
    padding: const EdgeInsets.all(24),
    children: [
      const SizedBox(height: 60),
      const Icon(Icons.schedule_outlined, size: 40, color: BK.ink3),
      const SizedBox(height: 12),
      Text(
        'Belum ada aturan',
        textAlign: TextAlign.center,
        style: BKText.title,
      ),
      const SizedBox(height: 6),
      Text(
        'Buat aturan happy hour / peak berdasarkan hari & jam.',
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

// ── Form tambah/ubah aturan ─────────────────────────────────────────────────
class _RuleForm extends StatefulWidget {
  final PricingRule? existing;
  const _RuleForm({this.existing});
  @override
  State<_RuleForm> createState() => _RuleFormState();
}

class _RuleFormState extends State<_RuleForm> {
  late final TextEditingController _name;
  late final TextEditingController _value;
  late final TextEditingController _priority;
  bool _discount = true; // turunkan / naikkan
  String _type = 'percent'; // percent | amount
  final Set<int> _days = {}; // kosong = setiap hari
  int _startMinute = 14 * 60;
  int _endMinute = 17 * 60;
  bool _saving = false;
  bool _resourcesLoading = true;
  String? _resourcesError;
  List<ResourceListItem> _resources = const [];
  late String _scope;
  String? _resourceId;
  String _audience = 'all'; // all | member

  bool get _isEdit => widget.existing != null;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?.name ?? '');
    _priority = TextEditingController(text: '${e?.priority ?? 0}');
    _value = TextEditingController(
      text: e == null
          ? ''
          : e.effectValue.abs().toStringAsFixed(
              e.effectValue == e.effectValue.roundToDouble() ? 0 : 2,
            ),
    );
    if (e != null) {
      _discount = e.effectValue < 0;
      _type = e.effectType;
      _days.addAll(e.days);
      _startMinute = e.startMinute;
      _endMinute = e.endMinute;
    }
    _scope = e?.scope ?? 'all';
    _resourceId = e?.resourceId;
    _audience = e?.audience ?? 'all';
    _loadResources();
  }

  Future<void> _loadResources() async {
    try {
      final items = await context.read<ResourceAdminRepository>().list();
      if (!mounted) return;
      setState(() {
        _resources = items.where((r) => r.status != 'deleted').toList();
        _resourcesError = null;
        _resourcesLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _resourcesError = 'Daftar unit gagal dimuat';
        _resourcesLoading = false;
      });
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _value.dispose();
    _priority.dispose();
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
    final v = double.tryParse(_value.text.trim().replaceAll(',', '.')) ?? 0;
    final priority = int.tryParse(_priority.text.trim());
    if (name.isEmpty) {
      BkToast.info(context, 'Nama wajib diisi');
      return;
    }
    if (v <= 0) {
      BkToast.info(context, 'Nilai efek harus lebih dari 0');
      return;
    }
    if (priority == null) {
      BkToast.info(context, 'Prioritas harus berupa angka bulat');
      return;
    }
    if (_endMinute == _startMinute) {
      BkToast.info(context, 'Jam mulai dan selesai tidak boleh sama');
      return;
    }
    if (_scope == 'resource' &&
        (_resourceId == null || !_resources.any((r) => r.id == _resourceId))) {
      BkToast.info(context, 'Pilih unit yang berlaku');
      return;
    }
    setState(() => _saving = true);
    final rule = PricingRule(
      id: widget.existing?.id ?? '',
      name: name,
      active: widget.existing?.active ?? true,
      priority: priority,
      scope: _scope,
      resourceId: _scope == 'resource' ? _resourceId : null,
      days: _days.toList()..sort(),
      startMinute: _startMinute,
      endMinute: _endMinute,
      effectType: _type,
      effectValue: _discount ? -v : v,
      audience: _audience,
    );
    try {
      final repo = context.read<SettingsRepository>();
      if (_isEdit) {
        await repo.updatePricingRule(rule.id, rule);
      } else {
        await repo.createPricingRule(rule);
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
        title: Text(
          _isEdit ? 'Ubah aturan' : 'Aturan baru',
          style: BKText.title,
        ),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _label('Nama aturan'),
            TextField(
              controller: _name,
              decoration: _dec('mis. Happy hour siang'),
            ),
            const SizedBox(height: 18),
            _label('Berlaku untuk'),
            Row(
              children: [
                _seg(
                  'Semua unit',
                  _scope == 'all',
                  () => setState(() => _scope = 'all'),
                ),
                const SizedBox(width: 8),
                _seg(
                  'Unit tertentu',
                  _scope == 'resource',
                  () => setState(() => _scope = 'resource'),
                ),
              ],
            ),
            if (_scope == 'resource') ...[
              const SizedBox(height: 10),
              if (_resourcesLoading)
                const LinearProgressIndicator()
              else if (_resourcesError != null)
                TextButton(
                  onPressed: () {
                    setState(() {
                      _resourcesLoading = true;
                      _resourcesError = null;
                    });
                    _loadResources();
                  },
                  child: Text('$_resourcesError · Coba lagi'),
                )
              else
                DropdownButtonFormField<String>(
                  initialValue: _resources.any((r) => r.id == _resourceId)
                      ? _resourceId
                      : null,
                  decoration: _dec('Pilih unit'),
                  items: _resources
                      .map(
                        (r) =>
                            DropdownMenuItem(value: r.id, child: Text(r.name)),
                      )
                      .toList(),
                  onChanged: (id) => setState(() => _resourceId = id),
                ),
            ],
            const SizedBox(height: 18),
            _label('Berlaku untuk siapa'),
            Text(
              '"Khusus member" hanya berlaku untuk pelanggan yang ditandai sebagai member tenant.',
              style: BKText.captionN,
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                _seg(
                  'Semua pelanggan',
                  _audience == 'all',
                  () => setState(() => _audience = 'all'),
                ),
                const SizedBox(width: 8),
                _seg(
                  'Khusus member',
                  _audience == 'member',
                  () => setState(() => _audience = 'member'),
                ),
              ],
            ),
            const SizedBox(height: 18),
            _label('Prioritas'),
            Text(
              'Angka lebih besar diproses lebih dulu; aturan yang cocok bisa bertumpuk.',
              style: BKText.captionN,
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _priority,
              keyboardType: const TextInputType.numberWithOptions(signed: true),
              decoration: _dec('mis. 0'),
            ),
            const SizedBox(height: 18),
            _label('Efek harga'),
            Row(
              children: [
                _seg(
                  'Turunkan',
                  _discount,
                  () => setState(() => _discount = true),
                ),
                const SizedBox(width: 8),
                _seg(
                  'Naikkan',
                  !_discount,
                  () => setState(() => _discount = false),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _value,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: _dec(
                      _type == 'percent' ? 'mis. 20' : 'mis. 10000',
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                _seg(
                  '%',
                  _type == 'percent',
                  () => setState(() => _type = 'percent'),
                ),
                const SizedBox(width: 8),
                _seg(
                  'Rp',
                  _type == 'amount',
                  () => setState(() => _type = 'amount'),
                ),
              ],
            ),
            const SizedBox(height: 18),
            _label('Hari berlaku'),
            Text('Tak dipilih = setiap hari', style: BKText.captionN),
            Text(
              'Untuk jam lintas tengah malam, hari berlaku dihitung saat aturan mulai.',
              style: BKText.captionN,
            ),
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
                Expanded(
                  child: _timeBtn('Mulai', _startMinute, () => _pickTime(true)),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _timeBtn(
                    'Selesai',
                    _endMinute,
                    () => _pickTime(false),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 28),
            BKButton(
              _isEdit ? 'Simpan perubahan' : 'Buat aturan',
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

  Widget _seg(String label, bool on, VoidCallback onTap) => GestureDetector(
    onTap: onTap,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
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

  Widget _timeBtn(String label, int minute, VoidCallback onTap) =>
      GestureDetector(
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
