import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/fnb_item.dart';
import '../../models/menu_option.dart';
import '../../ui/option_picker_sheet.dart';
import '../../models/pricing_preview.dart';
import '../../repositories/dinein_repository.dart';
import '../../state/auth_controller.dart';
import '../../ui/toast.dart';
import '../../ui/bk_image.dart';
import '../../ui/active_pricing_banner.dart';
import '../../ui/mascot.dart';
import '../../ui/analytics.dart';
import '../../ui/scroll_hide_header.dart';
import 'customer_auth_screen.dart';
import 'customer_order_detail_screen.dart';
import 'table_scan_screen.dart';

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

  /// Entry via discovery (tanpa scan) - tenant sudah diketahui, meja belum.
  final String? tenantId;
  final String? tenantName;

  /// Mode etalase (katalog-saja): jelajahi menu (foto, harga, cari, kategori)
  /// tanpa keranjang/checkout - dipakai tenant yang belum menerima pesanan online.
  final bool readOnly;

  /// Entry dari feed "Makan di tempat" (tanpa scan). [readOnly] true = etalase.
  const DineInMenuScreen.forTenant({
    Key? key,
    required String tenantId,
    String? tenantName,
    bool readOnly = false,
  }) : this(
         key: key,
         tenantId: tenantId,
         tenantName: tenantName,
         readOnly: readOnly,
       );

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
  bool _tablesEnabled = false; // tenant punya QR meja aktif (non-scan)
  List<FnbItem> _menu = const [];
  String _category = ''; // '' = semua kategori
  String _query = ''; // pencarian nama/deskripsi menu
  final Map<String, int> _cart = {}; // cartKey(menu + pilihan opsi) → qty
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
    // Funnel TTFV: mulai menyusun pesanan dine-in. from_scan membedakan entry
    // QR meja (in-venue, intent tinggi) dari link tenant.
    AnalyticsService.instance.log('dinein_build_start', {
      'from_scan': _fromScan,
    });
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
      // Cek ringan apakah tenant punya QR meja aktif → untuk ajakan "scan agar
      // diantar" di cart (bukan untuk pilih meja manual). Gagal/tak ada → diam.
      var tablesEnabled = false;
      if (!_fromScan) {
        try {
          tablesEnabled = (await _repo.tables(_tenantId)).isNotEmpty;
        } catch (_) {
          /* abaikan */
        }
      }
      if (!mounted) return;
      setState(() {
        _menu = menu.where((m) => m.isAvailable).toList();
        _tablesEnabled = tablesEnabled;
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
  int get _total => _cartTotal(_menu, _cart);

  /// Menu ber-opsi (Wadah: Gelas/Cup …) → pemilih dulu; tiap kombinasi = baris.
  Future<void> _addWithOptions(FnbItem item) async {
    final pick = await showOptionPickerFor(
      context,
      name: item.name,
      price: item.price,
      groups: item.optionGroups,
      variants: sellableVariants(item.variants),
      selectedVariantId: item.id,
      accent: BK.makan,
    );
    if (pick == null || !mounted) return;
    // Varian terpilih = baris item sendiri (harga varian; opsi ikut induk).
    final key = cartKey(pick.variantId ?? item.id, pick.choiceIds);
    setState(() => _cart[key] = (_cart[key] ?? 0) + pick.qty);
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
        tenantId: _tenantId,
        // Meja terikat dari sumber mana pun: entry scan QR (init) atau scan
        // dari cart. Kosong = non-scan → "Ambil di kasir".
        fixedTableLabel: _tableLabel,
        tablesEnabled: _tablesEnabled && _tableLabel.isEmpty,
      ),
    );
    if (result == null || !mounted) return;
    // Simpan perubahan keranjang lebih dulu (jaga cart lintas aksi scan/submit).
    setState(() {
      _cart
        ..clear()
        ..addAll(result.cart);
    });
    if (_cart.isEmpty) return; // semua dihapus di review

    // User minta scan QR meja dari cart → ikat meja tanpa kehilangan keranjang,
    // lalu buka ulang ringkasan (kini mode dine-in, diantar ke meja).
    if (result.scanRequested) {
      await _scanTableFromCart();
      if (!mounted || _cart.isEmpty) return;
      await _reviewAndSubmit();
      return;
    }
    await _submit(notes: result.notes);
  }

  /// Buka scanner (mode kembalikan token), resolve, ikat meja bila cocok tenant.
  Future<void> _scanTableFromCart() async {
    final token = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => const TableScanScreen(returnToken: true),
      ),
    );
    if (token == null || token.isEmpty || !mounted) return;
    try {
      final resolved = await _repo.resolveTable(token);
      if (!mounted) return;
      if (resolved.tenantId != _tenantId) {
        BkToast.error(
          context,
          'QR meja ini dari tempat lain',
          subtitle: 'Scan QR di meja tempat ini, ya.',
        );
        return;
      }
      setState(() {
        _takeaway = false;
        _tableId = resolved.tableId;
        _tableLabel = resolved.tableLabel;
      });
    } catch (e) {
      if (mounted)
        BkToast.error(context, 'Gagal membaca QR meja', subtitle: 'Coba lagi.');
    }
  }

  Future<void> _submit({String notes = ''}) async {
    if (_cart.isEmpty) return;

    final auth = context.read<AuthController>();
    if (!auth.isCustomer) {
      // Gate login: setelah login, kembali & lanjutkan.
      AnalyticsService.instance.log('auth_gate_shown', {'flow': 'dinein'});
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const CustomerAuthScreen()));
      if (!mounted) return;
      if (!context.read<AuthController>().isCustomer) {
        BkToast.error(context, 'Login dulu untuk mengirim pesanan');
        return;
      }
      AnalyticsService.instance.log('auth_success', {'flow': 'dinein'});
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
      // Funnel TTFV: nilai pertama tercapai - order dine-in terkirim.
      AnalyticsService.instance.log('order_confirmed', {
        'type': 'dinein',
        'source': 'customer',
        'from_scan': _fromScan,
      });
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

  /// Route fade sederhana - dipakai saat pindah ke detail order.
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
      body: (!_loading && _error == null && _menu.isNotEmpty)
          // Header (search + chip) auto-hide saat scroll - paritas kasir. Header
          // mengambang; Listup diberi padding atas agar item pertama tak tertutup.
          ? ScrollHideHeader(
              background: BK.card,
              header: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _searchBar(),
                  if (_categories.isNotEmpty) _categoryBar(),
                ],
              ),
              child: _buildBody(
                topPadding: 54 + (_categories.isNotEmpty ? 44.0 : 0.0) + 8,
              ),
            )
          : _buildBody(),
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
            prefixIcon: const Icon(
              Icons.search_rounded,
              color: BK.ink3,
              size: 20,
            ),
            filled: true,
            fillColor: BK.bg,
            contentPadding: EdgeInsets.zero,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.makan),
            ),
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
            style: BKText.bodySm.copyWith(
              fontWeight: FontWeight.w700,
              color: sel ? Colors.white : BK.ink2,
            ),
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

  Widget _buildBody({double topPadding = 16}) {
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
    // Kelompokkan menu (terfilter) per kategori - header hanya saat "Semua"
    // (banyak kategori). Saat satu kategori dipilih → daftar rata tanpa header.
    final groups = <String, List<FnbItem>>{};
    for (final m in _visibleMenu) {
      (groups[m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel] ??= [])
          .add(m);
    }
    final singleGroup = groups.length <= 1;
    return ListView(
      padding: EdgeInsets.fromLTRB(16, topPadding, 16, 24),
      children: [
        if (_tenantId.isNotEmpty)
          ActivePricingBanner(tenantId: _tenantId, margin: const EdgeInsets.only(bottom: 14)),
        for (final entry in groups.entries) ...[
          if (!singleGroup)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 8),
              child: Text(
                entry.key.toUpperCase(),
                style: BKText.hint.copyWith(
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.4,
                ),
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
  /// Untuk menjelajah menu sebelum datang - tanpa jalur pesan.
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
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 10),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: BK.line,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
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
                          child: BkImage(
                            item.imageUrl,
                            cdnWidth: 640,
                            fit: BoxFit.cover,
                            error: Container(
                              color: BK.card2,
                              alignment: Alignment.center,
                              child: const Icon(
                                Icons.restaurant,
                                color: BK.ink3,
                              ),
                            ),
                          ),
                        ),
                      ),
                    const SizedBox(height: 14),
                    Text(item.name, style: BKText.t20),
                    const SizedBox(height: 6),
                    Text(
                      priceRangeLabel(item.price, item.variants, rupiah),
                      style: BKText.bodyLg.copyWith(
                        fontWeight: FontWeight.w900,
                        color: BK.makan,
                      ),
                    ),
                    if (item.description.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Text(
                        item.description,
                        style: BKText.bodySmN.copyWith(
                          color: BK.ink2,
                          height: 1.5,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Kartu katalog (paritas dgn kasir admin): seluruh kartu = tombol tambah,
  /// qty ringkas mengambang di sudut gambar. Aksen F&B (oranye).
  Widget _menuCard(FnbItem item) {
    final qty = _qtyOfCard(_cart, item);
    return InkWell(
      onTap: widget.readOnly
          ? () => _showItemDetail(item)
          : (item.optionGroups.isNotEmpty || item.hasVariants)
          ? () => _addWithOptions(item)
          : () => _setQty(item, qty + 1),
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
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(BK.radius),
                  ),
                  child: AspectRatio(
                    aspectRatio: 1,
                    child: BkImage(
                      item.imageUrl,
                      cdnWidth: 320,
                      error: Container(
                        color: BK.card2,
                        alignment: Alignment.center,
                        child: const Icon(
                          Icons.restaurant,
                          color: BK.ink3,
                          size: 26,
                        ),
                      ),
                    ),
                  ),
                ),
                if (!widget.readOnly)
                  Positioned(
                    right: 8,
                    bottom: 8,
                    child: qty == 0
                        ? _addFab(item)
                        : (item.optionGroups.isNotEmpty || item.hasVariants)
                        // Ber-opsi: atur per kombinasi di Ringkasan; di sini jumlah + tambah.
                        ? _optionCountPill(item, qty)
                        : _qtyPill(item, qty),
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
                      style: BKText.bodyMd.copyWith(
                        fontWeight: FontWeight.w800,
                        height: 1.1,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      priceRangeLabel(item.price, item.variants, rupiah),
                      style: BKText.bodySm.copyWith(
                        fontWeight: FontWeight.w800,
                        color: BK.makan,
                      ),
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

  /// "+" bulat mengambang saat qty 0 (ukuran setara kasir admin).
  Widget _optionCountPill(FnbItem item, int qty) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () => _addWithOptions(item),
    child: Container(
      height: 44,
      padding: const EdgeInsets.only(left: 14, right: 10),
      decoration: BoxDecoration(
        color: BK.makan,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3))],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('$qty', style: BKText.bodyStrong.copyWith(color: Colors.white)),
          const SizedBox(width: 4),
          const Icon(Icons.add_rounded, color: Colors.white, size: 22),
        ],
      ),
    ),
  );

  Widget _addFab(FnbItem item) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () => (item.optionGroups.isNotEmpty || item.hasVariants) ? _addWithOptions(item) : _setQty(item, 1),
    child: Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: BK.makan,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: const Icon(Icons.add_rounded, color: Colors.white, size: 24),
    ),
  );

  /// Stepper pil [− n +] mengambang saat item sudah dipilih (setara kasir).
  /// Dibungkus GestureDetector opaque agar ketukan di sela tombol tak tembus ke
  /// tap "tambah" kartu di belakangnya.
  Widget _qtyPill(FnbItem item, int qty) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () {},
    child: Container(
      height: 44,
      padding: const EdgeInsets.symmetric(horizontal: 5),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _stepBtn(
            qty > 1 ? Icons.remove : Icons.delete_outline_rounded,
            () => _setQty(item, qty - 1),
          ),
          Container(
            constraints: const BoxConstraints(minWidth: 30),
            alignment: Alignment.center,
            child: Text(
              '$qty',
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900),
            ),
          ),
          _stepBtn(Icons.add, () => _setQty(item, qty + 1)),
        ],
      ),
    ),
  );

  Widget _stepBtn(IconData icon, VoidCallback onTap) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onTap,
    child: Container(
      width: 40,
      height: 40,
      alignment: Alignment.center,
      child: Icon(icon, size: 20, color: BK.makan),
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
                        style: BKText.titleSm.copyWith(
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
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
                          style: BKText.bodyLg.copyWith(
                            fontWeight: FontWeight.w900,
                            color: Colors.white,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Lihat keranjang',
                          style: BKText.titleSm.copyWith(
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                          ),
                        ),
                      ),
                      Text(
                        _rupiah(_total),
                        style: BKText.titleSm.copyWith(
                          fontWeight: FontWeight.w900,
                          color: Colors.white,
                        ),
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
  bool scanRequested, // true = user minta scan QR meja (bukan submit)
});

