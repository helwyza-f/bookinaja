import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/fnb_item.dart';
import '../../repositories/dinein_repository.dart';
import '../../state/auth_controller.dart';
import '../../ui/toast.dart';
import '../../ui/bk_image.dart';
import '../../ui/mascot.dart';
import 'customer_auth_screen.dart';
import 'customer_order_detail_screen.dart';

/// Pesan di Meja (self-order dine-in). Dua entry:
///  - QR meja `bookinaja://table/<qr_token>` → resolve token → meja terikat.
///  - Browse "Makan di tempat" (tanpa scan) → [DineInMenuScreen.forTenant]; saat
///    kirim, customer memilih "di tempat (pilih meja)" atau "bawa pulang".
/// Alur: menu tenant → keranjang → kirim (wajib login) → detail order.
class DineInMenuScreen extends StatefulWidget {
  const DineInMenuScreen({
    super.key,
    this.qrToken,
    this.tenantId,
    this.tenantName,
    this.readOnly = false,
  }) : assert(
         qrToken != null || tenantId != null,
         'Butuh qrToken (scan) atau tenantId (discovery)',
       );

  /// Entry via scan QR meja.
  final String? qrToken;

  /// Entry via discovery (tanpa scan) — tenant sudah diketahui, meja belum.
  final String? tenantId;
  final String? tenantName;

  /// Mode etalase (katalog-saja): jelajahi menu (foto, harga, cari, kategori)
  /// tanpa keranjang/checkout — dipakai tenant yang belum menerima pesanan online.
  final bool readOnly;

  /// Entry dari feed "Makan di tempat" (tanpa scan). [readOnly] true = etalase.
  const DineInMenuScreen.forTenant({
    Key? key,
    required String tenantId,
    String? tenantName,
    bool readOnly = false,
  }) : this(key: key, tenantId: tenantId, tenantName: tenantName, readOnly: readOnly);

  @override
  State<DineInMenuScreen> createState() => _DineInMenuScreenState();
}

class _DineInMenuScreenState extends State<DineInMenuScreen> {
  late final DineInRepository _repo = context.read<DineInRepository>();

  bool _loading = true;
  String? _error;
  String _tenantId = '';
  String _tenantName = '';
  String? _tableId; // null = belum/tak ada meja (discovery)
  String _tableLabel = '';
  bool _takeaway = false; // dipilih customer di alur discovery
  List<PublicTable> _tables =
      const []; // meja aktif tenant (discovery, non-scan)
  List<FnbItem> _menu = const [];
  String _category = ''; // '' = semua kategori
  String _query = ''; // pencarian nama/deskripsi menu
  final Map<String, int> _cart = {}; // fnbItemId → qty
  bool _submitting = false;

  /// Kategori menu unik (urutan kemunculan) untuk chip filter.
  List<String> get _categories {
    final seen = <String>{};
    final out = <String>[];
    for (final m in _menu) {
      final c = m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel;
      if (seen.add(c)) out.add(c);
    }
    return out;
  }

  /// Menu setelah filter kategori aktif.
  List<FnbItem> get _visibleMenu {
    final q = _query.trim().toLowerCase();
    return _menu.where((m) {
      final cat = m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel;
      if (_category.isNotEmpty && cat != _category) return false;
      if (q.isNotEmpty &&
          !m.name.toLowerCase().contains(q) &&
          !m.description.toLowerCase().contains(q)) {
        return false;
      }
      return true;
    }).toList();
  }

