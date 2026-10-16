import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../repositories/settings_repository.dart';
import '../ui/toast.dart';

/// Pengaturan jam operasional — dikeluarkan dari "Identitas & kontak" jadi menu
/// sendiri di bawah Profil Bisnis. Mendukung:
///   - Buka 24 jam (toggle eksplisit → tersimpan sbg is_24h).
///   - Jam tetap (Buka/Tutup).
///   - Lewat tengah malam: bila Tutup lebih awal dari Buka (mis. 18:00→02:00),
///     dikenali otomatis sbagai tutup dini hari (engine menaikkan +24j).
class OperatingHoursScreen extends StatefulWidget {
  const OperatingHoursScreen({super.key});

  @override
  State<OperatingHoursScreen> createState() => _OperatingHoursScreenState();
}

class _OperatingHoursScreenState extends State<OperatingHoursScreen> {
  bool _loading = true;
  bool _saving = false;
  String? _error;

  bool _is24h = false;
  String _open = '';
  String _close = '';
  String _timezone = '';
  Map<String, dynamic> _profile = {};

  // Jadwal per-hari (0=Minggu..6=Sabtu) + pengecualian tanggal (hari libur).
  static const _dayLabels = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  bool _perDay = false;
  List<Map<String, dynamic>> _weekly = [];
  List<Map<String, dynamic>> _overrides = [];
  bool _savingWeekly = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<SettingsRepository>();
      final p = await repo.getProfile();
      final hours = await repo.getOperatingHours();
      setState(() {
        _profile = p;
        _is24h = p['is_24h'] == true;
        _open = '${p['open_time'] ?? ''}';
        _close = '${p['close_time'] ?? ''}';
        _timezone = '${p['timezone'] ?? ''}';
        _perDay = hours.perDayEnabled;
        _weekly = hours.weekly.length == 7 ? hours.weekly : _defaultWeekly();
        _overrides = hours.overrides;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  int? _min(String v) {
    final p = v.split(':');
    if (p.length < 2) return null;
    final h = int.tryParse(p[0]), m = int.tryParse(p[1]);
    if (h == null || m == null) return null;
    return h * 60 + m;
  }

  bool get _overnight {
    final o = _min(_open), c = _min(_close);
    return o != null && c != null && c <= o;
  }

  Future<void> _pick(bool open) async {
    final cur = _min(open ? _open : _close) ?? (open ? 9 * 60 : 22 * 60);
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: cur ~/ 60, minute: cur % 60),
      builder: (ctx, child) => MediaQuery(
        data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (picked == null) return;
    final hm = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() {
      if (open) {
        _open = hm;
      } else {
        _close = hm;
      }
    });
  }

  List<Map<String, dynamic>> _defaultWeekly() => List.generate(
        7,
        (d) => {
          'weekday': d,
          'is_closed': false,
          'is_24h': false,
          'open_time': '09:00',
          'close_time': '22:00',
        },
      );

  Future<void> _pickDayTime(int weekday, bool open) async {
    final day = _weekly.firstWhere((w) => w['weekday'] == weekday);
    final curStr = '${(open ? day['open_time'] : day['close_time']) ?? ''}';
    final cur = _min(curStr) ?? (open ? 9 * 60 : 22 * 60);
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: cur ~/ 60, minute: cur % 60),
      builder: (ctx, child) => MediaQuery(
        data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (picked == null) return;
    final hm = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() {
      day[open ? 'open_time' : 'close_time'] = hm;
    });
  }

