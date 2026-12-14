import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../state/auth_controller.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import 'cash_pin_sheet.dart';

/// PIN Manajer - PIN global per tenant untuk aksi krusial kasir. Satu akun owner
/// sering dipakai bergantian beberapa kasir di satu tablet; PIN ini cukup
/// diketahui 1 orang (owner/manajer). Mirror web /admin/settings/manager-pin.
/// Hash PIN = PIN laci kas lama; aksi = tenants.manager_pin_actions. Toggle aksi
/// tersimpan langsung & butuh PIN (kasir tak bisa mematikan perlindungan).
class ManagerPinScreen extends StatefulWidget {
  const ManagerPinScreen({super.key});

  @override
  State<ManagerPinScreen> createState() => _ManagerPinScreenState();
}

class _ActionDef {
  final String key;
  final IconData icon;
  final String title;
  final String desc;
  final bool needsDrawer;
  const _ActionDef(this.key, this.icon, this.title, this.desc, {this.needsDrawer = false});
}

const _actions = [
  _ActionDef('order_delete', Icons.delete_outline_rounded, 'Hapus transaksi',
      'Hapus pesanan atau booking dari riwayat & laporan.'),
  _ActionDef('order_cancel', Icons.cancel_outlined, 'Batalkan pesanan',
      'Batal pesanan yang sudah ada pembayaran atau open bill yang sudah berjalan > 30 menit.'),
  _ActionDef('drawer_open', Icons.point_of_sale_outlined, 'Buka laci manual',
      'Tombol buka laci tanpa transaksi.', needsDrawer: true),
  _ActionDef('cash_out', Icons.outbox_outlined, 'Kas keluar dari laci',
      'Catat uang keluar dari laci saat shift berjalan.'),
  _ActionDef('payment_verify', Icons.verified_outlined, 'Verifikasi pembayaran manual',
      'Tandai lunas transfer/QRIS manual. Pastikan uang benar-benar masuk.'),
  _ActionDef('shift_adjust', Icons.calculate_outlined, 'Koreksi hitung kas shift',
      'Ubah hitungan kas fisik shift yang sudah ditutup.'),
  _ActionDef('bpay_payout', Icons.undo_rounded, 'Refund & tarik saldo',
      'Refund pembayaran & tarik saldo Bookinaja Pay.'),
  _ActionDef('member_manage', Icons.card_membership_outlined, 'Member & stempel',
      'Tandai/cabut member dan atur jumlah stempel pelanggan secara manual.'),
  _ActionDef('order_refund', Icons.undo_rounded, 'Refund pesanan',
      'Catat uang yang dikembalikan ke pelanggan (batal setelah bayar, bayar dobel, item dikurangi).'),
];

class _ManagerPinScreenState extends State<ManagerPinScreen> {
  late final CashController _ctrl = context.read<CashController>();
  late final CashRepository _repo = context.read<CashRepository>();
  ManagerPinState? _st;
  bool _locked = false;
  String? _busyKey;

  @override
  void initState() {
    super.initState();
    _load(initial: true);
  }

  Future<void> _load({bool initial = false}) async {
    try {
      final st = await _repo.getManagerPin();
      if (!mounted) return;
      setState(() {
        _st = st;
        if (initial) _locked = st.pinSet;
      });
      if (initial && st.pinSet) WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memuat PIN Manajer', subtitle: '$e');
    }
  }

  Future<void> _unlock() async {
    final ok = await promptCashPin(context,
        title: 'PIN Manajer', subtitle: 'Masukkan PIN Manajer untuk membuka setelan ini.');
    if (ok == true && mounted) setState(() => _locked = false);
  }