  bool get _fromScan => widget.qrToken != null;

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
      if (_fromScan) {
        final table = await _repo.resolveTable(widget.qrToken!);
        if (!table.allowsDineIn) {
          throw Exception('Tenant ini tidak menerima pesanan di meja.');
        }
        _tenantId = table.tenantId;
        _tenantName = table.tenantName;
        _tableId = table.tableId;
        _tableLabel = table.tableLabel;
      } else {
        _tenantId = widget.tenantId!;
        _tenantName = widget.tenantName ?? '';
      }
      final menu = await _repo.menu(_tenantId);
      // Muat meja aktif tenant (hanya alur discovery) agar sheet Ringkasan bisa
      // menampilkan pilihan meja inline. Gagal/tenant tak punya meja → daftar
      // kosong → hanya opsi "Bawa pulang / ambil ke kasir".
      var tables = const <PublicTable>[];
      if (!_fromScan) {
        try {
          tables = await _repo.tables(_tenantId);
        } catch (_) {
          /* tenant tanpa meja / offline → takeaway saja */
        }
      }
      if (!mounted) return;
      setState(() {
        _menu = menu.where((m) => m.isAvailable).toList();
        _tables = tables;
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

  int get _itemCount => _cart.values.fold(0, (a, b) => a + b);
  int get _total {
    var sum = 0;
    for (final m in _menu) {
      sum += (m.price) * (_cart[m.id] ?? 0);
    }
    return sum;
  }

  void _setQty(FnbItem item, int qty) {
    setState(() {
      if (qty <= 0) {
        _cart.remove(item.id);
      } else {
        _cart[item.id] = qty;
      }
    });
  }

  /// Tap bar → sheet Ringkasan: item + qty, pilih cara ambil (di tempat + meja /
  /// bawa pulang) INLINE, catatan, lalu kirim dalam satu tap. Meja hanya tampil
  /// bila tenant punya meja aktif & bukan alur scan (scan = meja sudah terikat).
  Future<void> _reviewAndSubmit() async {
    if (_cart.isEmpty) return;
    final result = await showModalBottomSheet<_CheckoutResult>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (_) => _CartReviewSheet(
        menu: _menu,
        initialCart: Map<String, int>.from(_cart),
        fixedTableLabel: _fromScan ? _tableLabel : '',
        tables: _fromScan ? const [] : _tables,
      ),
    );
    if (result == null || !mounted) return;
    setState(() {
      _cart
        ..clear()
        ..addAll(result.cart);
      if (!_fromScan) {
        if (result.takeaway) {
          _takeaway = true;
          _tableId = null;
          _tableLabel = '';
        } else {
          _takeaway = false;
          _tableId = result.tableId;
          _tableLabel = result.tableLabel;
        }
      }
    });
    if (_cart.isEmpty) return; // semua dihapus di review
    await _submit(notes: result.notes);
  }

  Future<void> _submit({String notes = ''}) async {
    if (_cart.isEmpty) return;

    final auth = context.read<AuthController>();
    if (!auth.isCustomer) {
      // Gate login: setelah login, kembali & lanjutkan.
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const CustomerAuthScreen()));
      if (!mounted) return;
      if (!context.read<AuthController>().isCustomer) {
        BkToast.error(context, 'Login dulu untuk mengirim pesanan');
        return;
      }
    }

    setState(() => _submitting = true);
    try {
      final orderId = await _repo.createOrder(
        tenantId: _tenantId,
        tableId: _tableId ?? '',
        items: Map<String, int>.from(_cart),
        notes: notes,
      );
      if (!mounted) return;
      if (orderId.isEmpty) throw Exception('Pesanan gagal dibuat.');
      // Transisi fade (bukan zoom bawaan) agar tak ada kilatan bar oranye saat
      // pindah ke detail order.
      Navigator.of(context).pushReplacement(
        _fadeRoute(CustomerOrderDetailScreen(orderId: orderId)),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      BkToast.error(
        context,
        'Gagal mengirim pesanan',
        subtitle: '$e'.replaceFirst('Exception: ', ''),
      );
    }
  }

  /// Route fade sederhana — dipakai saat pindah ke detail order.
  PageRoute<T> _fadeRoute<T>(Widget page) => PageRouteBuilder<T>(
    transitionDuration: const Duration(milliseconds: 220),
    pageBuilder: (_, _, _) => page,
    transitionsBuilder: (_, anim, _, child) =>
        FadeTransition(opacity: anim, child: child),
  );

