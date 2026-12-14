import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../config.dart';
import '../theme.dart';
import '../repositories/tables_admin_repository.dart';
import '../state/auth_controller.dart';
import '../utils/catalog_labels.dart';
import '../ui/toast.dart';
import '../utils/table_qr_poster.dart';
import '../widgets/adaptive_page.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/branded_qr.dart';
import '../ui/responsive.dart';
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
  late final TablesAdminRepository _repo = context
      .read<TablesAdminRepository>();

  bool _loading = true;
  String? _error;
  List<TenantTable> _tables = const [];
  bool _fnbPublished = false;

  // Mode pilih banyak (bulk): tahan lama kartu / tombol "Pilih".
  bool _selectMode = false;
  final Set<String> _selected = {};
  bool _bulkBusy = false;

  void _enterSelect([String? id]) => setState(() {
        _selectMode = true;
        if (id != null) _selected.add(id);
      });

  void _exitSelect() => setState(() {
        _selectMode = false;
        _selected.clear();
      });

  void _toggleSelect(String id) => setState(() {
        if (!_selected.remove(id)) _selected.add(id);
      });

  List<TenantTable> get _selectedTables => [for (final t in _tables) if (_selected.contains(t.id)) t];

  /// Jalankan aksi untuk tiap meja terpilih (berurutan), lalu muat ulang.
  Future<void> _bulk(String verb, Future<void> Function(TenantTable t) run) async {
    final items = _selectedTables;
    if (items.isEmpty) return;
    setState(() => _bulkBusy = true);
    var fail = 0;
    for (final t in items) {
      try {
        await run(t);
      } catch (_) {
        fail++;
      }
    }
    if (!mounted) return;
    setState(() => _bulkBusy = false);
    _exitSelect();
    await _load();
    if (!mounted) return;
    final ok = items.length - fail;
    if (fail == 0) {
      BkToast.success(context, '$ok $_spot $verb');
    } else {
      BkToast.error(context, '$ok berhasil, $fail gagal $verb');
    }
  }

  Future<void> _bulkSetActive(bool active) =>
      _bulk(active ? 'diaktifkan' : 'dinonaktifkan', (t) async {
        if (t.isActive == active) return;
        await _repo.update(t.id, label: t.label, isActive: active);
      });

  Future<void> _bulkRotate() async {
    final n = _selected.length;
    final ok = await _confirm(
      'Putar QR $n $_spot?',
      'QR lama berhenti bekerja. Cetak & tempel QR baru di tiap $_spot.',
    );
    if (ok) await _bulk('dapat QR baru', (t) => _repo.rotateToken(t.id));
  }

  Future<void> _bulkDelete() async {
    final n = _selected.length;
    final ok = await _confirm('Hapus $n $_spot?', 'Tindakan ini tidak bisa dibatalkan.');
    if (ok) await _bulk('dihapus', (t) => _repo.delete(t.id));
  }

  Widget _bulkBar() {
    final n = _selected.length;
    Widget action(IconData icon, String label, VoidCallback onTap, {bool danger = false}) => Expanded(
          child: TextButton(
            onPressed: n == 0 || _bulkBusy ? null : onTap,
            style: TextButton.styleFrom(foregroundColor: danger ? BK.crit : BK.ink),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(icon, size: 22),
              const SizedBox(height: 2),
              Text(label, style: BKText.small.copyWith(fontWeight: FontWeight.w600)),
            ]),
          ),
        );
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: BK.s2, vertical: BK.s2),
        decoration: const BoxDecoration(
          color: BK.card,
          border: Border(top: BorderSide(color: BK.line)),
        ),
        child: _bulkBusy
            ? const SizedBox(height: 48, child: Center(child: CircularProgressIndicator()))
            : Row(children: [
                action(Icons.toggle_on_outlined, 'Aktifkan', () => _bulkSetActive(true)),
                action(Icons.toggle_off_outlined, 'Nonaktifkan', () => _bulkSetActive(false)),
                action(Icons.qr_code_2_rounded, 'Putar QR', _bulkRotate),
                action(Icons.delete_outline_rounded, 'Hapus', _bulkDelete, danger: true),
              ]),
      ),
    );
  }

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
        // best-effort - jangan gagalkan seluruh layar bila status tak terbaca.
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
  /// nomor/kode - mencegah tampil ganda "Meja Meja 1".
  /// "Meja 5" (awalan bawaan + angka) disimpan sebagai "5" (format lama);
  /// awalan lain ("VIP 1", "Teras 3") disimpan utuh.
  String _normalizeTableLabel(String raw) {
    final name = raw.trim();
    final m = RegExp('^${RegExp.escape(_spotCap)}\\s+(\\d+)\$', caseSensitive: false).firstMatch(name);
    return m != null ? m.group(1)! : name;
  }

  Future<void> _addDialog() async {
    // HP → sheet bawah; tablet → dialog tengah (tak tertutup keyboard).
    final labels = await showAdaptiveSheet<List<String>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.bg,
      builder: (_) => _TableFormSheet(
        spot: _spot,
        spotCap: _spotCap,
        existing: {for (final t in _tables) t.label.toLowerCase()},
      ),
    );
    if (labels == null || labels.isEmpty) return;
    final added = <TenantTable>[];
    String? failed;
    for (final raw in labels) {
      final label = _normalizeTableLabel(raw);
      if (label.isEmpty) continue;
      try {
        added.add(await _repo.create(label));
      } catch (e) {
        failed = '$e'.replaceFirst('Exception: ', '');
        break;
      }
    }
    if (!mounted) return;
    setState(() => _tables = [..._tables, ...added]);
    if (added.isNotEmpty) {
      BkToast.success(
        context,
        added.length == 1
            ? '${formatTableLabel(added.first.label, defaultPrefix: _spotCap)} ditambahkan'
            : '${added.length} $_spot ditambahkan',
      );
    }
    if (failed != null) BkToast.error(context, 'Sebagian gagal ditambah', subtitle: failed);
  }

  Future<void> _toggleActive(TenantTable t) async {
    try {
      final updated = await _repo.update(
        t.id,
        label: t.label,
        isActive: !t.isActive,
      );
      if (!mounted) return;
      setState(
        () => _tables = [for (final x in _tables) x.id == t.id ? updated : x],
      );
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui meja', subtitle: '$e');
    }
  }

  Future<void> _rotate(TenantTable t) async {
    final ok = await _confirm(
      'Putar QR meja "${t.label}"?',
      'QR lama akan berhenti bekerja. Cetak & tempel QR baru di meja.',
    );
    if (!ok) return;
    try {
      final updated = await _repo.rotateToken(t.id);
      if (!mounted) return;
      setState(
        () => _tables = [for (final x in _tables) x.id == t.id ? updated : x],
      );
      BkToast.success(context, 'QR baru dibuat');
      _showQr(updated);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memutar QR', subtitle: '$e');
    }
  }

  Future<void> _delete(TenantTable t) async {
    final ok = await _confirm(
      'Hapus meja "${t.label}"?',
      'Tindakan ini tidak bisa dibatalkan.',
    );
    if (!ok) return;
    try {
      await _repo.delete(t.id);
      if (!mounted) return;
      setState(
        () => _tables = [
          for (final x in _tables)
            if (x.id != t.id) x,
        ],
      );
      BkToast.success(context, 'Meja dihapus');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menghapus meja', subtitle: '$e');
    }
  }

  // Buka layar master "Terima pesanan customer" (fnb_published) lalu segarkan
  // status saat kembali. Kontrol tayang TIDAK diduplikasi di layar meja.
  Future<void> _openPublishControl() async {
    await Navigator.of(
      context,
    ).push(adaptiveRoute(const DineInPublishScreen()));
    await _load();
  }

  Future<bool> _confirm(String title, String body) async {
    final res = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Batal'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Lanjut'),
          ),
        ],
      ),
    );
    return res == true;
  }

  /// Render QR meja jadi poster PNG ber-branding Bookinaja lalu buka share
  /// sheet OS - dari sana user bisa Simpan ke Galeri/Files atau langsung Cetak.
  Future<void> _downloadQr(TenantTable t) async {
    final tenantName = context.read<AuthController>().workspace?.name ?? '';
    final url = AppConfig.tableQrUrl(t.qrToken);
    try {
      final bytes = await buildTableQrPoster(
        url: url,
        tableLabel: formatTableLabel(t.label, defaultPrefix: _spotCap),
        tenantName: tenantName,
      );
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
          subject: 'QR ${formatTableLabel(t.label, defaultPrefix: _spotCap)}',
          text: 'QR $_board: ${t.label}',
        ),
      );
    } catch (e) {
      if (mounted) {
        BkToast.error(
          context,
          'Gagal menyiapkan QR',
          subtitle: '$e'.replaceFirst('Exception: ', ''),
        );
      }
    }
  }

  bool _exportingAll = false;

  /// Susun semua QR meja jadi satu PDF (satu poster ber-branding per halaman)
  /// lalu buka share sheet - praktis untuk cetak massal saat setup.
  Future<void> _downloadAllQr() async {
    if (_tables.isEmpty || _exportingAll) return;
    setState(() => _exportingAll = true);
    final tenantName = context.read<AuthController>().workspace?.name ?? '';
    try {
      final entries = [
        for (final t in _tables)
          TableQrEntry(
            url: AppConfig.tableQrUrl(t.qrToken),
            tableLabel: formatTableLabel(t.label, defaultPrefix: _spotCap),
          ),
      ];
      final bytes = await buildTablesQrPdf(
        tables: entries,
        tenantName: tenantName,
      );
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/qr-meja-semua.pdf');
      await file.writeAsBytes(bytes, flush: true);
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'application/pdf')],
          subject: 'QR $_spotCap: ${_tables.length} $_spot',
          text: 'Kumpulan QR $_board',
        ),
      );
    } catch (e) {
      if (mounted) {
        BkToast.error(
          context,
          'Gagal menyiapkan PDF',
          subtitle: '$e'.replaceFirst('Exception: ', ''),
        );
      }
    } finally {
      if (mounted) setState(() => _exportingAll = false);
    }
  }

  void _showQr(TenantTable t) {
    // Kamera HP membuka menu web. Token di-resolve ke tenant di server.
    final url = AppConfig.tableQrUrl(t.qrToken);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('QR ${formatTableLabel(t.label, defaultPrefix: _spotCap)}'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: BrandedQr(data: url, size: 220, wordmark: true),
              ),
              const SizedBox(height: 14),
              Text(
                'Cetak & tempel QR ini di $_spot. Pelanggan memindai dengan kamera HP untuk membuka menu di browser.',
                textAlign: TextAlign.center,
                style: BKText.captionN.copyWith(height: 1.4),
              ),
              const SizedBox(height: 12),
              // Tautan untuk uji/bagikan (mis. tanpa printer / lewat chat).
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(BK.r10),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        url,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.hintN.copyWith(color: BK.ink2),
                      ),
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
                        child: Icon(
                          Icons.copy_rounded,
                          size: 18,
                          color: BK.accent,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Tutup'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () {
              Navigator.pop(ctx);
              _downloadQr(t);
            },
            icon: const Icon(Icons.download_rounded, size: 18),
            label: const Text(
              'Unduh QR',
              style: TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
  }

  // Istilah titik self-order adaptif (meja utk F&B, titik utk non-F&B seating).
  String get _spot =>
      selfOrderSpot(context.read<AuthController>().businessCategory);
  String get _spotCap =>
      selfOrderSpotCap(context.read<AuthController>().businessCategory);
  String get _board =>
      selfOrderBoardLabel(context.read<AuthController>().businessCategory);

  @override
  Widget build(BuildContext context) {
    return PopScope(
      // Back saat mode pilih → keluar mode pilih dulu.
      canPop: !_selectMode,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && !_bulkBusy) _exitSelect();
      },
      child: Scaffold(
      backgroundColor: BK.bg,
      appBar: _selectMode
          ? AppBar(
              backgroundColor: BK.bg,
              foregroundColor: BK.ink,
              elevation: 0,
              leading: IconButton(icon: const Icon(Icons.close), onPressed: _bulkBusy ? null : _exitSelect),
              title: Text('${_selected.length} dipilih', style: BKText.title),
              actions: [
                TextButton(
                  onPressed: _bulkBusy
                      ? null
                      : () => setState(() {
                            if (_selected.length == _tables.length) {
                              _selected.clear();
                            } else {
                              _selected
                                ..clear()
                                ..addAll(_tables.map((t) => t.id));
                            }
                          }),
                  child: Text(_selected.length == _tables.length ? 'Batal semua' : 'Pilih semua'),
                ),
              ],
            )
          : AppBar(
              backgroundColor: BK.bg,
              foregroundColor: BK.ink,
              elevation: 0,
              title: Text('$_spotCap & QR', style: BKText.title),
              actions: [
                if (_tables.isNotEmpty && !_loading)
                  TextButton(onPressed: () => _enterSelect(), child: const Text('Pilih')),
              ],
            ),
      bottomNavigationBar: _selectMode ? _bulkBar() : null,
      floatingActionButton: _selectMode || _tables.isEmpty || _loading
          ? null
          : FloatingActionButton.extended(
              onPressed: _addDialog,
              backgroundColor: BK.accent,
              foregroundColor: Colors.white,
              icon: const Icon(Icons.add),
              label: Text('Tambah $_spot'),
            ),
      body: _buildBody(),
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
              Text(_error!, textAlign: TextAlign.center, style: BKText.bodySmN),
              const SizedBox(height: 16),
              FilledButton(onPressed: _load, child: const Text('Coba lagi')),
            ],
          ),
        ),
      );
    }
    final active = _tables.where((t) => t.isActive).length;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(BK.s4, BK.s2, BK.s4, 96),
        children: [
          _setupCard(),
          const SizedBox(height: BK.s5),
          if (_tables.isEmpty)
            _emptyState()
          else ...[
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${_tables.length} $_spot · $active aktif'.toUpperCase(),
                    style: BKText.label,
                  ),
                ),
                TextButton.icon(
                  onPressed: _exportingAll ? null : _downloadAllQr,
                  icon: _exportingAll
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.picture_as_pdf_outlined, size: 18),
                  label: const Text('Unduh semua QR'),
                ),
              ],
            ),
            const SizedBox(height: BK.s2),
            LayoutBuilder(
              builder: (context, c) {
                final cols = c.maxWidth >= 720
                    ? 4
                    : c.maxWidth >= 480
                    ? 3
                    : 2;
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: _tables.length,
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: cols,
                    mainAxisSpacing: BK.s3,
                    crossAxisSpacing: BK.s3,
                    childAspectRatio: 0.78,
                  ),
                  itemBuilder: (_, i) => _tableCard(_tables[i]),
                );
              },
            ),
          ],
        ],
      ),
    );
  }

  /// Panduan setup 3 langkah - menggantikan banner peringatan. Langkah selesai
  /// dicentang; langkah berikutnya punya tombol aksinya sendiri.
  Widget _setupCard() {
    final s1 = _tables.isNotEmpty;
    final s3 = _fnbPublished;
    final done = (s1 ? 1 : 0) + (s1 ? 1 : 0) + (s3 ? 1 : 0);
    if (s1 && s3) {
      return Container(
        padding: const EdgeInsets.all(BK.s4),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: BK.heroGradient,
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(BK.r16),
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: BK.onImageSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: const Icon(
                Icons.qr_code_scanner_rounded,
                color: Colors.white,
              ),
            ),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '$_board aktif',
                    style: BKText.titleSm.copyWith(color: Colors.white),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Customer scan QR di $_spot → pesan langsung, tanpa antre di kasir.',
                    style: BKText.hint.copyWith(color: Colors.white70),
                  ),
                ],
              ),
            ),
            TextButton(
              onPressed: _openPublishControl,
              style: TextButton.styleFrom(foregroundColor: Colors.white),
              child: const Text('Atur'),
            ),
          ],
        ),
      );
    }
    return Container(
      padding: const EdgeInsets.all(BK.s4),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text('Siapkan $_board', style: BKText.titleSm)),
              Text('$done/3', style: BKText.bodyMd.copyWith(color: BK.accent)),
            ],
          ),
          const SizedBox(height: BK.s2),
          ClipRRect(
            borderRadius: BorderRadius.circular(BK.rPill),
            child: LinearProgressIndicator(
              value: done / 3,
              minHeight: 6,
              backgroundColor: BK.card2,
              color: BK.accent,
            ),
          ),
          const SizedBox(height: BK.s3),
          _step(
            1,
            'Tambah $_spot',
            'Buat semua $_spot sekaligus, mis. 1–10.',
            s1,
            s1 ? null : ('Tambah', _addDialog),
          ),
          _step(
            2,
            'Cetak & tempel QR',
            'Satu QR per $_spot, unduh semua jadi satu PDF.',
            s1,
            s1 ? ('Unduh PDF', _downloadAllQr) : null,
          ),
          _step(
            3,
            'Nyalakan terima pesanan',
            'QR baru berfungsi setelah ini aktif.',
            s3,
            s3 ? null : ('Aktifkan', _openPublishControl),
            last: true,
          ),
        ],
      ),
    );
  }

  Widget _step(
    int n,
    String title,
    String sub,
    bool done,
    (String, VoidCallback)? action, {
    bool last = false,
  }) {
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : BK.s3),
      child: Row(
        children: [
          Container(
            width: 26,
            height: 26,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: done ? BK.live : BK.card2,
              shape: BoxShape.circle,
            ),
            child: done
                ? const Icon(Icons.check_rounded, size: 16, color: Colors.white)
                : Text('$n', style: BKText.small.copyWith(color: BK.ink2)),
          ),
          const SizedBox(width: BK.s3),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: BKText.bodyMd.copyWith(
                    color: done ? BK.ink3 : BK.ink,
                    decoration: done ? TextDecoration.lineThrough : null,
                  ),
                ),
                Text(sub, style: BKText.hintN),
              ],
            ),
          ),
          if (action != null)
            FilledButton.tonal(
              onPressed: action.$2,
              style: FilledButton.styleFrom(
                backgroundColor: BK.accentSoft,
                foregroundColor: BK.accent,
                visualDensity: VisualDensity.compact,
                padding: const EdgeInsets.symmetric(horizontal: BK.s3),
              ),
              child: Text(
                action.$1,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
        ],
      ),
    );
  }

  Widget _emptyState() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: BK.s5, vertical: BK.s6),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        children: [
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(
              color: BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.r20),
            ),
            child: const Icon(
              Icons.table_restaurant_outlined,
              size: 32,
              color: BK.accent,
            ),
          ),
          const SizedBox(height: BK.s3),
          Text('Belum ada $_spot', style: BKText.titleSm),
          const SizedBox(height: BK.s1),
          Text(
            'Tiap $_spot punya QR sendiri. Customer scan QR di $_spot untuk pesan tanpa antre di kasir.',
            textAlign: TextAlign.center,
            style: BKText.bodySmN.copyWith(height: 1.4),
          ),
          const SizedBox(height: BK.s4),
          FilledButton.icon(
            onPressed: _addDialog,
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
            ),
            icon: const Icon(Icons.add, size: 18),
            label: Text('Tambah $_spot'),
          ),
        ],
      ),
    );
  }

  /// Kartu meja: QR langsung terlihat (tap → perbesar/unduh), status & menu.
  Widget _tableCard(TenantTable t) {
    return Material(
      color: BK.card,
      borderRadius: BorderRadius.circular(BK.r16),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r16),
        onTap: () => _selectMode ? _toggleSelect(t.id) : _showQr(t),
        onLongPress: _selectMode ? null : () => _enterSelect(t.id),
        child: Container(
          padding: const EdgeInsets.fromLTRB(BK.s3, BK.s3, BK.s1, BK.s3),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.r16),
            color: _selected.contains(t.id) ? BK.accent.withValues(alpha: 0.06) : null,
            border: Border.all(
              color: _selected.contains(t.id) ? BK.accent : BK.line,
              width: _selected.contains(t.id) ? 2 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: BK.s2),
                  child: Center(
                    child: Opacity(
                      opacity: t.isActive ? 1 : 0.3,
                      child: BrandedQr(data: AppConfig.tableQrUrl(t.qrToken)),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: BK.s2),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          formatTableLabel(t.label, defaultPrefix: _spotCap),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.bodyMd,
                        ),
                        Text(
                          t.isActive ? 'Aktif' : 'Nonaktif',
                          style: BKText.hint.copyWith(
                            color: t.isActive ? BK.live : BK.ink3,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_selectMode)
                    Padding(
                      padding: const EdgeInsets.all(10),
                      child: Icon(
                        _selected.contains(t.id) ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                        size: 22,
                        color: _selected.contains(t.id) ? BK.accent : BK.ink3,
                      ),
                    )
                  else
                  PopupMenuButton<String>(
                    icon: const Icon(Icons.more_vert, size: 20, color: BK.ink3),
                    onSelected: (v) {
                      switch (v) {
                        case 'download':
                          _downloadQr(t);
                        case 'toggle':
                          _toggleActive(t);
                        case 'rotate':
                          _rotate(t);
                        case 'delete':
                          _delete(t);
                      }
                    },
                    itemBuilder: (_) => [
                      const PopupMenuItem(
                        value: 'download',
                        child: Text('Unduh QR'),
                      ),
                      PopupMenuItem(
                        value: 'toggle',
                        child: Text(t.isActive ? 'Nonaktifkan' : 'Aktifkan'),
                      ),
                      const PopupMenuItem(
                        value: 'rotate',
                        child: Text('Putar QR (token baru)'),
                      ),
                      PopupMenuItem(
                        value: 'delete',
                        child: Text(
                          'Hapus $_spot',
                          style: const TextStyle(color: BK.crit),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Sheet tambah meja: mode "Satu" (nomor/kode) atau "Sekaligus" (rentang
/// nomor, mis. 1–10). Mengembalikan daftar label mentah, atau null bila batal.
/// Nomor yang sudah ada dilewati otomatis.
class _TableFormSheet extends StatefulWidget {
  const _TableFormSheet({
    required this.spot,
    required this.spotCap,
    required this.existing,
  });
  final String spot;
  final String spotCap;
  final Set<String> existing;
  @override
  State<_TableFormSheet> createState() => _TableFormSheetState();
}

class _TableFormSheetState extends State<_TableFormSheet> {
  bool _bulk = true;
  final _single = TextEditingController();
  late final _prefix = TextEditingController(text: widget.spotCap);
  final _from = TextEditingController(text: '1');
  final _to = TextEditingController(text: '10');

  @override
  void initState() {
    super.initState();
    _resetRange();
    _bulk = widget.existing.isEmpty;
  }

  String get _prefixText => _prefix.text.trim().isEmpty ? widget.spotCap : _prefix.text.trim();

  /// Label yang sudah ada, dalam bentuk tampil ("Meja 5", "VIP 1"), huruf kecil.
  Set<String> get _taken => {
        for (final l in widget.existing) formatTableLabel(l, defaultPrefix: widget.spotCap).toLowerCase(),
      };

  /// Lanjutkan dari nomor terbesar dgn awalan yg sama.
  void _resetRange() {
    final start = '${_prefixText.toLowerCase()} ';
    var max = 0;
    for (final l in _taken) {
      if (!l.startsWith(start)) continue;
      final n = int.tryParse(l.substring(start.length));
      if (n != null && n > max) max = n;
    }
    _from.text = '${max + 1}';
    _to.text = '${max + 10}';
  }

  @override
  void dispose() {
    _single.dispose();
    _prefix.dispose();
    _from.dispose();
    _to.dispose();
    super.dispose();
  }

  List<String> get _bulkLabels {
    final a = int.tryParse(_from.text.trim());
    final b = int.tryParse(_to.text.trim());
    if (a == null || b == null || a < 1 || b < a || b - a >= 100) return const [];
    final taken = _taken;
    return [
      for (int i = a; i <= b; i++)
        if (!taken.contains('${_prefixText.toLowerCase()} $i')) '$_prefixText $i',
    ];
  }

  void _submit() {
    if (_bulk) {
      final l = _bulkLabels;
      if (l.isNotEmpty) Navigator.of(context).pop(l);
    } else {
      final v = _single.text.trim();
      if (v.isNotEmpty) Navigator.of(context).pop([v]);
    }
  }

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

  Widget _seg(String label, bool on, VoidCallback tap) => Expanded(
    child: GestureDetector(
      onTap: tap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 9),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: on ? BK.card : Colors.transparent,
          borderRadius: BorderRadius.circular(BK.r10),
          boxShadow: on ? BK.elev1 : null,
        ),
        child: Text(
          label,
          style: BKText.bodyMd.copyWith(color: on ? BK.ink : BK.ink3),
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    // Di dialog (tablet) inset keyboard sudah ditangani Dialog - jangan dobel.
    final bottom = isTabletDevice(context)
        ? 0.0
        : MediaQuery.of(context).viewInsets.bottom;
    final bulkCount = _bulkLabels.length;
    final canSubmit = _bulk ? bulkCount > 0 : _single.text.trim().isNotEmpty;
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Container(
        decoration: const BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22)),
        ),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(BK.s4, BK.s2, BK.s4, BK.s4),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (!isTabletDevice(context))
                    Center(
                      child: Container(
                        width: 40,
                        height: 4,
                        margin: const EdgeInsets.only(bottom: BK.s3),
                        decoration: BoxDecoration(
                          color: BK.line,
                          borderRadius: BorderRadius.circular(BK.r2),
                        ),
                      ),
                    )
                  else
                    const SizedBox(height: BK.s3),
                  Text('Tambah ${widget.spot}', style: BKText.t17),
                  const SizedBox(height: BK.s3),
                  Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: BK.card2,
                      borderRadius: BorderRadius.circular(BK.rSm),
                    ),
                    child: Row(
                      children: [
                        _seg(
                          'Sekaligus',
                          _bulk,
                          () => setState(() => _bulk = true),
                        ),
                        _seg(
                          'Satu ${widget.spot}',
                          !_bulk,
                          () => setState(() => _bulk = false),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: BK.s4),
                  if (_bulk) ...[
                    Text('AWALAN NAMA', style: BKText.label),
                    const SizedBox(height: BK.s2),
                    TextField(
                      controller: _prefix,
                      maxLength: 40,
                      textCapitalization: TextCapitalization.words,
                      decoration: _dec(widget.spotCap).copyWith(counterText: ''),
                      onChanged: (_) => setState(_resetRange),
                    ),
                    const SizedBox(height: BK.s3),
                    Text(
                      'NOMOR ${widget.spot.toUpperCase()}',
                      style: BKText.label,
                    ),
                    const SizedBox(height: BK.s2),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _from,
                            keyboardType: TextInputType.number,
                            inputFormatters: [
                              FilteringTextInputFormatter.digitsOnly,
                            ],
                            decoration: _dec('Dari'),
                            onChanged: (_) => setState(() {}),
                          ),
                        ),
                        const Padding(
                          padding: EdgeInsets.symmetric(horizontal: BK.s3),
                          child: Text('sampai', style: BKText.bodySm),
                        ),
                        Expanded(
                          child: TextField(
                            controller: _to,
                            keyboardType: TextInputType.number,
                            inputFormatters: [
                              FilteringTextInputFormatter.digitsOnly,
                            ],
                            decoration: _dec('Sampai'),
                            onChanged: (_) => setState(() {}),
                            onSubmitted: (_) => _submit(),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: BK.s2),
                    Text(
                      bulkCount == 0
                          ? 'Isi rentang yang valid (maks. 100 ${widget.spot} sekali tambah).'
                          : 'Akan dibuat $bulkCount ${widget.spot}: ${_bulkLabels.first}${bulkCount > 1 ? ' – ${_bulkLabels.last}' : ''}. Yang sudah ada dilewati.',
                      style: BKText.hintN,
                    ),
                  ] else ...[
                    Text(
                      'NOMOR / KODE ${widget.spot.toUpperCase()}',
                      style: BKText.label,
                    ),
                    const SizedBox(height: BK.s2),
                    TextField(
                      controller: _single,
                      autofocus: true,
                      textInputAction: TextInputAction.done,
                      textCapitalization: TextCapitalization.characters,
                      decoration: _dec('mis. 1, A2, VIP'),
                      onChanged: (_) => setState(() {}),
                      onSubmitted: (_) => _submit(),
                    ),
                    const SizedBox(height: BK.s2),
                    Text(
                      'Ditampilkan sebagai "${widget.spotCap} 1" ke pelanggan.',
                      style: BKText.hintN,
                    ),
                  ],
                  const SizedBox(height: BK.s4),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(BK.rSm),
                      ),
                    ),
                    onPressed: canSubmit ? _submit : null,
                    child: Text(
                      _bulk && bulkCount > 0
                          ? 'Tambah $bulkCount ${widget.spot}'
                          : 'Tambah',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