  Future<void> _setPin() async {
    final pin = await inputCashPin(context,
        title: _st?.pinSet == true ? 'PIN baru' : 'Buat PIN Manajer',
        subtitle: 'PIN ini mengunci aksi penting di kasir.');
    if (pin == null || !mounted) return;
    try {
      await _ctrl.setDrawerPin(pin);
      await _load();
      if (mounted) BkToast.success(context, 'PIN Manajer disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  Future<void> _turnOff() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Matikan PIN Manajer?', style: BKText.title),
        content: Text('Semua aksi (hapus, batal, buka laci) tak lagi minta PIN.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx, false),
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            child: const Text('Batal'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            child: const Text('Matikan'),
          ),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    try {
      await _ctrl.setDrawerPin('');
      await _load();
      if (mounted) BkToast.success(context, 'PIN Manajer dimatikan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  Future<void> _forgot() async {
    final c = TextEditingController();
    final pw = await showDialog<String>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Reset PIN Manajer', style: BKText.title),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Masukkan password akun pemilik. PIN akan dihapus, buat PIN baru setelahnya.',
              style: BKText.bodySmN.copyWith(height: 1.4)),
          const SizedBox(height: 14),
          TextField(
            controller: c,
            obscureText: true,
            autofocus: true,
            decoration: const InputDecoration(labelText: 'Password akun', border: OutlineInputBorder()),
            onSubmitted: (v) => Navigator.pop(dctx, v),
          ),
        ]),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx),
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, c.text),
            child: const Text('Reset PIN'),
          ),
        ],
      ),
    );
    if (pw == null || pw.trim().isEmpty || !mounted) return;
    try {
      await _ctrl.forgotDrawerPin(pw.trim());
      await _load();
      if (mounted) {
        setState(() => _locked = false);
        BkToast.success(context, 'PIN Manajer direset');
      }
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal reset', subtitle: 'Password salah atau tak diizinkan.');
    }
  }

  Future<void> _toggle(String key, bool on) async {
    final st = _st;
    if (st == null) return;
    final prev = st.actions;
    final next = on ? [...prev, key] : prev.where((a) => a != key).toList();
    setState(() {
      _busyKey = key;
      _st = st.copyWith(actions: next);
    });
    try {
      final saved = await _ctrl.setManagerPinActions(next);
      if (mounted) setState(() => _st = _st!.copyWith(actions: saved));
    } catch (e) {
      if (mounted) {
        setState(() => _st = _st!.copyWith(actions: prev));
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _busyKey = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final st = _st;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('PIN Manajer', style: BKText.title),
      ),
      body: st == null
          ? const BKSettingsSkeleton()
          : _locked
              ? _lockedView()
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                  children: [
                    _statusCard(st),
                    const SizedBox(height: 18),
                    _label('AKSI YANG BUTUH PIN'),
                    _actionsCard(st),
                    const SizedBox(height: 10),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: Text(
                        'Buka laci otomatis saat bayar tunai & buang keranjang kasir yang belum '
                        'dibayar tidak butuh PIN. Tiap pemakaian PIN tercatat di log aktivitas.',
                        style: BKText.smallN.copyWith(height: 1.4),
                      ),
                    ),
                  ],
                ),
    );
  }

  Widget _statusCard(ManagerPinState st) {
    final on = st.pinSet;
    final isOwner = context.read<AuthController>().isOwner;
    return BKCard(
      padding: const EdgeInsets.all(16),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: on ? BK.liveSoft : BK.card2,
            borderRadius: BorderRadius.circular(BK.radius),
          ),
          child: Icon(on ? Icons.verified_user_rounded : Icons.shield_outlined,
              color: on ? BK.live : BK.ink3, size: 24),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(on ? 'PIN Manajer aktif' : 'PIN Manajer belum aktif', style: BKText.title),
            const SizedBox(height: 4),
            Text(
              on
                  ? 'Aksi penting di kasir butuh PIN ini. Cukup owner/manajer yang tahu, kasir lain tak perlu.'
                  : 'Satu tablet dipakai beberapa kasir? Kunci hapus & batal transaksi dengan PIN '
                      'yang cuma diketahui owner/manajer.',
              style: BKText.bodySmN.copyWith(height: 1.4),
            ),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              if (on) ...[
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                      foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                  onPressed: _setPin,
                  child: const Text('Ubah PIN'),
                ),
                TextButton(
                  style: TextButton.styleFrom(foregroundColor: BK.crit),
                  onPressed: _turnOff,
                  child: const Text('Matikan'),
                ),
                if (isOwner)
                  TextButton(
                    style: TextButton.styleFrom(foregroundColor: BK.ink3),
                    onPressed: _forgot,
                    child: const Text('Lupa PIN?'),
                  ),
              ] else
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: _setPin,
                  child: const Text('Buat PIN'),
                ),
            ]),
          ]),
        ),
      ]),
    );
  }

  Widget _actionsCard(ManagerPinState st) {
    final defs = _actions.where((a) => !a.needsDrawer || st.drawerEnabled).toList();
    return Opacity(
      opacity: st.pinSet ? 1 : 0.5,
      child: BKCard(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
        child: Column(children: [
          for (var i = 0; i < defs.length; i++) ...[
            if (i > 0) const Divider(height: 1, thickness: 1, color: BK.line, indent: 12, endIndent: 12),
            SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
              activeThumbColor: BK.accent,
              value: st.actions.contains(defs[i].key),
              onChanged: !st.pinSet || _busyKey == defs[i].key ? null : (v) => _toggle(defs[i].key, v),
              secondary: Icon(defs[i].icon,
                  size: 20, color: st.pinSet && st.actions.contains(defs[i].key) ? BK.accent : BK.ink3),
              title: Text(defs[i].title, style: BKText.bodyStrong),
              subtitle: Text(defs[i].desc, style: BKText.smallN),
            ),
          ],
        ]),
      ),
    );
  }

  Widget _lockedView() => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.lock_outline_rounded, size: 40, color: BK.ink3),
            const SizedBox(height: 14),
            const Text('Terkunci PIN Manajer', style: BKText.title),
            const SizedBox(height: 6),
            Text('Masukkan PIN Manajer untuk membuka setelan ini.',
                style: BKText.bodySmN, textAlign: TextAlign.center),
            const SizedBox(height: 18),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _unlock,
              icon: const Icon(Icons.lock_open_rounded, size: 18),
              label: const Text('Masukkan PIN'),
            ),
            if (context.read<AuthController>().isOwner) ...[
              const SizedBox(height: 4),
              TextButton(
                onPressed: _forgot,
                style: TextButton.styleFrom(foregroundColor: BK.ink3),
                child: const Text('Lupa PIN?'),
              ),
            ],
          ]),
        ),
      );

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8, left: 2),
        child: Text(t, style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );
}