  @override
  Widget build(BuildContext context) {
    // Subtitle header hanya bermakna bila mode sudah pasti (scan = meja terikat).
    // Sebelum kirim di alur discovery, jangan tampilkan label membingungkan.
    final subtitle = _tableLabel.isNotEmpty
        ? 'Meja $_tableLabel'
        : (_takeaway ? 'Bawa pulang' : 'Menu');
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        foregroundColor: BK.ink,
        elevation: 0,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _tenantName.isNotEmpty ? _tenantName : 'Pesan',
              style: BKText.title,
            ),
            Text(
              subtitle,
              style: BKText.caption.copyWith(fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          // Search + chip kategori (paritas kasir admin).
          if (!_loading && _error == null && _menu.isNotEmpty) _searchBar(),
          if (!_loading && _error == null && _categories.isNotEmpty)
            _categoryBar(),
          Expanded(child: _buildBody()),
        ],
      ),
      bottomNavigationBar: _buildBottomBar(),
    );
  }

  Widget _searchBar() {
    return Container(
      color: BK.card,
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: SizedBox(
        height: 42,
        child: TextField(
          onChanged: (v) => setState(() => _query = v),
          textInputAction: TextInputAction.search,
          style: BKText.bodyN,
          decoration: InputDecoration(
            isDense: true,
            hintText: 'Cari menu…',
            hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
            prefixIcon: const Icon(Icons.search_rounded, color: BK.ink3, size: 20),
            filled: true,
            fillColor: BK.bg,
            contentPadding: EdgeInsets.zero,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.makan)),
          ),
        ),
      ),
    );
  }

  Widget _categoryBar() {
    Widget chip(String label, bool sel, VoidCallback onTap) => Padding(
      padding: const EdgeInsets.only(right: 8),
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(
            color: sel ? BK.makan : Colors.transparent,
            borderRadius: BorderRadius.circular(BK.r20),
            border: Border.all(color: sel ? BK.makan : BK.line),
          ),
          child: Text(
            label,
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: sel ? Colors.white : BK.ink2),
          ),
        ),
      ),
    );
    return Container(
      color: BK.card,
      padding: const EdgeInsets.only(bottom: 10),
      child: SizedBox(
        height: 34,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            chip(
              'Semua',
              _category.isEmpty,
              () => setState(() => _category = ''),
            ),
            for (final c in _categories)
              chip(c, _category == c, () => setState(() => _category = c)),
          ],
        ),
      ),
    );
  }

  Widget _buildBody() {
    if (_loading) return const LoadingList(count: 6);
    if (_error != null) {
      return StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat menu',
        hint: _error,
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: _load,
          child: const Text('Coba lagi'),
        ),
      );
    }
    if (_menu.isEmpty) {
      return const StateView(
        mascot: MascotPose.empty,
        icon: Icons.restaurant_menu_rounded,
        color: BK.makan,
        title: 'Menu belum tersedia',
        hint: 'Tenant ini belum menambahkan menu. Coba lagi nanti.',
      );
    }
    // Tidak ada hasil untuk pencarian/kategori aktif.
    if (_visibleMenu.isEmpty) {
      return const StateView(
        mascot: MascotPose.noResult,
        icon: Icons.search_off_rounded,
        color: BK.ink3,
        title: 'Tidak ada hasil',
        hint: 'Coba kata kunci atau kategori lain.',
      );
    }
    // Kelompokkan menu (terfilter) per kategori — header hanya saat "Semua"
    // (banyak kategori). Saat satu kategori dipilih → daftar rata tanpa header.
    final groups = <String, List<FnbItem>>{};
    for (final m in _visibleMenu) {
      (groups[m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel] ??= [])
          .add(m);
    }
    final singleGroup = groups.length <= 1;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        for (final entry in groups.entries) ...[
          if (!singleGroup)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 8),
              child: Text(
                entry.key.toUpperCase(),
                style: BKText.hint.copyWith(fontWeight: FontWeight.w800, letterSpacing: 0.4),
              ),
            ),
          // Katalog grid ala kasir (2 kolom): gambar persegi + kontrol qty
          // mengambang. Non-scroll (ikut ListView induk).
          GridView.count(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisCount: 2,
            childAspectRatio: 0.74,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            children: [for (final m in entry.value) _menuCard(m)],
          ),
          const SizedBox(height: 16),
        ],
      ],
    );
  }

  /// Sheet detail item (mode etalase): foto besar, nama, deskripsi penuh, harga.
  /// Untuk menjelajah menu sebelum datang — tanpa jalur pesan.
  void _showItemDetail(FnbItem item) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => Container(
        decoration: const BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        ),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 10),
            Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2))),
            Flexible(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
                shrinkWrap: true,
                children: [
                  if ((item.imageUrl ?? '').isNotEmpty)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(BK.radius),
                      child: AspectRatio(
                        aspectRatio: 16 / 10,
                        child: BkImage(item.imageUrl, cdnWidth: 640, fit: BoxFit.cover,
                            error: Container(color: BK.card2, alignment: Alignment.center, child: const Icon(Icons.restaurant, color: BK.ink3))),
                      ),
                    ),
                  const SizedBox(height: 14),
                  Text(item.name, style: BKText.t20),
                  const SizedBox(height: 6),
                  Text(_rupiah(item.price), style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900, color: BK.makan)),
                  if (item.description.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(item.description, style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.5)),
                  ],
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }

  /// Kartu katalog (paritas dgn kasir admin): seluruh kartu = tombol tambah,
  /// qty ringkas mengambang di sudut gambar. Aksen F&B (oranye).
  Widget _menuCard(FnbItem item) {
    final qty = _cart[item.id] ?? 0;
    return InkWell(
      onTap: widget.readOnly ? () => _showItemDetail(item) : () => _setQty(item, qty + 1),
      borderRadius: BorderRadius.circular(BK.radius),
      child: Container(
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: qty > 0 ? BK.makan : BK.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              children: [
                ClipRRect(
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.radius)),
                  child: AspectRatio(
                    aspectRatio: 1,
                    child: BkImage(
                      item.imageUrl,
                      cdnWidth: 320,
                      error: Container(
                        color: BK.card2,
                        alignment: Alignment.center,
                        child: const Icon(Icons.restaurant, color: BK.ink3, size: 26),
                      ),
                    ),
                  ),
                ),
                if (!widget.readOnly)
                  Positioned(
                    right: 8,
                    bottom: 8,
                    child: qty == 0 ? _addFab(item) : _qtyPill(item, qty),
                  ),
              ],
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(11, 9, 11, 9),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      item.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, height: 1.1),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      _rupiah(item.price),
                      style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.makan),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// "+" bulat mengambang saat qty 0.
  Widget _addFab(FnbItem item) => GestureDetector(
        onTap: () => _setQty(item, 1),
        child: Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: BK.makan,
            borderRadius: BorderRadius.circular(BK.rSm),
            boxShadow: const [BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3))],
          ),
          child: const Icon(Icons.add_rounded, color: Colors.white, size: 20),
        ),
      );

  /// Stepper pil [− n +] mengambang saat item sudah dipilih.
  Widget _qtyPill(FnbItem item, int qty) => Container(
        height: 34,
        padding: const EdgeInsets.symmetric(horizontal: 4),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(BK.rSm),
          boxShadow: const [BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3))],
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          _stepBtn(qty > 1 ? Icons.remove : Icons.delete_outline_rounded, () => _setQty(item, qty - 1)),
          Container(
            constraints: const BoxConstraints(minWidth: 22),
            alignment: Alignment.center,
            child: Text('$qty', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900)),
          ),
          _stepBtn(Icons.add, () => _setQty(item, qty + 1)),
        ]),
      );

  Widget _stepBtn(IconData icon, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.r8),
        child: Container(
          width: 30,
          height: 30,
          alignment: Alignment.center,
          child: Icon(icon, size: 18, color: BK.makan),
        ),
      );

  Widget? _buildBottomBar() {
    if (widget.readOnly) return null;
    if (_loading || _error != null || _cart.isEmpty) return null;
    return SafeArea(
      minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      child: Material(
        color: BK.makan,
        borderRadius: BorderRadius.circular(BK.r16),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r16),
          onTap: _submitting ? null : _reviewAndSubmit,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: _submitting
                ? Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.4,
                          color: Colors.white,
                        ),
                      ),
                      SizedBox(width: 12),
                      Text(
                        'Mengirim pesanan…',
                        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white),
                      ),
                    ],
                  )
                : Row(
                    children: [
                      // Badge jumlah item.
                      Container(
                        width: 30,
                        height: 30,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.22),
                          borderRadius: BorderRadius.circular(BK.r8),
                        ),
                        child: Text(
                          '$_itemCount',
                          style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900, color: Colors.white),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Lihat keranjang',
                          style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white),
                        ),
                      ),
                      Text(
                        _rupiah(_total),
                        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900, color: Colors.white),
                      ),
                      const SizedBox(width: 6),
                      const Icon(
                        Icons.chevron_right_rounded,
                        color: Colors.white,
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}