/// Sheet Ringkasan + checkout inline: item + qty, cara ambil (di tempat + meja /
/// bawa pulang), catatan, lalu kirim satu tap. [fixedTableLabel] terisi = alur
/// scan (meja sudah terikat, tak bisa diubah). Tanpa scan (pesan dari app) =
/// selalu "Ambil di kasir" - customer yg pesan dari app tak tahu meja mana yg
/// kosong, jadi dine-in dgn nomor meja hanya lewat scan QR di meja.
class _CartReviewSheet extends StatefulWidget {
  const _CartReviewSheet({
    required this.menu,
    required this.initialCart,
    required this.tenantId,
    this.fixedTableLabel = '',
    this.tablesEnabled = false,
  });
  final List<FnbItem> menu;
  final Map<String, int> initialCart;
  final String tenantId;
  final String fixedTableLabel;

  /// Tenant punya QR meja aktif (non-scan) → tampilkan ajakan scan agar pesanan
  /// diantar ke meja, sbg alternatif "Ambil di kasir".
  final bool tablesEnabled;

  @override
  State<_CartReviewSheet> createState() => _CartReviewSheetState();
}

class _CartReviewSheetState extends State<_CartReviewSheet> {
  late final Map<String, int> _cart = Map<String, int>.from(widget.initialCart);
  final _notesCtrl = TextEditingController();

