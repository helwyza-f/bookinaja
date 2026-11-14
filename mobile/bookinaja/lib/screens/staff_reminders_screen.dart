import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/booking_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Pengaturan "Pengingat sesi": push ke HP admin/staff N menit sebelum sesi
/// booking mulai. Paritas web /admin/settings/staff-reminders.
class StaffRemindersScreen extends StatefulWidget {
  const StaffRemindersScreen({super.key});
  @override
  State<StaffRemindersScreen> createState() => _StaffRemindersScreenState();
}

class _StaffRemindersScreenState extends State<StaffRemindersScreen> {
  static const _options = <int, String>{
    15: '15 menit',
    30: '30 menit',
    60: '1 jam',
    120: '2 jam',
    1440: '1 hari',
  };

  StaffReminderSettings? _s;
  bool _loadFailed = false;
  bool _dirty = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    setState(() => _loadFailed = false);
    context.read<BookingRepository>().staffReminders().then((s) {
      if (mounted) setState(() => _s = s);
    }).catchError((_) {
      if (mounted) setState(() => _loadFailed = true);
    });
  }

  void _update(StaffReminderSettings s) => setState(() {
        _s = s;
        _dirty = true;
      });

  Future<void> _save() async {
    final s = _s;
    if (s == null) return;
    if (s.enabled && s.offsets.isEmpty) {
      BkToast.error(context, 'Pilih minimal satu waktu pengingat');
      return;
    }
    setState(() => _saving = true);
    try {
      final saved = await context.read<BookingRepository>().saveStaffReminders(s);
      if (!mounted) return;
      setState(() {
        _s = saved;
        _dirty = false;
      });
      BkToast.success(context, 'Pengaturan pengingat disimpan');
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan pengaturan pengingat');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _s;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Pengingat sesi', style: BKText.title),
      ),
      bottomNavigationBar: s == null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: BKButton(
                _dirty ? 'Simpan perubahan' : 'Tersimpan',
                icon: _dirty ? null : Icons.check_rounded,
                expand: true,
                size: BKSize.lg,
                loading: _saving,
                onPressed: _dirty ? _save : null,
              ),
            ),
      body: s == null
          ? (_loadFailed
              ? Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.cloud_off_rounded, size: 36, color: BK.ink3),
                    const SizedBox(height: 10),
                    const Text('Gagal memuat pengaturan pengingat', style: BKText.bodyMd),
                    const SizedBox(height: 12),
                    BKButton('Coba lagi', onPressed: _load),
                  ]),
                )
              : const _LoadingSkeleton())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
              children: [
                const Text(
                  'Kirim notifikasi ke HP admin & staff sebelum sesi booking dimulai, supaya tim siap tepat waktu.',
                  style: BKText.body,
                ),
                const SizedBox(height: 14),
                BKCard(
                  child: Row(children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(12)),
                      child: const Icon(Icons.notifications_active_outlined, color: BK.accent, size: 20),
                    ),
                    const SizedBox(width: 12),
                    const Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('Aktifkan pengingat', style: BKText.bodyStrong),
                        SizedBox(height: 2),
                        Text('Contoh: "Pengingat: Studio 3 1 jam lagi"', style: BKText.caption),
                      ]),
                    ),
                    Switch.adaptive(
                      value: s.enabled,
                      onChanged: (v) => _update(StaffReminderSettings(
                        enabled: v,
                        offsets: v && s.offsets.isEmpty ? const [60] : s.offsets,
                      )),
                    ),
                  ]),
                ),
                const SizedBox(height: 12),
                Opacity(
                  opacity: s.enabled ? 1 : 0.45,
                  child: IgnorePointer(
                    ignoring: !s.enabled,
                    child: BKCard(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        const Text('Kirim pengingat', style: BKText.bodyStrong),
                        const Text('Bisa pilih lebih dari satu.', style: BKText.caption),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: _options.entries.map((e) {
                            final on = s.offsets.contains(e.key);
                            return FilterChip(
                              label: Text('${e.value} sebelum'),
                              selected: on,
                              showCheckmark: false,
                              selectedColor: BK.accent,
                              labelStyle: TextStyle(
                                color: on ? Colors.white : BK.ink,
                                fontWeight: FontWeight.w600,
                              ),
                              side: BorderSide(color: on ? BK.accent : BK.line),
                              backgroundColor: BK.card,
                              onSelected: (_) => _update(StaffReminderSettings(
                                enabled: s.enabled,
                                offsets: on
                                    ? s.offsets.where((o) => o != e.key).toList()
                                    : [...s.offsets, e.key],
                              )),
                            );
                          }).toList(),
                        ),
                      ]),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Dikirim ke semua admin & staff yang login di aplikasi ini dengan izin notifikasi aktif. '
                  'Berlaku untuk booking yang menunggu pembayaran maupun yang sudah dikonfirmasi.',
                  style: BKText.caption,
                ),
              ],
            ),
    );
  }
}

/// Skeleton shimmer menyerupai layout: deskripsi, kartu toggle, kartu pilihan
/// waktu (chip), dan catatan bawah. Paritas skeleton web.
class _LoadingSkeleton extends StatelessWidget {
  const _LoadingSkeleton();

  @override
  Widget build(BuildContext context) {
    BoxDecoration card() => BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        );
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      physics: const NeverScrollableScrollPhysics(),
      children: [
        const BKSkeleton(width: double.infinity, height: 14, radius: 7),
        const SizedBox(height: 6),
        const BKSkeleton(width: 220, height: 14, radius: 7),
        const SizedBox(height: 18),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: card(),
          child: const Row(children: [
            BKSkeleton(width: 40, height: 40, radius: 12),
            SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                BKSkeleton(width: 140, height: 14, radius: 7),
                SizedBox(height: 6),
                BKSkeleton(width: 190, height: 11, radius: 6),
              ]),
            ),
            SizedBox(width: 12),
            BKSkeleton(width: 44, height: 26, radius: 13),
          ]),
        ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: card(),
          child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            BKSkeleton(width: 120, height: 14, radius: 7),
            SizedBox(height: 6),
            BKSkeleton(width: 150, height: 11, radius: 6),
            SizedBox(height: 14),
            Wrap(spacing: 8, runSpacing: 8, children: [
              BKSkeleton(width: 120, height: 32, radius: 16),
              BKSkeleton(width: 120, height: 32, radius: 16),
              BKSkeleton(width: 100, height: 32, radius: 16),
              BKSkeleton(width: 100, height: 32, radius: 16),
              BKSkeleton(width: 110, height: 32, radius: 16),
            ]),
          ]),
        ),
        const SizedBox(height: 14),
        const BKSkeleton(width: double.infinity, height: 11, radius: 6),
        const SizedBox(height: 6),
        const BKSkeleton(width: 240, height: 11, radius: 6),
      ],
    );
  }
}
