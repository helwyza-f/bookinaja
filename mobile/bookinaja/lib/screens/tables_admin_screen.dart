import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import '../config.dart';
import '../theme.dart';
import '../repositories/tables_admin_repository.dart';
import '../state/auth_controller.dart';
import '../utils/catalog_labels.dart';
import '../ui/toast.dart';
import '../utils/table_qr_poster.dart';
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

  /// Rapikan input label: buang spasi & prefix "Meja " di depan. UI (poster,
  /// kasir, customer) sudah menambahkan "Meja " otomatis, jadi label cukup
  /// nomor/kode — mencegah tampil ganda "Meja Meja 1".
  String _normalizeTableLabel(String raw) =>
      raw.trim().replaceFirst(RegExp(r'^meja\s+', caseSensitive: false), '').trim();

  Future<void> _addDialog() async {
    final raw = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _TableFormSheet(spot: _spot, spotCap: _spotCap),
    );
    if (raw == null) return;
    final label = _normalizeTableLabel(raw);
    if (label.isEmpty) return;
    try {
      final t = await _repo.create(label);
      if (!mounted) return;
      setState(() => _tables = [..._tables, t]);
      BkToast.success(context, 'Meja $label ditambahkan');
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

  /// Render QR meja jadi poster PNG ber-branding Bookinaja lalu buka share
  /// sheet OS — dari sana user bisa Simpan ke Galeri/Files atau langsung Cetak.
  Future<void> _downloadQr(TenantTable t) async {
    final tenantName = context.read<AuthController>().workspace?.name ?? '';
    final url = AppConfig.tableQrUrl(t.qrToken);
    try {
      final bytes = await buildTableQrPoster(url: url, tableLabel: t.label, tenantName: tenantName);
      final dir = await getTemporaryDirectory();
      final safe = t.label.trim().isEmpty
          ? t.id
          : t.label.trim().replaceAll(RegExp(r'[^A-Za-z0-9_-]+'), '-');
      final file = File('${dir.path}/qr-meja-$safe.png');
      await file.writeAsBytes(bytes, flush: true);
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'image/png')],
          subject: 'QR $_spotCap ${t.label}',
          text: 'QR $_board — ${t.label}',
        ),
      );
    } catch (e) {
      if (mounted) {
        BkToast.error(context, 'Gagal menyiapkan QR', subtitle: '$e'.replaceFirst('Exception: ', ''));
      }
    }
  }

  bool _exportingAll = false;

  /// Susun semua QR meja jadi satu PDF (satu poster ber-branding per halaman)
  /// lalu buka share sheet — praktis untuk cetak massal saat setup.
  Future<void> _downloadAllQr() async {
    if (_tables.isEmpty || _exportingAll) return;
    setState(() => _exportingAll = true);
    final tenantName = context.read<AuthController>().workspace?.name ?? '';
    try {
      final entries = [
        for (final t in _tables)
          TableQrEntry(url: AppConfig.tableQrUrl(t.qrToken), tableLabel: t.label),
      ];
      final bytes = await buildTablesQrPdf(tables: entries, tenantName: tenantName);
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/qr-meja-semua.pdf');
      await file.writeAsBytes(bytes, flush: true);
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'application/pdf')],
          subject: 'QR $_spotCap — ${_tables.length} $_spot',
          text: 'Kumpulan QR $_board',
        ),
      );
    } catch (e) {
      if (mounted) {
        BkToast.error(context, 'Gagal menyiapkan PDF', subtitle: '$e'.replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _exportingAll = false);
    }
  }

  void _showQr(TenantTable t) {
    // Universal link (apex): app terinstall → buka app; tak ada → web
    // /table/<token> → redirect ke landing tenant + konteks meja. Token
    // me-resolve tenant di server, jadi tak perlu slug.
    final url = AppConfig.tableQrUrl(t.qrToken);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('QR $_spotCap ${t.label}'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(BK.rSm)),
                child: QrImageView(
                  data: url,
                  version: QrVersions.auto,
                  size: 220,
                  gapless: false,
                ),
              ),
              const SizedBox(height: 14),
              Text('Cetak & tempel QR ini di $_spot. Customer scan → buka katalog (di app bila terpasang, atau langsung di web) → pesan tanpa antre di kasir.',
                  textAlign: TextAlign.center, style: BKText.captionN.copyWith(height: 1.4)),
              const SizedBox(height: 12),
              // Tautan untuk uji/bagikan (mis. tanpa printer / lewat chat).
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
                child: Row(children: [
                  Expanded(
                    child: Text(url,
                        maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: BKText.hintN.copyWith(color: BK.ink2)),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () async {
                      await Clipboard.setData(ClipboardData(text: url));
                      if (ctx.mounted) BkToast.success(ctx, 'Tautan meja disalin');
                    },
                    borderRadius: BorderRadius.circular(BK.r8),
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
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () {
              Navigator.pop(ctx);
              _downloadQr(t);
            },
            icon: const Icon(Icons.download_rounded, size: 18),
            label: const Text('Unduh QR', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
  }

  // Istilah titik self-order adaptif (meja utk F&B, titik utk non-F&B seating).
  String get _spot => selfOrderSpot(context.read<AuthController>().businessCategory);
  String get _spotCap => selfOrderSpotCap(context.read<AuthController>().businessCategory);
  String get _board => selfOrderBoardLabel(context.read<AuthController>().businessCategory);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        foregroundColor: BK.ink,
        elevation: 0,
        title: Text('$_spotCap & QR', style: BKText.title),
        actions: [
          if (_tables.isNotEmpty)
            _exportingAll
                ? const Padding(
                    padding: EdgeInsets.only(right: 16),
                    child: Center(
                      child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent)),
                    ),
                  )
                : IconButton(
                    tooltip: 'Unduh semua QR (PDF)',
                    icon: const Icon(Icons.download_for_offline_outlined),
                    onPressed: _downloadAllQr,
                  ),
        ],
      ),
      floatingActionButton: _tables.isEmpty
          ? null
          : FloatingActionButton.extended(
              onPressed: _addDialog,
              backgroundColor: BK.accent,
              icon: const Icon(Icons.add),
              label: Text('Tambah $_spot'),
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
    final hasTables = _tables.isNotEmpty;
    // Belum aktif = peringatan (amber), bukan info kalem — QR yang dicetak tak
    // berfungsi sampai "Terima pesanan customer" dinyalakan.
    final tint = on ? BK.liveSoft : BK.pendSoft;
    final edge = on ? BK.live : BK.pend;
    final title = on
        ? 'Menerima pesanan customer'
        : (hasTables ? 'QR $_spot belum berfungsi' : 'Belum menerima pesanan customer');
    final sub = on
        ? 'Customer bisa scan QR $_spot atau pesan dari app.'
        : (hasTables
            ? 'QR sudah dibuat, tapi customer yang scan akan lihat "belum menerima pesanan". Nyalakan "Terima pesanan customer" agar QR aktif.'
            : 'QR $_spot baru aktif setelah kamu nyalakan "Terima pesanan customer".');
    return InkWell(
      onTap: _openPublishControl,
      borderRadius: BorderRadius.circular(BK.r14),
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: tint,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: edge.withValues(alpha: 0.45)),
        ),
        child: Row(children: [
          Icon(on ? Icons.check_circle_rounded : Icons.warning_amber_rounded, size: 20, color: edge),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 1),
              Text(sub, style: BKText.hintN.copyWith(height: 1.35)),
            ]),
          ),
          const SizedBox(width: 8),
          Text(on ? 'Atur' : 'Aktifkan',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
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
              Text('Belum ada $_spot', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text('Tiap $_spot punya QR sendiri. Customer scan QR di $_spot untuk pesan tanpa antre di kasir.',
                  textAlign: TextAlign.center, style: BKText.bodySmN.copyWith(height: 1.4)),
              const SizedBox(height: 18),
              FilledButton.icon(
                onPressed: _addDialog,
                style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12)),
                icon: const Icon(Icons.add, size: 18),
                label: Text('Tambah $_spot pertama'),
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
              child: Text('${_tables.length} $_spot · $active aktif',
                  style: BKText.caption.copyWith(fontWeight: FontWeight.w700)),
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
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
            child: const Icon(Icons.qr_code_2, color: BK.accent),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('$_spotCap ${t.label}', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text(
                  t.isActive ? 'Aktif' : 'Nonaktif',
                  style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: t.isActive ? BK.live : BK.ink3),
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
              PopupMenuItem(value: 'delete', child: Text('Hapus $_spot')),
            ],
          ),
        ],
      ),
    );
  }
}