  Future<void> _saveWeekly() async {
    setState(() => _savingWeekly = true);
    try {
      await context.read<SettingsRepository>().saveWeeklyHours(_perDay, _weekly);
      if (!mounted) return;
      BkToast.success(context, _perDay ? 'Jadwal per hari disimpan' : 'Kembali ke jam tetap');
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menyimpan jadwal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _savingWeekly = false);
    }
  }

  Future<void> _addOverride() async {
    final repo = context.read<SettingsRepository>();
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: now,
      lastDate: DateTime(now.year + 2),
    );
    if (picked == null) return;
    final d = '${picked.year.toString().padLeft(4, '0')}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
    try {
      await repo.saveDateOverride({
        'on_date': d,
        'is_closed': true,
        'is_24h': false,
        'open_time': '',
        'close_time': '',
        'note': '',
      });
      if (!mounted) return;
      BkToast.success(context, 'Tanggal libur ditambah');
      await _load();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menambah tanggal', subtitle: '$e');
    }
  }

  Future<void> _removeOverride(String date) async {
    try {
      await context.read<SettingsRepository>().deleteDateOverride(date);
      if (!mounted) return;
      setState(() => _overrides.removeWhere((o) => '${o['on_date']}' == date));
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menghapus tanggal', subtitle: '$e');
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final profile = Map<String, dynamic>.from(_profile);
      profile['is_24h'] = _is24h;
      // Saat 24 jam, jam buka/tutup tak dipakai — tetap kirim yg ada agar tak
      // menghapus nilai lama (biar mudah kembali ke jam tetap).
      profile['open_time'] = _open;
      profile['close_time'] = _close;
      await context.read<SettingsRepository>().saveProfile(profile);
      if (!mounted) return;
      BkToast.success(context, 'Jam operasional disimpan');
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text('Jam operasional', style: BKText.title),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text('Gagal memuat: $_error', style: BKText.bodyN)))
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                  children: [
                    Text('Menentukan rentang jam-mulai booking yang bisa dipilih pelanggan.',
                        style: BKText.bodySmN),
                    const SizedBox(height: 16),
                    // Toggle 24 jam
                    BKCard(
                      child: Row(children: [
                        Container(
                          width: 40, height: 40,
                          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                          child: const Icon(Icons.all_inclusive_rounded, color: BK.accent, size: 20),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('Buka 24 jam', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                            const SizedBox(height: 2),
                            Text('Pelanggan bisa mulai kapan saja, termasuk lewat tengah malam.', style: BKText.captionN),
                          ]),
                        ),
                        Switch(value: _is24h, activeThumbColor: BK.accent, onChanged: (v) => setState(() => _is24h = v)),
                      ]),
                    ),
                    if (!_is24h) ...[
                      const SizedBox(height: 14),
                      Text('JAM TETAP', style: BKText.label),
                      const SizedBox(height: 8),
                      BKCard(
                        child: Column(children: [
                          Row(children: [
                            Expanded(child: _timeField('Buka', _open, () => _pick(true))),
                            const SizedBox(width: 10),
                            Expanded(child: _timeField('Tutup', _close, () => _pick(false))),
                          ]),
                          if (_overnight) ...[
                            const SizedBox(height: 12),
                            Container(
                              padding: const EdgeInsets.all(11),
                              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                              child: Row(children: [
                                const Icon(Icons.nightlight_round, size: 16, color: BK.accent),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text('Tutup lebih awal dari buka → dianggap tutup dini hari (mis. 18:00 s/d 02:00 besok).',
                                      style: BKText.captionN.copyWith(color: BK.accent, height: 1.4)),
                                ),
                              ]),
                            ),
                          ],
                        ]),
                      ),
                    ],
                    if (_timezone.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Row(children: [
                        const Icon(Icons.public, size: 15, color: BK.ink3),
                        const SizedBox(width: 6),
                        Text('Zona waktu: $_timezone', style: BKText.captionN),
                      ]),
                    ],
                    const SizedBox(height: 24),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                        onPressed: _saving ? null : _save,
                        child: _saving
                            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                            : const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                    const SizedBox(height: 28),
                    const Divider(height: 1),
                    const SizedBox(height: 20),
                    ..._perDaySection(),
                    const SizedBox(height: 24),
                    ..._holidaySection(),
                  ],
                ),
    );
  }

  List<Widget> _perDaySection() {
    return [
      BKCard(
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Atur jam berbeda tiap hari', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              Text(
                _perDay
                    ? 'Aktif — menggantikan jam tetap di atas untuk perhitungan slot.'
                    : 'Nonaktif — pakai jam tetap di atas untuk semua hari.',
                style: BKText.captionN,
              ),
            ]),
          ),
          Switch(value: _perDay, activeThumbColor: BK.accent, onChanged: (v) => setState(() => _perDay = v)),
        ]),
      ),
      if (_perDay) ...[
        const SizedBox(height: 14),
        Text('JADWAL PER HARI', style: BKText.label),
        const SizedBox(height: 4),
        Text('Jam berbeda tiap hari, atau tandai hari tutup.', style: BKText.captionN),
        const SizedBox(height: 10),
      ..._weekly.map((day) {
        final weekday = (day['weekday'] as num).toInt();
        final closed = day['is_closed'] == true;
        final is24 = day['is_24h'] == true;
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: BKCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(_dayLabels[weekday], style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                ),
                Text(closed ? 'Tutup' : 'Buka', style: BKText.captionN),
                Switch(
                  value: !closed,
                  activeThumbColor: BK.accent,
                  onChanged: (v) => setState(() => day['is_closed'] = !v),
                ),
              ]),
              if (!closed) ...[
                Row(children: [
                  Text('24 jam', style: BKText.captionN),
                  const SizedBox(width: 6),
                  Switch(
                    value: is24,
                    activeThumbColor: BK.accent,
                    onChanged: (v) => setState(() => day['is_24h'] = v),
                  ),
                ]),
                if (!is24)
                  Row(children: [
                    Expanded(child: _timeField('Buka', '${day['open_time'] ?? ''}', () => _pickDayTime(weekday, true))),
                    const SizedBox(width: 10),
                    Expanded(child: _timeField('Tutup', '${day['close_time'] ?? ''}', () => _pickDayTime(weekday, false))),
                  ]),
              ],
            ]),
          ),
        );
      }),
      ],
      const SizedBox(height: 10),
      SizedBox(
        width: double.infinity,
        child: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
          onPressed: _savingWeekly ? null : _saveWeekly,
          child: _savingWeekly
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text(_perDay ? 'Simpan jadwal per hari' : 'Simpan (pakai jam tetap)',
                  style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
      ),
    ];
  }

  List<Widget> _holidaySection() {
    return [
      Text('TANGGAL LIBUR / KHUSUS', style: BKText.label),
      const SizedBox(height: 4),
      Text('Pengecualian tanggal tertentu (libur nasional, event). Menimpa jadwal per hari.',
          style: BKText.captionN),
      const SizedBox(height: 10),
      ..._overrides.map((o) {
        final date = '${o['on_date'] ?? ''}';
        final closed = o['is_closed'] == true;
        final is24 = o['is_24h'] == true;
        final note = '${o['note'] ?? ''}';
        final desc = closed
            ? 'Tutup'
            : is24
                ? '24 jam'
                : '${o['open_time'] ?? ''} – ${o['close_time'] ?? ''}';
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: BKCard(
            child: Row(children: [
              const Icon(Icons.event_busy, size: 18, color: BK.accent),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(date, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                  Text(note.isEmpty ? desc : '$desc · $note', style: BKText.captionN),
                ]),
              ),
              IconButton(
                icon: const Icon(Icons.delete_outline, color: BK.ink3),
                onPressed: () => _removeOverride(date),
              ),
            ]),
          ),
        );
      }),
      const SizedBox(height: 4),
      SizedBox(
        width: double.infinity,
        child: OutlinedButton.icon(
          onPressed: _addOverride,
          icon: const Icon(Icons.add),
          label: const Text('Tambah tanggal libur'),
        ),
      ),
    ];
  }

  Widget _timeField(String label, String value, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label.toUpperCase(), style: BKText.label),
          const SizedBox(height: 4),
          Row(children: [
            Icon(Icons.schedule, size: 16, color: value.isEmpty ? BK.ink3 : BK.accent),
            const SizedBox(width: 6),
            Text(value.isEmpty ? 'Pilih' : value,
                style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: value.isEmpty ? BK.ink3 : BK.ink)),
          ]),
        ]),
      ),
    );
  }
}
