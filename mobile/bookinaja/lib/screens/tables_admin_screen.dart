import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../config.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../repositories/tables_admin_repository.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'dinein_publish_screen.dart';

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

  // Buka layar master "Terima pesanan customer" (fnb_published) lalu segarkan
  // status saat kembali. Kontrol tayang TIDAK diduplikasi di layar meja.
  Future<void> _openPublishControl() async {
    await Navigator.of(context).push(adaptiveRoute(const DineInPublishScreen()));
    await _load();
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
    // Universal link: app terinstall → buka app; tak ada → fallback ke web
    // landing + self-order. Slug tenant dari sesi aktif. Fallback ke deep link
    // custom-scheme lama bila slug tak tersedia.
    final slug = context.read<AuthController>().workspace?.slug.trim() ?? '';
    final url = slug.isNotEmpty ? AppConfig.tableQrUrl(slug, t.qrToken) : t.deepLink;
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('QR ${t.label}'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
                child: QrImageView(
                  data: url,
                  version: QrVersions.auto,
                  size: 220,
                  gapless: false,
                ),
              ),
              const SizedBox(height: 14),
              const Text('Cetak & tempel QR ini di meja. Customer scan → buka menu (di app bila terpasang, atau langsung di web) → pesan tanpa antre di kasir.',
                  textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: BK.ink3, height: 1.4)),
              const SizedBox(height: 12),
              // Tautan untuk uji/bagikan (mis. tanpa printer / lewat chat).
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(10)),
                child: Row(children: [
                  Expanded(
                    child: Text(url,
                        maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11.5, color: BK.ink2)),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () async {
                      await Clipboard.setData(ClipboardData(text: url));
                      if (ctx.mounted) BkToast.success(ctx, 'Tautan meja disalin');
                    },
                    borderRadius: BorderRadius.circular(8),
                    child: const Padding(
                      padding: EdgeInsets.all(4),
                      child: Icon(Icons.copy_rounded, size: 18, color: BK.accent),
                    ),
                  ),
                ]),
              ),
            ],
          ),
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
        title: const Text('Meja & QR', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
      ),
      floatingActionButton: _tables.isEmpty
          ? null
          : FloatingActionButton.extended(
              onPressed: _addDialog,
              backgroundColor: BK.accent,
              icon: const Icon(Icons.add),
              label: const Text('Tambah meja'),
            ),
      body: Column(
        children: [
          if (!_loading && _error == null) _statusStrip(),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  // Status tayang (read-only) + link ke kontrol master "Terima pesanan customer".
  // Kontrol tayang tidak diduplikasi di sini agar tak membingungkan.
  Widget _statusStrip() {
    final on = _fnbPublished;
    return InkWell(
      onTap: _openPublishControl,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: on ? BK.liveSoft : BK.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: on ? BK.live.withValues(alpha: 0.4) : BK.line),
        ),
        child: Row(children: [
          Icon(on ? Icons.check_circle_rounded : Icons.info_outline, size: 18, color: on ? BK.live : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(on ? 'Menerima pesanan customer' : 'Belum menerima pesanan customer',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BK.ink)),
              const SizedBox(height: 1),
              Text(
                on
                    ? 'Customer bisa scan QR meja atau pesan dari app.'
                    : 'QR meja aktif setelah kamu nyalakan di "Terima pesanan customer".',
                style: const TextStyle(fontSize: 11.5, color: BK.ink3, height: 1.35),
              ),
            ]),
          ),
          Text(on ? 'Atur' : 'Aktifkan',
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: BK.accent)),
          const Icon(Icons.chevron_right, size: 18, color: BK.accent),
        ]),
      ),
    );
  }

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
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.table_restaurant_outlined, size: 48, color: BK.ink3),
              const SizedBox(height: 12),
              const Text('Belum ada meja', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
              const SizedBox(height: 6),
              const Text('Tiap meja punya QR sendiri. Customer scan QR di meja untuk pesan tanpa antre di kasir.',
                  textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: BK.ink3, height: 1.4)),
              const SizedBox(height: 18),
              FilledButton.icon(
                onPressed: _addDialog,
                style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12)),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Tambah meja pertama'),
              ),
            ],
          ),
        ),
      );
    }
    final active = _tables.where((t) => t.isActive).length;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
        itemCount: _tables.length + 1,
        separatorBuilder: (context, index) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          if (i == 0) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 2, left: 2),
              child: Text('${_tables.length} meja · $active aktif',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: BK.ink3)),
            );
          }
          return _tableTile(_tables[i - 1]);
        },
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