/// Sheet tambah meja — pengganti dialog modal. Mengembalikan nomor/kode meja
/// mentah (di-normalisasi pemanggil) atau null bila batal.
class _TableFormSheet extends StatefulWidget {
  const _TableFormSheet({required this.spot, required this.spotCap});
  final String spot;
  final String spotCap;
  @override
  State<_TableFormSheet> createState() => _TableFormSheetState();
}

class _TableFormSheetState extends State<_TableFormSheet> {
  final _ctrl = TextEditingController();

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    final v = _ctrl.text.trim();
    if (v.isEmpty) return;
    Navigator.of(context).pop(v);
  }

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Container(
        decoration: const BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        ),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 12, 8, 8),
              child: Row(children: [
                Expanded(child: Text('Tambah ${widget.spot}', style: BKText.t17)),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded, color: BK.ink3),
                ),
              ]),
            ),
            const Divider(height: 1, color: BK.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Nomor / kode ${widget.spot}', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                const SizedBox(height: 8),
                TextField(
                  controller: _ctrl,
                  autofocus: true,
                  textInputAction: TextInputAction.done,
                  textCapitalization: TextCapitalization.characters,
                  decoration: InputDecoration(
                    hintText: 'mis. 1, A2, VIP',
                    filled: true,
                    fillColor: BK.card,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(11),
                      borderSide: const BorderSide(color: BK.line),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(11),
                      borderSide: const BorderSide(color: BK.line),
                    ),
                  ),
                  onSubmitted: (_) => _submit(),
                ),
                const SizedBox(height: 8),
                Text('Ditampilkan sebagai "${widget.spotCap} 1" ke pelanggan.',
                    style: BKText.hintN),
                const SizedBox(height: 18),
                Row(children: [
                  Expanded(
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.ink,
                        side: const BorderSide(color: BK.line),
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r10)),
                      ),
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Batal', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r10)),
                      ),
                      onPressed: _submit,
                      child: const Text('Tambah', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ]),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}
