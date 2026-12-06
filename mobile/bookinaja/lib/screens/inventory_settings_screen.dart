import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../state/inventory_controller.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';

/// Setelan modul Stok & Inventory (opt-in). Tersedia di semua plan - mirip cash
/// drawer. Menyalakan toggle memunculkan tile "Stok & Inventory" di menu; fitur
/// operasionalnya sendiri baru bisa dipakai pada paket yang mendukung (Pro+).
class InventorySettingsScreen extends StatefulWidget {
  const InventorySettingsScreen({super.key});

  @override
  State<InventorySettingsScreen> createState() => _InventorySettingsScreenState();
}

class _InventorySettingsScreenState extends State<InventorySettingsScreen> {
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    // Selalu ambil setelan terbaru dari server saat layar dibuka - jangan
    // percaya cache (bisa default OFF bila load saat login gagal).
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<InventoryController>().ensureLoaded(force: true);
    });
  }

  // Nyalakan langsung; matikan → konfirmasi dulu (data stok/resep tetap tersimpan
  // tapi pemotongan otomatis berhenti & menu stok disembunyikan).
  Future<void> _onToggleEnabled(InventorySettings s, bool v) async {
    if (v) {
      _save(s.copyWith(enabled: true));
      return;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Matikan Stok & Inventory?', style: BKText.title),
        content: Text(
          'Menu stok & badge stok akan disembunyikan, dan penjualan berhenti '
          'memotong stok/bahan otomatis. Data stok, resep, dan bahan baku tetap '
          'tersimpan - aktif lagi begitu dinyalakan.',
          style: BKText.bodyN.copyWith(color: BK.ink2),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Batal')),
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            child: Text('Ya, matikan', style: TextStyle(color: BK.crit)),
          ),
        ],
      ),
    );
    if (ok == true) _save(s.copyWith(enabled: false));
  }

  Future<void> _save(InventorySettings next) async {
    setState(() => _busy = true);
    try {
      await context.read<InventoryController>().saveSettings(next);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<InventoryController>();
    final s = ctrl.settings;
    final ready = ctrl.settingsLoaded;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Stok & Inventory', style: BKText.title),
        ),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            Text(
              'Lacak stok produk/menu: potong otomatis saat terjual, peringatan '
              'menipis, dan stock opname. Opsional - item yang tak dilacak tetap '
              'berjalan seperti biasa.',
              style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
            ),
            const SizedBox(height: 14),
            BKCard(
              padding: EdgeInsets.zero,
              child: Column(children: [
                _switchRow('Aktifkan Stok & Inventory',
                    'Tampilkan menu stok & aktifkan pelacakan.', s.enabled,
                    // Belum termuat → kunci saklar supaya tak menyimpan setelan
                    // default (OFF) di atas setelan server.
                    ready ? (v) => _onToggleEnabled(s, v) : null),
                if (s.enabled) ...[
                  const Divider(height: 1, color: BK.line),
                  _switchRow('Izinkan stok minus',
                      'Boleh tetap menjual walau stok habis (disesuaikan saat opname).',
                      s.allowNegative, (v) => _save(s.copyWith(allowNegative: v))),
                  const Divider(height: 1, color: BK.line),
                  _switchRow('Auto tandai habis',
                      'Saat stok 0, item otomatis "Habis" di katalog.',
                      s.autoOutOfStock, (v) => _save(s.copyWith(autoOutOfStock: v))),
                ],
              ]),
            ),
            const SizedBox(height: 10),
            Text(
              'Fitur operasional (kelola stok & opname) tersedia pada paket Pro ke atas. '
              'Pada paket lain, menu tetap tampil namun akan meminta upgrade saat dibuka.',
              style: BKText.hintN,
            ),
          ],
        ),
      ),
    );
  }

  Widget _switchRow(String title, String sub, bool value, ValueChanged<bool>? onChanged) {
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
        Switch(
          value: value,
          activeThumbColor: BK.accent,
          onChanged: _busy ? null : onChanged,
        ),
      ]),
    );
  }
}