String _rupiah(int v) {
  final s = v.toString();
  final buf = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) buf.write('.');
    buf.write(s[i]);
  }
  return 'Rp$buf';
}

/// Hasil sheet checkout: keranjang, catatan, dan cara ambil (meja / bawa pulang).
typedef _CheckoutResult = ({
  Map<String, int> cart,
  String notes,
  String tableId,
  String tableLabel,
  bool takeaway,
});

/// Sheet Ringkasan + checkout inline: item + qty, cara ambil (di tempat + meja /
/// bawa pulang), catatan, lalu kirim satu tap. [fixedTableLabel] terisi = alur
/// scan (meja sudah terikat, tak bisa diubah). [tables] kosong = tenant tak
/// punya meja → hanya "Bawa pulang / ambil ke kasir".
class _CartReviewSheet extends StatefulWidget {
  const _CartReviewSheet({
    required this.menu,
    required this.initialCart,
    this.fixedTableLabel = '',
    this.tables = const [],
  });
  final List<FnbItem> menu;
  final Map<String, int> initialCart;
  final String fixedTableLabel;
  final List<PublicTable> tables;

  @override
  State<_CartReviewSheet> createState() => _CartReviewSheetState();
}

class _CartReviewSheetState extends State<_CartReviewSheet> {
  late final Map<String, int> _cart = Map<String, int>.from(widget.initialCart);
  final _notesCtrl = TextEditingController();

