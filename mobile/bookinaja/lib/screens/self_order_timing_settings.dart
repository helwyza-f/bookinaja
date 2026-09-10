import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/toast.dart';
import '../ui/mascot.dart';
import '../repositories/settings_repository.dart';

/// Pengaturan alur bayar self-order (Pesan di Meja / QR): kapan customer
/// diarahkan membayar saat memesan sendiri. Terpisah dari status penyiapan
/// pesanan (dapur/kasir) — order tetap "selesai" hanya saat Lunas DAN Siap.
///
/// Pemilih yang sama juga muncul di layar publish dine-in; di sini disediakan
/// sebagai setting mandiri agar mudah ditemukan owner F&B/kasir.
class SelfOrderTimingSettingsScreen extends StatefulWidget {
  const SelfOrderTimingSettingsScreen({super.key});

  @override
  State<SelfOrderTimingSettingsScreen> createState() =>
      _SelfOrderTimingSettingsScreenState();
}

class _SelfOrderTimingSettingsScreenState
    extends State<SelfOrderTimingSettingsScreen> {
  // 'pay_first' (bayar di depan) | 'pay_later' (bayar nanti).
  String _timing = 'pay_first';
  bool _loading = true;
  bool _busy = false;
  String? _error;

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
      final t = await context.read<SettingsRepository>().getSelfOrderTiming();
      if (!mounted) return;
      setState(() {
        _timing = t == 'pay_later' ? 'pay_later' : 'pay_first';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _setTiming(String value) async {
    if (_busy || value == _timing) return;
    final prev = _timing;
    setState(() {
      _timing = value;
      _busy = true;
    });
    try {
      await context.read<SettingsRepository>().setSelfOrderTiming(value);
      if (!mounted) return;
      BkToast.success(
        context,
        value == 'pay_first'
            ? 'Customer bayar di depan saat memesan'
            : 'Customer bisa bayar nanti',
      );
    } catch (e) {
      if (mounted) {
        setState(() => _timing = prev);
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Bayar self-order', style: BKText.title),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: BK.accent))
          : _error != null
              ? StateView(
                  mascot: MascotPose.error,
                  icon: Icons.wifi_off_rounded,
                  color: BK.crit,
                  title: 'Gagal memuat',
                  hint: _error!,
                  action: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: _load,
                    child: const Text('Coba lagi'),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
                  children: [
                    Text(
                      'Kapan customer membayar saat pesan sendiri lewat QR / di meja.',
                      style: BKText.captionN.copyWith(height: 1.4),
                    ),
                    const SizedBox(height: 14),
                    _option(
                      value: 'pay_first',
                      title: 'Bayar penuh di depan',
                      desc:
                          'Customer diarahkan membayar saat memesan. Cocok untuk takeaway / antrean ramai.',
                    ),
                    const SizedBox(height: 10),
                    _option(
                      value: 'pay_later',
                      title: 'Bayar nanti',
                      desc:
                          'Customer pesan dulu, bayar belakangan (mis. sebelum pulang). Cocok untuk dine-in santai.',
                    ),
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: BK.card2,
                        borderRadius: BorderRadius.circular(BK.rSm),
                        border: Border.all(color: BK.line),
                      ),
                      child: Row(children: [
                        Icon(Icons.info_outline, size: 16, color: BK.accent),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Timing hanya mengatur kapan customer diarahkan membayar — terpisah dari status penyiapan pesanan.',
                            style: BKText.captionN
                                .copyWith(color: BK.ink2, height: 1.4),
                          ),
                        ),
                      ]),
                    ),
                  ],
                ),
    );
  }

  Widget _option({
    required String value,
    required String title,
    required String desc,
  }) {
    final on = _timing == value;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rSm),
      onTap: _busy ? null : () => _setTiming(value),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: on ? BK.accent.withValues(alpha: 0.06) : BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(
            color: on ? BK.accent.withValues(alpha: 0.6) : BK.line,
          ),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 20, color: on ? BK.accent : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              Text(desc, style: BKText.captionN.copyWith(height: 1.4)),
            ]),
          ),
        ]),
      ),
    );
  }
}