  // Harga efektif keranjang (aturan harga fleksibel) - server-authoritative.
  CartPricingPreview? _preview;
  Timer? _priceDebounce;
  int _priceVersion = 0;
  bool _priceChecking = false;
  bool _priceCheckFailed = false;
  bool _pricingRuleSeen = false;

  bool get _isScan => widget.fixedTableLabel.isNotEmpty;

  @override
  void initState() {
    super.initState();
    _refreshPrice();
  }

  @override
  void dispose() {
    _priceVersion++;
    _notesCtrl.dispose();
    _priceDebounce?.cancel();
    super.dispose();
  }

  /// Total yang ditagih (aturan harga diterapkan bila ada).
  int get _effectiveTotal => _preview?.grandTotal ?? _total;
  bool get _hasRuleEffect => _preview?.hasRuleEffect ?? false;

  void _refreshPrice() {
    final version = ++_priceVersion;
    _priceDebounce?.cancel();
    _preview = null;
    _priceChecking = false;
    _priceCheckFailed = false;
    final subtotal = _total;
    if (subtotal <= 0 || widget.tenantId.isEmpty) return;
    _priceChecking = true;
    _priceDebounce = Timer(const Duration(milliseconds: 300), () async {
      try {
        final res = await context.read<DineInRepository>().pricingPreview(
          tenantId: widget.tenantId,
          subtotal: subtotal,
          optionExtra: _lines.fold<int>(0, (a, l) => a + (l.unitPrice - l.item.price) * l.qty),
        );
        if (mounted && version == _priceVersion) {
          setState(() {
            _preview = res;
            if (res.hasRuleEffect) _pricingRuleSeen = true;
            _priceChecking = false;
          });
        }
      } catch (_) {
        if (mounted && version == _priceVersion) {
          setState(() {
            _priceChecking = false;
            _priceCheckFailed = true;
          });
        }
      }
    });
  }