  bool get _isScan => widget.fixedTableLabel.isNotEmpty;
  bool get _hasTables => widget.tables.isNotEmpty;

  // Mode ambil (hanya relevan bila tenant punya meja & bukan scan).
  bool _takeaway = false;
  String _tableId = '';
  String _tableLabel = '';

  @override
  void dispose() {
    _notesCtrl.dispose();
    super.dispose();
  }

  List<FnbItem> get _lines =>
      widget.menu.where((m) => (_cart[m.id] ?? 0) > 0).toList();

  int get _total {
    var sum = 0;
    for (final m in widget.menu) {
      sum += m.price * (_cart[m.id] ?? 0);
    }
    return sum;
  }

  /// Boleh kirim? Keranjang tak kosong + (bila di tempat) meja sudah dipilih.
  bool get _canSubmit {
    if (_lines.isEmpty) return false;
    if (_isScan || !_hasTables || _takeaway) return true;
    return _tableId.isNotEmpty; // mode di tempat wajib pilih meja
  }

  void _setQty(FnbItem m, int qty) => setState(() {
    if (qty <= 0) {
      _cart.remove(m.id);
    } else {
      _cart[m.id] = qty;
    }
  });

  void _submit() {
    Navigator.pop(context, (
      cart: Map<String, int>.from(_cart),
      notes: _notesCtrl.text.trim(),
      tableId: _tableId,
      tableLabel: _tableLabel,
      takeaway: !_isScan && (!_hasTables || _takeaway),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final lines = _lines;
    return Padding(
      padding: EdgeInsets.only(
        left: 18,
        right: 18,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: BK.line,
                borderRadius: BorderRadius.circular(BK.r2),
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              const Text(
                'Ringkasan pesanan',
                style: BKText.t17,
              ),
              const Spacer(),
              Text(
                '${lines.fold<int>(0, (a, m) => a + (_cart[m.id] ?? 0))} item',
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink3),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                children: [
                  for (final m in lines)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(BK.r10),
                            child: BkImage(
                              m.imageUrl,
                              width: 44,
                              height: 44,
                              cdnWidth: 88,
                              error: Container(
                                width: 44,
                                height: 44,
                                color: BK.card2,
                                child: const Icon(
                                  Icons.restaurant,
                                  size: 18,
                                  color: BK.ink3,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  m.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '${_rupiah(m.price)} × ${_cart[m.id] ?? 0}',
                                  style: BKText.captionN,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _miniStepper(m),
                              const SizedBox(height: 5),
                              Text(
                                _rupiah(m.price * (_cart[m.id] ?? 0)),
                                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.makan),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
          const Divider(height: 20),
          // --- Cara ambil (inline) ---
          _takeSection(),
          const SizedBox(height: 12),
          Row(
            children: [
              Text(
                'Subtotal',
                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w600, color: BK.ink2),
              ),
              const Spacer(),
              Text(
                _rupiah(_total),
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _notesCtrl,
            minLines: 1,
            maxLines: 3,
            style: BKText.bodyLgN.copyWith(color: BK.ink),
            decoration: InputDecoration(
              labelText: 'Catatan (opsional)',
              hintText: 'Mis. pedas, tanpa bawang, es sedikit',
              isDense: true,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
            ),
          ),
          const SizedBox(height: 16),
          _submitButton(),
        ],
      ),
    );
  }

  /// Bagian "cara ambil": scan → meja terikat; ada meja → toggle di tempat /
  /// bawa pulang + pilih meja; tanpa meja → info bawa pulang / ambil ke kasir.
  Widget _takeSection() {
    if (_isScan) {
      return _pillRow(
        Icons.table_restaurant_rounded,
        'Makan di tempat',
        'Meja ${widget.fixedTableLabel}',
      );
    }
    if (!_hasTables) {
      return _pillRow(
        Icons.storefront_rounded,
        'Bawa pulang',
        'Ambil di kasir saat siap',
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'CARA AMBIL',
          style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 0.5),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: _modeToggle(
                'Di tempat',
                Icons.table_restaurant_rounded,
                !_takeaway,
                () => setState(() => _takeaway = false),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _modeToggle(
                'Bawa pulang',
                Icons.storefront_rounded,
                _takeaway,
                () => setState(() => _takeaway = true),
              ),
            ),
          ],
        ),
        if (!_takeaway) ...[
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.chair_alt_rounded, size: 15, color: _tableId.isEmpty ? BK.ink3 : BK.makan),
              const SizedBox(width: 6),
              Text(
                _tableId.isEmpty ? 'Pilih meja kamu' : 'Meja $_tableLabel terpilih',
                style: BKText.caption.copyWith(
                  fontWeight: FontWeight.w700,
                  color: _tableId.isEmpty ? BK.ink2 : BK.makan,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final t in widget.tables) _tableChip(t)],
          ),
        ],
      ],
    );
  }

  Widget _pillRow(IconData icon, String title, String sub) => Row(
    children: [
      Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: BK.makanSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Icon(icon, color: BK.makan, size: 20),
      ),
      const SizedBox(width: 12),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 1),
            Text(sub, style: BKText.captionN),
          ],
        ),
      ),
    ],
  );

  Widget _modeToggle(
    String label,
    IconData icon,
    bool on,
    VoidCallback onTap,
  ) => GestureDetector(
    onTap: onTap,
    child: Container(
      padding: const EdgeInsets.symmetric(vertical: 11),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: on ? BK.makanSoft : Colors.transparent,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: on ? BK.makan : BK.line, width: on ? 1.5 : 1),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icon, size: 17, color: on ? BK.makan : BK.ink3),
          const SizedBox(width: 6),
          Text(
            label,
            style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: on ? BK.makan : BK.ink2),
          ),
        ],
      ),
    ),
  );

  Widget _tableChip(PublicTable t) {
    final on = _tableId == t.id;
    return GestureDetector(
      onTap: () => setState(() {
        _tableId = t.id;
        _tableLabel = t.label;
      }),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 120),
        constraints: const BoxConstraints(minWidth: 52),
        padding: EdgeInsets.symmetric(horizontal: on ? 12 : 16, vertical: 9),
        decoration: BoxDecoration(
          color: on ? BK.makan : BK.card2,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.makan : BK.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (on) ...[
              const Icon(Icons.check_rounded, size: 15, color: Colors.white),
              const SizedBox(width: 4),
            ],
            Text(
              t.label,
              style: BKText.bodyMd.copyWith(
                fontWeight: FontWeight.w700,
                color: on ? Colors.white : BK.ink2,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _submitButton() {
    final enabled = _canSubmit;
    final label = (!_isScan && _hasTables && !_takeaway && _tableId.isEmpty)
        ? 'Pilih meja dulu'
        : 'Kirim pesanan';
    return Material(
      color: enabled ? BK.makan : BK.line,
      borderRadius: BorderRadius.circular(BK.r16),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r16),
        onTap: enabled ? _submit : null,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
          child: Row(
            children: [
              Icon(
                Icons.send_rounded,
                size: 18,
                color: enabled ? Colors.white : BK.ink3,
              ),
              const SizedBox(width: 10),
              Text(
                label,
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: enabled ? Colors.white : BK.ink3),
              ),
              const Spacer(),
              Text(
                _rupiah(_total),
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900, color: enabled ? Colors.white : BK.ink3),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _miniStepper(FnbItem m) {
    final qty = _cart[m.id] ?? 0;
    Widget btn(IconData icon, VoidCallback onTap) => InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.r8),
      child: Container(
        width: 28,
        height: 28,
        decoration: BoxDecoration(
          color: BK.makanSoft,
          borderRadius: BorderRadius.circular(BK.r8),
        ),
        child: Icon(icon, size: 16, color: BK.makan),
      ),
    );
    return Row(
      children: [
        btn(Icons.remove, () => _setQty(m, qty - 1)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Text(
            '$qty',
            style: BKText.t145,
          ),
        ),
        btn(Icons.add, () => _setQty(m, qty + 1)),
      ],
    );
  }
}
