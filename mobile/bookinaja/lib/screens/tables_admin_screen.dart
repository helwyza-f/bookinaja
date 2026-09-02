import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../theme.dart';
import '../repositories/tables_admin_repository.dart';
import '../ui/toast.dart';

/// Kelola meja untuk "Pesan di Meja" (self-order dine-in). Owner/staff membuat
/// meja, menampilkan/cetak QR per meja, memutar token bila bocor, atau menghapus.
/// QR meng-encode deep link `bookinaja://table/<qr_token>` yang dibuka pelanggan.
class TablesAdminScreen extends StatefulWidget {
  const TablesAdminScreen({super.key});

  @override
  State<TablesAdminScreen> createState() => _TablesAdminScreenState();
}

class _TablesAdminScreenState extends State<TablesAdminScreen> {
  late final TablesAdminRepository _repo = context.read<TablesAdminRepository>();

  bool _loading = true;
  String? _error;
  List<TenantTable> _tables = const [];
  bool _fnbPublished = false;
  bool _togglingPublish = false;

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
      final tables = await _repo.list();
      bool published = _fnbPublished;
      try {
        published = await _repo.getFnbPublished();
      } catch (_) {
        // best-effort — jangan gagalkan seluruh layar bila status tak terbaca.
      }
      if (!mounted) return;
      setState(() {
        _tables = tables;
        _fnbPublished = published;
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

  Future<void> _addDialog() async {
    final ctrl = TextEditingController();
    final label = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Tambah meja'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Nama/nomor meja', hintText: 'mis. Meja 1'),
          onSubmitted: (v) => Navigator.pop(ctx, v.trim()),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text.trim()), child: const Text('Tambah')),
        ],
      ),
    );
    if (label == null || label.isEmpty) return;
    try {
      final t = await _repo.create(label);
      if (!mounted) return;
      setState(() => _tables = [..._tables, t]);
      BkToast.success(context, 'Meja "$label" ditambahkan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menambah meja', subtitle: '$e');
    }
  }

  Future<void> _toggleActive(TenantTable t) async {
    try {
      final updated = await _repo.update(t.id, label: t.label, isActive: !t.isActive);
      if (!mounted) return;
      setState(() => _tables = [for (final x in _tables) x.id == t.id ? updated : x]);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui meja', subtitle: '$e');
    }
  }

  Future<void> _rotate(TenantTable t) async {
    final ok = await _confirm('Putar QR meja "${t.label}"?',
        'QR lama akan berhenti bekerja. Cetak & tempel QR baru di meja.');
    if (!ok) return;
    try {
      final updated = await _repo.rotateToken(t.id);
      if (!mounted) return;
      setState(() => _tables = [for (final x in _tables) x.id == t.id ? updated : x]);
      BkToast.success(context, 'QR baru dibuat');
      _showQr(updated);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memutar QR', subtitle: '$e');
    }
  }

  Future<void> _delete(TenantTable t) async {
    final ok = await _confirm('Hapus meja "${t.label}"?', 'Tindakan ini tidak bisa dibatalkan.');
    if (!ok) return;
    try {
      await _repo.delete(t.id);
      if (!mounted) return;
      setState(() => _tables = [for (final x in _tables) if (x.id != t.id) x]);
      BkToast.success(context, 'Meja dihapus');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menghapus meja', subtitle: '$e');
    }
  }

  static const _reasonText = {
    'menu': 'Tambah minimal 1 menu F&B yang tersedia.',
    'app_mode': 'Mode aplikasi tidak mendukung penjualan (ubah dari Booking-only).',
    'tables': 'Belum ada meja aktif — customer hanya bisa "Bawa pulang".',
  };

  Future<void> _togglePublish(bool value) async {
    setState(() => _togglingPublish = true);
    try {
      if (value) {
        // Cek kesiapan dulu: kalau ada blocking, jangan tayang — tunjukkan yang kurang.
        final r = await _repo.dineInReadiness();
        if (!mounted) return;
        if (!r.ready) {
          setState(() => _togglingPublish = false);
          await _showReadiness('Belum bisa tayang', r.blocking, isBlocking: true);
          return;
        }
        if (r.warnings.isNotEmpty) {
          final go = await _showReadiness('Tayang dengan catatan', r.warnings,
              isBlocking: false, confirm: true);
          if (!go || !mounted) {
            setState(() => _togglingPublish = false);
            return;
          }
        }
      }
      final result = await _repo.setFnbPublished(value);
      if (!mounted) return;
      setState(() => _fnbPublished = result);
      BkToast.success(context,
          result ? 'Tayang di "Makan di tempat"' : 'Disembunyikan dari "Makan di tempat"');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui status', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _togglingPublish = false);
    }
  }

  Future<bool> _showReadiness(String title, List<String> codes,
      {required bool isBlocking, bool confirm = false}) async {
    final res = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final c in codes)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(isBlocking ? Icons.cancel_outlined : Icons.info_outline,
                        size: 18, color: isBlocking ? BK.crit : BK.pend),
                    const SizedBox(width: 8),
                    Expanded(child: Text(_reasonText[c] ?? c, style: const TextStyle(fontSize: 13))),
                  ],
                ),
              ),
          ],
        ),
        actions: [
          if (confirm) TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(confirm ? 'Tetap tayang' : 'Mengerti')),
        ],
      ),
    );
    return res == true;
  }

  Future<bool> _confirm(String title, String body) async {
    final res = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Lanjut')),
        ],
      ),
    );
    return res == true;
  }

  void _showQr(TenantTable t) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('QR ${t.label}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
              child: QrImageView(
                data: t.deepLink,
                version: QrVersions.auto,
                size: 220,
                gapless: false,
              ),
            ),
            const SizedBox(height: 12),
            const Text('Pelanggan scan QR ini di meja untuk memesan.',
                textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: BK.ink3)),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Tutup')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        foregroundColor: BK.ink,
        elevation: 0,
        title: const Text('Meja / Pesan di Meja', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _addDialog,
        backgroundColor: BK.accent,
        icon: const Icon(Icons.add),
        label: const Text('Tambah meja'),
      ),
      body: Column(
        children: [
          if (!_loading && _error == null) _publishBanner(),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _publishBanner() => Container(
        margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: BK.line),
        ),
        child: SwitchListTile(
          contentPadding: EdgeInsets.zero,
          value: _fnbPublished,
          onChanged: _togglingPublish ? null : _togglePublish,
          activeThumbColor: BK.accent,
          title: const Text('Tampilkan di "Makan di tempat"',
              style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: BK.ink)),
          subtitle: const Text('Muncul di feed customer untuk pesan tanpa scan QR.',
              style: TextStyle(fontSize: 12, color: BK.ink3)),
        ),
      );

  Widget _buildBody() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, color: BK.crit, size: 44),
              const SizedBox(height: 12),
              Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: BK.ink2)),
              const SizedBox(height: 16),
              FilledButton(onPressed: _load, child: const Text('Coba lagi')),
            ],
          ),
        ),
      );
    }
    if (_tables.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.table_restaurant_outlined, size: 48, color: BK.ink3),
              SizedBox(height: 12),
              Text('Belum ada meja.', style: TextStyle(fontWeight: FontWeight.w700, color: BK.ink2)),
              SizedBox(height: 4),
              Text('Tambah meja untuk membuat QR "Pesan di Meja".',
                  textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: BK.ink3)),
            ],
          ),
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        itemCount: _tables.length,
        separatorBuilder: (context, index) => const SizedBox(height: 10),
        itemBuilder: (context, i) => _tableTile(_tables[i]),
      ),
    );
  }

  Widget _tableTile(TenantTable t) {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: BK.line),
      ),
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(10)),
            child: const Icon(Icons.qr_code_2, color: BK.accent),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t.label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
                const SizedBox(height: 2),
                Text(
                  t.isActive ? 'Aktif' : 'Nonaktif',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: t.isActive ? BK.live : BK.ink3,
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Lihat QR',
            onPressed: () => _showQr(t),
            icon: const Icon(Icons.qr_code, color: BK.accent),
          ),
          PopupMenuButton<String>(
            onSelected: (v) {
              switch (v) {
                case 'toggle':
                  _toggleActive(t);
                  break;
                case 'rotate':
                  _rotate(t);
                  break;
                case 'delete':
                  _delete(t);
                  break;
              }
            },
            itemBuilder: (_) => [
              PopupMenuItem(value: 'toggle', child: Text(t.isActive ? 'Nonaktifkan' : 'Aktifkan')),
              const PopupMenuItem(value: 'rotate', child: Text('Putar QR (token baru)')),
              const PopupMenuItem(value: 'delete', child: Text('Hapus meja')),
            ],
          ),
        ],
      ),
    );
  }
}