  /// Baris ringkasan = kunci keranjang (menu + kombinasi opsi) yg menunya ada.
  List<_ReviewLine> get _lines => _reviewLines(widget.menu, _cart);

  int get _total => _cartTotal(widget.menu, _cart);

  /// Boleh kirim? Cukup keranjang tak kosong - scan sudah terikat meja, non-scan
  /// selalu ambil di kasir (tak butuh pilih meja).
  bool get _canSubmit => _lines.isNotEmpty;

  void _setQty(String key, int qty) {
    if (qty <= 0) {
      _cart.remove(key);
    } else {
      _cart[key] = qty;
    }
    _refreshPrice();
    setState(() {});
  }

  void _submit() {
    // Meja diurus outer (dari entry scan atau scan-dari-cart). Sheet cukup
    // kirim keranjang + catatan.
    Navigator.pop(context, (
      cart: Map<String, int>.from(_cart),
      notes: _notesCtrl.text.trim(),
      scanRequested: false,
    ));
  }

  void _requestScan() {
    Navigator.pop(context, (
      cart: Map<String, int>.from(_cart),
      notes: _notesCtrl.text.trim(),
      scanRequested: true,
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
              const Text('Ringkasan pesanan', style: BKText.t17),
              const Spacer(),
              Text(
                '${lines.fold<int>(0, (a, l) => a + l.qty)} item',
                style: BKText.bodySm.copyWith(
                  fontWeight: FontWeight.w700,
                  color: BK.ink3,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                children: [
                  for (final l in lines)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(BK.r10),
                            child: BkImage(
                              l.item.imageUrl,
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
                                  l.item.name,
                                  style: BKText.bodyLg.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                if (l.options.isNotEmpty)
                                  Text(
                                    l.options.join(', '),
                                    style: BKText.captionN.copyWith(color: BK.makan),
                                  ),
                                const SizedBox(height: 2),
                                Text(
                                  '${_rupiah(l.unitPrice)} × ${l.qty}',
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
                              _miniStepper(l),
                              const SizedBox(height: 5),
                              Text(
                                _rupiah(l.unitPrice * l.qty),
                                style: BKText.bodySm.copyWith(
                                  fontWeight: FontWeight.w800,
                                  color: BK.makan,
                                ),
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
                _hasRuleEffect ? 'Subtotal' : 'Total',
                style: BKText.bodyStrong.copyWith(
                  fontWeight: FontWeight.w600,
                  color: BK.ink2,
                ),
              ),
              const Spacer(),
              Text(
                _rupiah(_total),
                style: BKText.titleSm.copyWith(
                  fontWeight: FontWeight.w900,
                  color: _hasRuleEffect ? BK.ink2 : BK.ink,
                  decoration: _hasRuleEffect
                      ? TextDecoration.lineThrough
                      : TextDecoration.none,
                ),
              ),
            ],
          ),
          if (_hasRuleEffect) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: Text(
                    _preview!.appliedRules.map((r) => r.name).join(' • '),
                    style: BKText.bodyStrong.copyWith(
                      fontWeight: FontWeight.w600,
                      color: BK.ink2,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Text(
                  '${_preview!.ruleDiscount < 0 ? '− ' : '+ '}${_rupiah(_preview!.ruleDiscount.abs())}',
                  style: BKText.bodyStrong.copyWith(
                    fontWeight: FontWeight.w800,
                    color: _preview!.ruleDiscount < 0 ? BK.makan : BK.ink,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Text(
                  'Total',
                  style: BKText.bodyStrong.copyWith(
                    fontWeight: FontWeight.w600,
                    color: BK.ink2,
                  ),
                ),
                const Spacer(),
                Text(
                  _rupiah(_effectiveTotal),
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900),
                ),
              ],
            ),
          ],
          if (_pricingRuleSeen && (_priceChecking || _priceCheckFailed)) ...[
            const SizedBox(height: 8),
            Text(
              _priceChecking
                  ? 'Memeriksa harga akhir…'
                  : 'Harga akhir akan dikonfirmasi saat pesanan dibuat.',
              style: BKText.captionN,
            ),
          ],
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

  /// Bagian "cara ambil": scan QR di meja → dine-in (meja terikat). Pesan dari
  /// app (non-scan) → default ambil di kasir; bila tenant punya QR meja aktif,
  /// tawarkan scan agar diantar ke meja (bukan pilih meja manual - user tak tahu
  /// meja mana yg kosong/terisi).
  Widget _takeSection() {
    if (_isScan) {
      return _pillRow(
        Icons.table_restaurant_rounded,
        'Makan di tempat',
        'Meja ${widget.fixedTableLabel}',
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _pillRow(
          Icons.storefront_rounded,
          'Ambil di kasir',
          'Pesan sekarang, ambil saat pesanan siap',
        ),
        if (widget.tablesEnabled) ...[
          const SizedBox(height: 12),
          InkWell(
            onTap: _requestScan,
            borderRadius: BorderRadius.circular(BK.r14),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r14),
                border: Border.all(color: BK.accent.withValues(alpha: 0.35)),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.qr_code_scanner_rounded,
                    size: 20,
                    color: BK.accent,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Duduk di sini? Scan QR meja',
                          style: BKText.bodyMd.copyWith(
                            fontWeight: FontWeight.w800,
                            color: BK.accent,
                          ),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          'Pesanan diantar langsung ke mejamu',
                          style: BKText.captionN.copyWith(color: BK.ink2),
                        ),
                      ],
                    ),
                  ),
                  const Icon(
                    Icons.chevron_right_rounded,
                    size: 20,
                    color: BK.accent,
                  ),
                ],
              ),
            ),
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

  Widget _submitButton() {
    final enabled = _canSubmit;
    const label = 'Kirim pesanan';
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
                style: BKText.titleSm.copyWith(
                  fontWeight: FontWeight.w800,
                  color: enabled ? Colors.white : BK.ink3,
                ),
              ),
              const Spacer(),
              Text(
                _rupiah(_effectiveTotal),
                style: BKText.titleSm.copyWith(
                  fontWeight: FontWeight.w900,
                  color: enabled ? Colors.white : BK.ink3,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _miniStepper(_ReviewLine l) {
    final qty = l.qty;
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
        btn(Icons.remove, () => _setQty(l.key, qty - 1)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Text('$qty', style: BKText.t145),
        ),
        btn(Icons.add, () => _setQty(l.key, qty + 1)),
      ],
    );
  }
}

/// Baris keranjang pesan-di-meja (menu + kombinasi opsi).
class _ReviewLine {
  final String key;
  final FnbItem item;
  final int qty;
  final List<String> options;
  final int unitPrice;
  const _ReviewLine(this.key, this.item, this.qty, this.options, this.unitPrice);
}

List<_ReviewLine> _reviewLines(List<FnbItem> menu, Map<String, int> cart) {
  // Varian non-induk = item tiruan sendiri (harga varian).
  final byId = <String, FnbItem>{};
  for (final m in menu) {
    byId[m.id] = m;
    for (final v in m.variants) {
      if (v.id != m.id) byId[v.id] = m.asVariant(v.id);
    }
  }
  final out = <_ReviewLine>[];
  cart.forEach((key, qty) {
    if (qty <= 0) return;
    final k = parseCartKey(key);
    final item = byId[k.id];
    if (item == null) return;
    // Harga tampilan = harga menu + tambahan opsi (server menghitung ulang).
    final d = describeChoices(item.optionGroups, k.choiceIds);
    out.add(_ReviewLine(key, item, qty, d.labels, item.price + d.delta));
  });
  return out;
}

int _cartTotal(List<FnbItem> menu, Map<String, int> cart) =>
    _reviewLines(menu, cart).fold(0, (a, l) => a + l.unitPrice * l.qty);

/// Jumlah satu kartu menu = induk + semua variannya.
int _qtyOfCard(Map<String, int> cart, FnbItem item) {
  final ids = {item.id, ...item.variants.map((v) => v.id)};
  var n = 0;
  cart.forEach((key, qty) {
    if (ids.contains(parseCartKey(key).id)) n += qty;
  });
  return n;
}
