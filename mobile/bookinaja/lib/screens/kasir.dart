import 'dart:async';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:provider/provider.dart';
import '../utils/table_qr_poster.dart';
import '../theme.dart';
import '../utils/cdn_image.dart';
import '../utils/catalog_labels.dart';
import '../ui/toast.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/success_screen.dart';
import 'kasir_order_detail.dart';
import '../ui/qty_input_sheet.dart';
import '../ui/option_picker_sheet.dart';
import '../ui/responsive.dart';
import '../ui/status.dart';
import '../ui/mascot.dart';
import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../models/cash.dart';
import '../models/customer.dart';
import '../repositories/customers_repository.dart';
import '../repositories/tables_admin_repository.dart';
import '../ui/receipt_actions.dart';
import '../state/pos_controller.dart';
import '../state/cash_controller.dart';
import '../state/auth_controller.dart';
import '../models/permissions.dart';
import 'fnb_menu_screen.dart' show showAddFnbItemSheet;
import 'operations.dart';
import 'pos_payment_sheet.dart';
import 'cash_session_sheet.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/pos_promo_picker.dart';

/// Padding atas grid = tinggi header mengambang (search + chip) + sedikit buffer
/// supaya border & shadow kartu baris pertama tak ke-clip di balik header.
/// Tablet: header satu baris (lebih pendek). Mobile: dua baris.
double _kGridTop(BuildContext context) => context.isTablet ? 64 : 108;

/// Buka input jumlah (ketik manual / preset) lalu set kuantitas absolut - biar
/// tak perlu tap "+" 50–100x. 0 → item dihapus dari keranjang. Fungsi top-level
/// agar bisa dipakai kartu menu maupun baris keranjang (kelas widget berbeda).
Future<void> _editCartQty(
  BuildContext context,
  PosController ctrl,
  MenuItem item,
  int current,
) async {
  final qty = await showQtyInput(context, name: item.name, current: current);
  if (qty == null || !context.mounted) return;
  // Batasi ke stok (paritas setKey web): toast + set ke sisa maksimal.
  final err = PosController.stockError(item, qty);
  if (err != null) {
    BkToast.error(context, err);
    ctrl.setQty(item, PosController.stockLimit(item) ?? qty);
    return;
  }
  ctrl.setQty(item, qty);
}

class KasirScreen extends StatefulWidget with FullWidthPage {
  const KasirScreen({super.key});
  @override
  State<KasirScreen> createState() => _KasirScreenState();
}

class _KasirScreenState extends State<KasirScreen> {
  bool _headerVisible = true;
  // Tinggi header mengambang (cari + chip) diukur sungguhan - angka tetap
  // _kGridTop bikin baris pertama ketutup saat ukuran teks HP diperbesar.
  final _headerKey = GlobalKey();
  double? _headerH;

  void _measureHeader() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final h = _headerKey.currentContext?.size?.height;
      if (h != null && h > 0 && h != _headerH) setState(() => _headerH = h);
    });
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final c = context.read<PosController>();
      // Selalu refresh saat kasir dibuka supaya item F&B yang baru ditambah
      // langsung muncul; silent (tanpa kedip) bila menu lama masih ada.
      c.load(silent: c.menu.hasData);
      _initCash();
      // Sambungkan printer & siapkan logo nota di latar.
      warmUpReceiptPrinting(context);
    });
  }

  /// Muat setelan/sesi kas (opt-in; senyap bila fitur mati). Peringatan sesi
  /// basi cukup lewat banner appbar persisten + badge dompet - tak perlu dialog
  /// interupsi tiap buka kasir.
  Future<void> _initCash() async {
    final cash = context.read<CashController>();
    cash.bindTenant(context.read<AuthController>().workspace?.slug ?? '');
    await cash.ensureLoaded();
  }

  /// Sembunyikan header (search + chip) saat scroll turun, munculkan saat naik.
  bool _onUserScroll(UserScrollNotification n) {
    final dir = n.direction;
    if (dir == ScrollDirection.reverse && _headerVisible) {
      setState(() => _headerVisible = false);
    } else if (dir == ScrollDirection.forward && !_headerVisible) {
      setState(() => _headerVisible = true);
    } else if (n.metrics.pixels <= 0 && !_headerVisible) {
      setState(() => _headerVisible = true);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    _measureHeader();
    final ctrl = context.watch<PosController>();
    final cash = context.watch<CashController>();
    final session = cash.session;
    final stale = session?.stale == true;
    // CTA tambah menu hanya untuk yang berizin kelola menu F&B.
    final auth = context.watch<AuthController>();
    final canAddMenu = auth.can(Perm.fnbCreate);
    final labels = catalogLabels(auth.businessCategory);
    return Scaffold(
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        leadingWidth: 52,
        titleSpacing: 0,
        title: Text(
          'Kasir',
          style: BKText.t20.copyWith(fontWeight: FontWeight.w900),
        ),
        // Banner awareness: sesi kas kemarin belum ditutup → selalu tampil &
        // bisa diketuk untuk tutup buku.
        bottom: stale
            ? PreferredSize(
                preferredSize: const Size.fromHeight(38),
                child: InkWell(
                  onTap: () => showCashSheet(context),
                  child: Container(
                    width: double.infinity,
                    color: BK.crit.withValues(alpha: 0.10),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 9,
                    ),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.warning_amber_rounded,
                          size: 16,
                          color: BK.crit,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Sesi kas kemarin belum ditutup${session!.openedClock.isEmpty ? '' : ' (buka ${session.openedClock})'}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.caption.copyWith(
                              fontWeight: FontWeight.w700,
                              color: BK.crit,
                            ),
                          ),
                        ),
                        Text(
                          'Tutup buku',
                          style: BKText.caption.copyWith(
                            fontWeight: FontWeight.w800,
                            color: BK.crit,
                          ),
                        ),
                        const Icon(
                          Icons.chevron_right_rounded,
                          size: 16,
                          color: BK.crit,
                        ),
                      ],
                    ),
                  ),
                ),
              )
            : null,
        actions: [
          if (cash.sessionEnabled)
            _CashAction(session: session, onTap: () => showCashSheet(context)),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: TextButton.icon(
              onPressed: () => _openOpenOrders(context),
              style: TextButton.styleFrom(
                foregroundColor: BK.accent,
                backgroundColor: BK.accentSoft,
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
              ),
              icon: const Icon(Icons.receipt_long_rounded, size: 18),
              label: Text(
                'Pesanan',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
          ),
        ],
      ),
      backgroundColor: BK.bg,
      body: ctrl.menu.when(
        loading: () => const _MenuGridSkeleton(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat menu',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: ctrl.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (_) => _wrap(
          context,
          ctrl,
          Stack(
            children: [
              // Katalog menu - layer bawah, full. Header mengambang di atasnya jadi
              // hide/show header tidak mengubah layout grid.
              Positioned.fill(
                child: NotificationListener<UserScrollNotification>(
                  onNotification: _onUserScroll,
                  child: ctrl.visibleMenu.isEmpty
                      ? Padding(
                        // Jangan tertimpa header mengambang di HP pendek.
                        padding: EdgeInsets.only(top: _headerH ?? _kGridTop(context)),
                        child: StateView(
                          icon: Icons.restaurant_menu_rounded,
                          mascot: ctrl.query.isEmpty
                              ? MascotPose.working
                              : MascotPose.noResult,
                          color: BK.ink3,
                          title: ctrl.query.isEmpty
                              ? labels.emptyTitle
                              : '${labels.nounCap} tidak ditemukan',
                          hint: ctrl.query.isEmpty
                              ? (canAddMenu
                                  ? 'Tambahkan item ${labels.noun} pertama langsung dari sini.'
                                  : 'Minta admin menambahkan item ${labels.noun} dulu.')
                              : 'Coba kata kunci lain.',
                          action: (ctrl.query.isEmpty && canAddMenu)
                              ? FilledButton.icon(
                                  style: FilledButton.styleFrom(
                                      backgroundColor: BK.accent),
                                  onPressed: () => _addMenu(context),
                                  icon: const Icon(Icons.add),
                                  label: Text('Tambah ${labels.noun}'),
                                )
                              : null,
                        ),
                      )
                      : GridView.builder(
                          padding: EdgeInsets.fromLTRB(
                            16,
                            (_headerH ?? _kGridTop(context)) + 8,
                            16,
                            // +inset keyboard: saat mencari, keyboard naik &
                            // menutup bagian bawah grid - padding ini membuat
                            // hasil bisa di-scroll ke atas keyboard (tak "ketutup").
                            16 + MediaQuery.of(context).viewInsets.bottom,
                          ),
                          // HP: 2 kolom. Tablet: kolom menyesuaikan lebar
                          // (maxCrossAxisExtent ~160) supaya katalog lebih padat -
                          // ±4 kolom di tablet standar, lebih di layar besar (setara
                          // POS lain spt Nutapos). Kartu fleksibel (gambar Expanded),
                          // jadi aman menyusut tanpa clip teks.
                          gridDelegate: context.isTablet
                              ? const SliverGridDelegateWithMaxCrossAxisExtent(
                                  maxCrossAxisExtent: 160,
                                  childAspectRatio: 0.80,
                                  mainAxisSpacing: 12,
                                  crossAxisSpacing: 12,
                                )
                              : const SliverGridDelegateWithFixedCrossAxisCount(
                                  crossAxisCount: 2,
                                  childAspectRatio: 0.80,
                                  mainAxisSpacing: 12,
                                  crossAxisSpacing: 12,
                                ),
                          // Kartu "Tambah menu" (outline putus-putus) sbg item
                          // TERAKHIR katalog - hanya saat berizin & tidak sedang
                          // mencari, agar bisa tambah item langsung dari kasir.
                          itemCount: ctrl.visibleMenu.length +
                              ((canAddMenu && ctrl.query.isEmpty) ? 1 : 0),
                          itemBuilder: (_, i) => i >= ctrl.visibleMenu.length
                              ? _AddMenuCard(onTap: () => _addMenu(context))
                              : _MenuCard(ctrl.visibleMenu[i]),
                        ),
                ),
              ),
              Positioned(
                top: 0,
                left: 0,
                right: 0,
                child: IgnorePointer(
                  ignoring: !_headerVisible,
                  child: AnimatedSlide(
                    duration: const Duration(milliseconds: 200),
                    curve: Curves.easeOut,
                    offset: _headerVisible ? Offset.zero : const Offset(0, -1),
                    child: AnimatedOpacity(
                      duration: const Duration(milliseconds: 160),
                      opacity: _headerVisible ? 1 : 0,
                      child: Container(
                        key: _headerKey,
                        color: BK.bg,
                        child: _headerContent(context, ctrl),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
      // Bilah cart bawah bila BUKAN mode dua-panel (HP & tablet portrait);
      // di dua-panel (tablet landscape) cart tampil sebagai panel samping.
      bottomNavigationBar: (context.isTwoPane || ctrl.cartCount == 0)
          ? null
          : SafeArea(
              child: Container(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                decoration: const BoxDecoration(
                  color: BK.card,
                  border: Border(top: BorderSide(color: BK.line)),
                ),
                child: Row(
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '${ctrl.cartCount} item',
                          style: BKText.captionN.copyWith(color: BK.ink2),
                        ),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              'Rp${rupiah(ctrl.effectiveTotal)}',
                              style: BKText.h2,
                            ),
                            if (ctrl.hasRuleEffect) ...[
                              const SizedBox(width: 6),
                              Padding(
                                padding: const EdgeInsets.only(bottom: 3),
                                child: Text(
                                  'Rp${rupiah(ctrl.cartTotal)}',
                                  style: BKText.captionN.copyWith(
                                    color: BK.ink2,
                                    decoration: TextDecoration.lineThrough,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ],
                    ),
                    const Spacer(),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 14,
                        ),
                      ),
                      onPressed: () => _openCart(context),
                      icon: const Icon(Icons.shopping_cart_rounded, size: 18),
                      label: const Text(
                        'Lihat & bayar',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }

  /// Header pencarian + chip kategori. Tablet: satu baris (search + chip
  /// bersanding) supaya hemat tinggi. Mobile: dua baris (satu baris terlalu
  /// sempit untuk search + chip yang bisa banyak).
  Widget _headerContent(BuildContext context, PosController ctrl) {
    if (context.isTablet) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
        // Search jarang dipakai di kasir → dibuat ringkas (lebar tetap), chip
        // kategori dapat sisa ruang.
        child: Row(
          children: [
            SizedBox(
              width: 264, // +10% agar hint "Cari menu…" tak terpotong & lebih mudah diketuk
              child: _SearchBar(
                value: ctrl.query,
                onChanged: ctrl.setQuery,
                padding: EdgeInsets.zero,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(child: _chips(ctrl)),
          ],
        ),
      );
    }
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        _SearchBar(value: ctrl.query, onChanged: ctrl.setQuery),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
          child: _chips(ctrl),
        ),
      ],
    );
  }

  // Chip disembunyikan bila kategori cuma satu (paritas web) - "Semua" sendirian tak berguna.
  Widget _chips(PosController ctrl) => ctrl.categories.length <= 2 ? const SizedBox.shrink() : SizedBox(
    height: 38,
    child: ListView.separated(
      scrollDirection: Axis.horizontal,
      itemCount: ctrl.categories.length,
      separatorBuilder: (_, _) => const SizedBox(width: 8),
      itemBuilder: (_, i) {
        final cat = ctrl.categories[i];
        final on = ctrl.category == cat;
        return Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: () => ctrl.setCategory(cat),
            borderRadius: BorderRadius.circular(BK.rPill),
            child: Container(
              alignment: Alignment.center,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              decoration: BoxDecoration(
                color: on ? BK.accent : BK.card,
                borderRadius: BorderRadius.circular(BK.rPill),
                border: Border.all(color: on ? BK.accent : BK.line),
              ),
              child: Text(
                cat,
                style: BKText.bodySm.copyWith(
                  fontWeight: FontWeight.w800,
                  color: on ? Colors.white : BK.ink2,
                ),
              ),
            ),
          ),
        );
      },
    ),
  );

  /// Katalog di HP; di tablet katalog + panel cart menetap di kanan (bukan
  /// bottom sheet) - layout POS tablet yang lebih efisien.
  Widget _wrap(BuildContext context, PosController ctrl, Widget catalog) {
    // Dua-panel hanya di tablet + landscape; portrait (termasuk tablet kecil)
    // 1 panel + cart via bilah bawah/sheet agar tak sempit.
    if (!context.isTwoPane) return catalog;
    return Row(
      children: [
        Expanded(child: catalog),
        const VerticalDivider(width: 1, thickness: 1, color: BK.line),
        SizedBox(
          width: 340,
          child: _CartBody(
            onPay: () => _openPayment(context, ctrl),
            onOpenBon: () => _openBon(context, ctrl),
          ),
        ),
      ],
    );
  }

  Future<void> _openCart(BuildContext context) async {
    final ctrl = context.read<PosController>();
    // 'pay' = lanjut ke pembayaran; 'open' = simpan sebagai pesanan terbuka.
    final action = await showAdaptiveSheet<String>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (_) => ChangeNotifierProvider<PosController>.value(
        value: ctrl,
        child: const _CartSheet(),
      ),
    );
    if (!context.mounted) return;
    if (action == 'pay') {
      // Payment dipicu dari context KasirScreen yang stabil (bukan context sheet).
      await _openPayment(context, ctrl);
    } else if (action == 'open') {
      await _openBon(context, ctrl);
    }
  }

  Future<void> _openBon(BuildContext context, PosController ctrl) async {
    final ok = await ctrl.openOrder();
    if (!context.mounted) return;
    // Auto-cetak nota open bill (status "Belum dibayar") bila diaktifkan -
    // paritas jalur bayar. Senyap & non-blok.
    final openedId = ctrl.lastOpenedOrderId;
    if (ok && openedId != null) {
      ctrl.fetchOrder(openedId).then((o) {
        if (context.mounted) autoPrintReceipt(context, PosResult.fromOrder(o, paymentMethod: ''));
      }).catchError((_) {});
    }
    if (!ok) {
      BkToast.error(context, ctrl.checkoutError ?? 'Gagal membuka pesanan');
      return;
    }
    // Momen penting → success screen (centang + bunyi), CTA ke detail bon.
    BkSuccess.show<void>(
      context,
      title: 'Pesanan dibuka',
      message: 'Tersimpan di Pesanan terbuka. Bayar nanti saat pelanggan selesai.',
      actions: [
        if (openedId != null)
          BkSuccessAction(
            'Lihat detail pesanan',
            icon: Icons.receipt_long_rounded,
            onTap: () {
              if (!context.mounted) return;
              Navigator.of(context).push(
                adaptiveRoute(KasirOrderDetailScreen(orderId: openedId)),
              );
            },
          ),
        const BkSuccessAction('Pesanan baru', filled: false),
      ],
    );
  }

  Future<void> _openOpenOrders(BuildContext context) async {
    // Buka hub "Pesanan" yang SAMA dengan destinasi nav bawah: OperationsScreen
    // (Aktif/Riwayat + cari + filter lane) untuk semua mode - OperationsScreen
    // adaptif ke pos_only. Pakai adaptiveRoute (di-cap kContentMaxWidth &
    // ditengahkan) agar lebarnya PERSIS sama dengan saat dibuka dari nav bawah
    // (shell juga meng-cap konten ke kContentMaxWidth), bukan full-width.
    await Navigator.of(context).push(
      adaptiveRoute(const OperationsScreen(showBackButton: true)),
    );
  }

  /// Tambah item menu baru langsung dari kasir (tanpa keluar layar). Dipakai saat
  /// ada pesanan dengan item yang belum terdaftar. Setelah tersimpan, muat ulang
  /// katalog agar item langsung bisa dimasukkan ke keranjang.
  Future<void> _addMenu(BuildContext context) async {
    final ctrl = context.read<PosController>();
    final item = await showAddFnbItemSheet(context);
    if (item != null) await ctrl.load();
  }
}

/// Kotak pencarian menu. TERKONTROL: teks disetir [TextEditingController] yang
/// disinkronkan dengan [value] (query di PosController). Tanpa ini, TextField
/// polos menyimpan teksnya sendiri lepas dari state - saat layar rebuild/berganti
/// layout, teks bisa ter-recycle sehingga kotak tampak kosong padahal filter
/// masih aktif ("nyangkut", grid kosong/sedikit). Sinkron dua arah memungkinkan
/// reset dari luar (mis. pasca-transaksi) dan tombol "bersihkan".
class _SearchBar extends StatefulWidget {
  final String value;
  final ValueChanged<String> onChanged;
  final EdgeInsets padding;
  const _SearchBar({
    required this.value,
    required this.onChanged,
    this.padding = const EdgeInsets.fromLTRB(16, 8, 16, 2),
  });

  @override
  State<_SearchBar> createState() => _SearchBarState();
}

class _SearchBarState extends State<_SearchBar> {
  late final TextEditingController _c = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(covariant _SearchBar old) {
    super.didUpdateWidget(old);
    // Sinkronkan bila query diubah dari LUAR (reset pasca-transaksi dll) tanpa
    // mengganggu kursor saat kasir sedang mengetik (value == teks → no-op).
    if (widget.value != _c.text) {
      _c.value = TextEditingValue(
        text: widget.value,
        selection: TextSelection.collapsed(offset: widget.value.length),
      );
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: widget.padding,
      child: TextField(
        controller: _c,
        onChanged: widget.onChanged,
        textInputAction: TextInputAction.search,
        style: BKText.bodyLgN.copyWith(color: BK.ink),
        decoration: InputDecoration(
          isDense: true,
          hintText: catalogLabels(context.read<AuthController>().businessCategory).searchHint,
          hintStyle: BKText.bodyLgN.copyWith(color: BK.ink3),
          prefixIcon: const Icon(
            Icons.search_rounded,
            color: BK.ink3,
            size: 20,
          ),
          suffixIcon: ValueListenableBuilder<TextEditingValue>(
            valueListenable: _c,
            builder: (_, v, _) => v.text.isEmpty
                ? const SizedBox.shrink()
                : IconButton(
                    tooltip: 'Bersihkan',
                    icon: const Icon(Icons.close_rounded, color: BK.ink3, size: 18),
                    onPressed: () {
                      _c.clear();
                      widget.onChanged('');
                    },
                  ),
          ),
          filled: true,
          // Putih (bukan BK.bg) agar kontras dgn latar halaman - sebelumnya
          // menyatu & nyaris tak terlihat. Senada kartu & chip kategori.
          fillColor: BK.card,
          contentPadding: const EdgeInsets.symmetric(vertical: 10),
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
            borderSide: const BorderSide(color: BK.accent),
          ),
        ),
      ),
    );
  }
}

/// Skeleton loading yang MENIRU katalog kasir (search + chip + grid kartu),
/// bukan skeleton list generik - supaya transisi loading→data tak "meloncat".
/// Padding & grid delegate disamakan dgn layout asli ([_kHeaderHeight], rasio).
class _MenuGridSkeleton extends StatelessWidget {
  const _MenuGridSkeleton();

  @override
  Widget build(BuildContext context) {
    final delegate = context.isTablet
        ? const SliverGridDelegateWithMaxCrossAxisExtent(
            maxCrossAxisExtent:
                160, // seragam dgn grid katalog (±4 kolom di tablet)
            childAspectRatio: 0.80,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
          )
        : const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            childAspectRatio: 0.80,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Search bar (samakan dgn _SearchBar).
        const Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, 2),
          child: BKSkeleton(width: double.infinity, height: 44, radius: BK.rSm),
        ),
        // Chip filter.
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
          child: SizedBox(
            height: 38,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: 4,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, i) => BKSkeleton(
                width: i == 0 ? 68 : 84,
                height: 34,
                radius: BK.rPill,
              ),
            ),
          ),
        ),
        Expanded(
          child: GridView.builder(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
            gridDelegate: delegate,
            itemCount: 8,
            itemBuilder: (_, _) => const _MenuCardSkeleton(),
          ),
        ),
      ],
    );
  }
}

/// Satu kartu skeleton dengan bentuk sama seperti [_MenuCard]: gambar persegi
/// di atas, lalu baris nama & harga.
class _MenuCardSkeleton extends StatelessWidget {
  const _MenuCardSkeleton();

  @override
  Widget build(BuildContext context) {
    return BKCard(
      padding: EdgeInsets.zero,
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Selaras _MenuCard: gambar fleksibel (Expanded) + teks tinggi natural.
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.vertical(
                top: Radius.circular(BK.radius),
              ),
              child: BKSkeleton(
                width: double.infinity,
                height: double.infinity,
                radius: 0,
              ),
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(11, 8, 11, 9),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                BKSkeleton(width: 96, height: 12, radius: 6),
                SizedBox(height: 6),
                BKSkeleton(width: 60, height: 11, radius: 6),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Kartu "Tambah menu" - item terakhir katalog, outline garis putus-putus.
/// Tap → form tambah item F&B langsung dari kasir.
class _AddMenuCard extends StatelessWidget {
  final VoidCallback onTap;
  const _AddMenuCard({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: onTap,
      child: CustomPaint(
        painter: _DashedBorderPainter(
          color: BK.accent.withValues(alpha: 0.55),
          radius: BK.radius,
        ),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: const BoxDecoration(
                  color: BK.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.add_rounded, color: BK.accent, size: 24),
              ),
              const SizedBox(height: 10),
              Text(
                'Tambah menu',
                textAlign: TextAlign.center,
                style: BKText.bodySm.copyWith(
                  color: BK.accent,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Border rounded-rect garis putus-putus (tanpa dependency tambahan).
class _DashedBorderPainter extends CustomPainter {
  final Color color;
  final double radius;
  const _DashedBorderPainter({required this.color, this.radius = 18});

  static const double _dash = 6;
  static const double _gap = 5;
  static const double _stroke = 1.5;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = _stroke;
    final rrect = RRect.fromRectAndRadius(
      Offset.zero & size,
      Radius.circular(radius),
    );
    final src = Path()..addRRect(rrect);
    final dashed = Path();
    for (final metric in src.computeMetrics()) {
      var dist = 0.0;
      while (dist < metric.length) {
        dashed.addPath(
          metric.extractPath(dist, (dist + _dash).clamp(0, metric.length)),
          Offset.zero,
        );
        dist += _dash + _gap;
      }
    }
    canvas.drawPath(dashed, paint);
  }

  @override
  bool shouldRepaint(covariant _DashedBorderPainter old) =>
      old.color != color || old.radius != radius;
}

/// Tambah 1 ke keranjang; tolak + toast bila melebihi stok (paritas web).
/// Menu ber-opsi (Wadah: Gelas/Cup …) → buka pemilih dulu.
Future<void> _tryAdd(BuildContext context, PosController ctrl, MenuItem m) async {
  if (m.hasOptions || m.hasVariants) {
    if (!m.hasVariants) {
      final stockErr = PosController.stockError(m, ctrl.qtyOf(m.id) + 1);
      if (stockErr != null) {
        BkToast.error(context, stockErr);
        return;
      }
    }
    final pick = await showOptionPicker(context, m);
    if (pick == null || !context.mounted) return;
    // Varian terpilih = item sendiri (harga & stok varian, opsi ikut induk).
    final err = ctrl.addWithOptions(m.asVariant(pick.variantId ?? m.id), pick.choiceIds, pick.qty);
    if (err != null) BkToast.error(context, err);
    return;
  }
  final err = ctrl.add(m);
  if (err != null) BkToast.error(context, err);
}

/// Ubah varian/opsi satu baris keranjang (ketuk nama baris).
Future<void> _editLineOptions(BuildContext context, PosController ctrl, CartLine l) async {
  final parentId = l.item.parentId ?? l.item.id;
  final m = (ctrl.menu.data ?? const <MenuItem>[]).where((x) => x.id == parentId).firstOrNull;
  if (m == null || (!m.hasOptions && !m.hasVariants)) return;
  final pick = await showOptionPicker(
    context,
    m,
    initialChoiceIds: l.choiceIds,
    initialQty: l.qty,
    initialVariantId: l.item.id,
  );
  if (pick == null || !context.mounted) return;
  final err = ctrl.replaceLine(l.key, CartLine.withOptions(m.asVariant(pick.variantId ?? m.id), pick.choiceIds, pick.qty));
  if (err != null) BkToast.error(context, err);
}

/// Atur qty satu baris keranjang (menu + kombinasi opsi).
Future<void> _editLineQty(BuildContext context, PosController ctrl, CartLine l) async {
  final qty = await showQtyInput(context, name: l.item.name, current: l.qty);
  if (qty == null || !context.mounted) return;
  final err = ctrl.setLineQty(l.key, qty);
  if (err != null) BkToast.error(context, err);
}

class _MenuCard extends StatelessWidget {
  final MenuItem m;
  const _MenuCard(this.m);

  @override
  Widget build(BuildContext context) {
    // Selector: hanya kartu yang qty-nya berubah yang rebuild - bukan seluruh
    // grid setiap kali cart berubah (add 1 item tak lagi me-rebuild semua kartu).
    return Selector<PosController, int>(
      selector: (_, c) => c.qtyOfCard(m.id),
      builder: (context, qty, _) {
        final ctrl = context.read<PosController>();
        // Seluruh kartu adalah tombol tambah - ketuk di mana pun menambah 1.
        // Kontrol qty ringkas mengambang di sudut gambar (bukan CTA "Tambah"
        // besar yang membuat katalog ramai & tinggi kartu tak seragam).
        return InkWell(
          onTap: () => _tryAdd(context, ctrl, m),
          borderRadius: BorderRadius.circular(BK.radius),
          child: BKCard(
            padding: EdgeInsets.zero,
            border: qty > 0 ? BK.accent : BK.line,
            // Gambar FLEKSIBEL (Expanded) mengisi sisa tinggi sel, teks tinggi
            // natural di bawah → kartu boleh dipendekkan tanpa overflow: gambar
            // yang menyusut, bukan teks yang ke-clip.
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      ClipRRect(
                        borderRadius: const BorderRadius.vertical(
                          top: Radius.circular(BK.radius),
                        ),
                        child: m.hasImage
                            ? CachedNetworkImage(
                                // cache disk → tak re-download tiap scroll/rebuild.
                                imageUrl: cdnImage(m.imageUrl, width: 320),
                                fit: BoxFit.cover,
                                fadeInDuration: const Duration(
                                  milliseconds: 150,
                                ),
                                placeholder: (ctx, _) => _MenuThumbPlaceholder(
                                  loading: true,
                                  label: m.name,
                                ),
                                errorWidget: (ctx, _, _) =>
                                    _MenuThumbPlaceholder(label: m.name),
                              )
                            : _MenuThumbPlaceholder(label: m.name),
                      ),
                      // Kontrol qty di sudut kanan-bawah gambar (di luar ClipRRect
                      // → shadow tak ke-clip): "+" bulat saat 0, stepper pil saat dipilih.
                      Positioned(
                        right: 8,
                        bottom: 8,
                        child: qty == 0
                            ? _addFab(() => _tryAdd(context, ctrl, m))
                            : (m.hasOptions || m.hasVariants)
                            // Ber-opsi: tiap kombinasi = baris sendiri di keranjang;
                            // di kartu cukup jumlah total + tambah (buka pemilih).
                            ? _optionCountPill(qty, () => _tryAdd(context, ctrl, m))
                            : _qtyPill(
                                qty,
                                () => ctrl.remove(m),
                                () => _tryAdd(context, ctrl, m),
                                () => _editCartQty(context, ctrl, m, qty),
                              ),
                      ),
                      // Badge stok (item dilacak atau ber-resep): sisa/menipis/habis.
                      if (m.trackStock || m.hasRecipe)
                        Positioned(left: 8, top: 8, child: _stockBadge(m)),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(11, 8, 11, 9),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        m.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.bodyMd.copyWith(
                          fontWeight: FontWeight.w800,
                          height: 1.1,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        priceRangeLabel(m.price, m.variants, rupiah),
                        style: BKText.bodySm.copyWith(
                          fontWeight: FontWeight.w800,
                          color: BK.accent,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  /// Badge stok kecil di kartu katalog untuk item yang dilacak.
  Widget _stockBadge(MenuItem m) {
    final (Color color, String label) = switch (m.stockStatus) {
      'out' => (BK.crit, 'Habis'),
      'low' => (BK.pend, 'Sisa ${m.qtyLabel}'),
      _ => (BK.live, 'Sisa ${m.qtyLabel}'),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(BK.r20),
      ),
      child: Text(
        label,
        style: BKText.micro.copyWith(
          color: Colors.white,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  /// "+" bulat mengambang - penanda kartu bisa diketuk untuk menambah.
  Widget _optionCountPill(int qty, VoidCallback onAdd) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onAdd,
    child: Container(
      height: 44,
      padding: const EdgeInsets.only(left: 14, right: 10),
      decoration: BoxDecoration(
        color: BK.accent,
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

  Widget _addFab(VoidCallback onTap) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onTap,
    child: Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: BK.accent,
        borderRadius: BorderRadius.circular(BK.rSm),
        boxShadow: const [
          BoxShadow(color: BK.scrim, blurRadius: 8, offset: Offset(0, 3)),
        ],
      ),
      child: const Icon(Icons.add_rounded, color: Colors.white, size: 24),
    ),
  );

  /// Stepper pil [− n +] mengambang saat item sudah di keranjang. Dibungkus
  /// GestureDetector opaque agar ketukan di sela tombol TIDAK tembus ke tap
  /// "tambah" kartu di belakangnya (dulu bikin pencet kurang malah nambah).
  Widget _qtyPill(
    int qty,
    VoidCallback onRemove,
    VoidCallback onAdd,
    VoidCallback onEditQty,
  ) =>
      GestureDetector(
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
                onRemove,
              ),
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: onEditQty,
                child: Container(
                  height: 40,
                  constraints: const BoxConstraints(minWidth: 34),
                  alignment: Alignment.center,
                  child: Text(
                    '$qty',
                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900),
                  ),
                ),
              ),
              _stepBtn(Icons.add, onAdd),
            ],
          ),
        ),
      );

  Widget _stepBtn(IconData i, VoidCallback onTap) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: onTap,
    child: Container(
      width: 40,
      height: 40,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: BK.accent,
        borderRadius: BorderRadius.circular(BK.r10),
      ),
      child: Icon(i, color: Colors.white, size: 20),
    ),
  );
}

class _MenuThumbPlaceholder extends StatelessWidget {
  final bool loading;
  final String label;
  const _MenuThumbPlaceholder({this.loading = false, this.label = ''});

  @override
  Widget build(BuildContext context) {
    // Saat memuat gambar → shimmer (bukan spinner) - lebih halus & konsisten.
    if (loading) {
      return const BKSkeleton(
        width: double.infinity,
        height: double.infinity,
        radius: 0,
      );
    }
    final initials = _placeholderInitials(label);
    return Container(
      // Placeholder biru-muda brand (bukan biru pekat) agar tombol + & harga
      // tetap menonjol - tenang, on-brand, sementara sampai ada foto asli.
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [BK.accentSoft, BK.accent.withValues(alpha: 0.22)],
        ),
      ),
      child: Center(
        child: Text(
          initials,
          style: BKText.h1.copyWith(
            fontWeight: FontWeight.w900,
            color: BK.accent,
            letterSpacing: 1,
          ),
        ),
      ),
    );
  }

  String _placeholderInitials(String name) {
    final words = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty)
        .toList();
    if (words.isEmpty) return 'M';
    if (words.length == 1) {
      final word = words.first;
      if (word.length <= 2) return word.toUpperCase();
      return word.substring(0, 2).toUpperCase();
    }
    final first = words.first[0];
    final second = words[1][0];
    return (first + second).toUpperCase();
  }
}

/// Sheet review keranjang → lanjut ke pembayaran.
/// Sheet cart di HP - pembungkus tipis di atas [_CartBody]. Tombol menutup
/// sheet dengan hasil ('pay'/'open') yang ditangani KasirScreen.
class _CartSheet extends StatelessWidget {
  const _CartSheet();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: _CartBody(
        sheet: true,
        onPay: () => Navigator.of(context).pop('pay'),
        onOpenBon: () => Navigator.of(context).pop('open'),
      ),
    );
  }
}

/// Isi cart bersama - dipakai sheet (HP) & panel samping (tablet). [sheet]
/// menampilkan handle & menumpuk tinggi minimal; panel mengisi tinggi penuh
/// dengan daftar yang menggulir.
class _CartBody extends StatelessWidget {
  const _CartBody({
    this.sheet = false,
    required this.onPay,
    required this.onOpenBon,
  });
  final bool sheet;
  final VoidCallback onPay;
  final VoidCallback onOpenBon;

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PosController>();
    final lines = ctrl.cart;
    final empty = lines.isEmpty;

    final list = empty
        ? const Center(
            child: Padding(
              padding: EdgeInsets.all(28),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.shopping_cart_outlined, size: 34, color: BK.ink3),
                  SizedBox(height: 10),
                  Text(
                    'Keranjang kosong',
                    style: TextStyle(
                      color: BK.ink3,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  SizedBox(height: 4),
                  Text(
                    'Ketuk item di katalog untuk mulai.',
                    textAlign: TextAlign.center,
                    style: BKText.captionN,
                  ),
                ],
              ),
            ),
          )
        : ListView.separated(
            shrinkWrap: sheet,
            physics: sheet ? null : const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            itemCount: lines.length,
            separatorBuilder: (_, _) =>
                const Divider(height: 1, color: BK.line),
            itemBuilder: (_, i) {
              final l = lines[i];
              final sp = splitOptionLabels(l.options);
              final editable = l.options.isNotEmpty || l.item.parentId != null;
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Tingkat 1: nama lebar penuh + total baris.
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(child: Text(l.item.name, style: BKText.bodyStrong)),
                        const SizedBox(width: 8),
                        Text('Rp${rupiah(l.subtotal)}', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                      ],
                    ),
                    // Tingkat 2: pilihan gratis (abu) & berbayar (+nominal).
                    if (sp.free.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(sp.free.join(' · '), style: BKText.captionN),
                      ),
                    for (final p in sp.paid)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Row(children: [
                          Expanded(child: Text('+ ${p.name}', style: BKText.captionN.copyWith(color: BK.ink2))),
                          Text(formatDelta(p.delta * l.qty).replaceFirst('Rp', ''), style: BKText.captionN.copyWith(color: BK.ink2)),
                        ]),
                      ),
                    const SizedBox(height: 6),
                    // Tingkat 3: Ubah (kiri) + stepper (kanan).
                    Row(
                      children: [
                        if (editable)
                          InkWell(
                            onTap: () => _editLineOptions(context, ctrl, l),
                            borderRadius: BorderRadius.circular(BK.rSm),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                              child: Row(mainAxisSize: MainAxisSize.min, children: [
                                const Icon(Icons.edit_outlined, size: 14, color: BK.accent),
                                const SizedBox(width: 4),
                                Text('Ubah', style: BKText.captionN.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                              ]),
                            ),
                          ),
                        const Spacer(),
                        _miniStep(Icons.remove, () => ctrl.decLine(l.key)),
                        GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () => _editLineQty(context, ctrl, l),
                          child: SizedBox(
                            width: 36,
                            height: 36,
                            child: Center(
                              child: Text(
                                '${l.qty}',
                                textAlign: TextAlign.center,
                                style: const TextStyle(fontWeight: FontWeight.w800, color: BK.ink),
                              ),
                            ),
                          ),
                        ),
                        _miniStep(Icons.add, () {
                          final err = ctrl.incLine(l.key);
                          if (err != null) BkToast.error(context, err);
                        }),
                      ],
                    ),
                  ],
                ),
              );
            },
          );

    return ColoredBox(
      color: BK.card,
      child: Column(
        mainAxisSize: sheet ? MainAxisSize.min : MainAxisSize.max,
        children: [
          if (sheet) ...[
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: BK.line,
                borderRadius: BorderRadius.circular(BK.r4),
              ),
            ),
          ],
          Padding(
            padding: EdgeInsets.fromLTRB(18, sheet ? 12 : 16, 12, 4),
            child: Row(
              children: [
                const Text('Keranjang', style: BKText.title),
                if (!empty) ...[
                  const SizedBox(width: 8),
                  Text('${ctrl.cartCount} item', style: BKText.captionN),
                ],
                const Spacer(),
                if (!empty)
                  TextButton(
                    onPressed: () => ctrl.clearCart(),
                    child: const Text(
                      'Kosongkan',
                      style: TextStyle(color: BK.crit),
                    ),
                  ),
              ],
            ),
          ),
          sheet ? Flexible(child: list) : Expanded(child: list),
          const Divider(height: 1, color: BK.line),
          if (!empty) _CustomerRow(ctrl: ctrl),
          if (!empty) _TableRow(ctrl: ctrl),
          if (!empty) _PromoRow(ctrl: ctrl),
          // Redemption loyalti di kasir = program unified tenant. "Reward member"
          // legacy (pra-unified) sudah dicabut. Tukar poin gate pada ketersediaan
          // poin (backend PointsBalance: program poin aktif + saldo cukup).
          if (!empty && ctrl.hasCustomer && (ctrl.pointsAvailable || ctrl.hasPoints))
            _PointsRow(ctrl: ctrl),
          // Tebus hadiah stempel (program stempel, kartu penuh) → diskon in-order.
          if (!empty && ctrl.hasCustomer && (ctrl.rewardAvailable || ctrl.hasReward))
            _RewardRow(ctrl: ctrl),
          // Preview harga fleksibel berjalan diam-diam (tanpa flicker "Memeriksa…"
          // tiap tambah menu). Hanya beri tahu bila preview benar-benar gagal -
          // harga tetap dikonfirmasi saat pesanan dibuat.
          if (!empty && ctrl.priceCheckFailed)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 8, 18, 0),
              child: Text(
                'Harga akhir dikonfirmasi saat pesanan dibuat.',
                style: BKText.captionN.copyWith(color: BK.ink2),
              ),
            ),
          if (ctrl.hasRuleEffect)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 8, 18, 0),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      ctrl.pricePreview!.appliedRules
                          .map((r) => r.name)
                          .join(' • '),
                      style: BKText.captionN.copyWith(color: BK.ink2),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  Text(
                    '${ctrl.pricePreview!.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(ctrl.pricePreview!.ruleDiscount.abs())}',
                    style: BKText.captionN.copyWith(
                      color: ctrl.pricePreview!.ruleDiscount < 0
                          ? BK.live
                          : BK.ink2,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ),
          // Baris ringkasan promo/reward/poin dihapus: nominalnya sudah tampil di
          // baris kontrolnya masing-masing (_PromoRow/_RewardRow/_PointsRow) +
          // Total mencoret harga asal → tak perlu diulang di sini.
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 6),
            child: Row(
              children: [
                const Text('Total', style: BKText.bodyMdN),
                const Spacer(),
                if (ctrl.hasRuleEffect || ctrl.hasPromo || ctrl.hasReward || ctrl.hasPoints) ...[
                  Text(
                    'Rp${rupiah(ctrl.cartTotal)}',
                    style: BKText.bodyMdN.copyWith(
                      color: BK.ink2,
                      decoration: TextDecoration.lineThrough,
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                Text('Rp${rupiah(ctrl.effectiveTotal)}', style: BKText.h2),
              ],
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
              child: Row(
                children: [
                  Expanded(
                    flex: 2,
                    child: SizedBox(
                      height: 50,
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: BK.ink,
                          padding: EdgeInsets.zero,
                          side: const BorderSide(color: BK.line),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.r14),
                          ),
                        ),
                        onPressed: empty ? null : onOpenBon,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            'Buka bon',
                            style: BKText.titleSm.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 3,
                    child: SizedBox(
                      height: 50,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accent,
                          padding: EdgeInsets.zero,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.r14),
                          ),
                        ),
                        onPressed: empty ? null : onPay,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            'Ke pembayaran',
                            style: BKText.titleSm.copyWith(
                              fontWeight: FontWeight.w800,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _miniStep(IconData i, VoidCallback onTap) => InkWell(
    onTap: onTap,
    borderRadius: BorderRadius.circular(BK.r8),
    child: Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(
        color: BK.bg,
        borderRadius: BorderRadius.circular(BK.r8),
        border: Border.all(color: BK.line),
      ),
      child: Icon(i, size: 18, color: BK.ink),
    ),
  );
}

/// Baris pelanggan opsional di keranjang kasir. Kosong → tombol "Tambah
/// pelanggan"; terisi → chip nama + tombol hapus. Ketuk untuk buka picker.
class _CustomerRow extends StatelessWidget {
  const _CustomerRow({required this.ctrl});
  final PosController ctrl;

  @override
  Widget build(BuildContext context) {
    final has = ctrl.hasCustomer;
    final label = has
        ? (ctrl.customerName?.isNotEmpty == true
              ? ctrl.customerName!
              : (ctrl.customerPhone ?? 'Pelanggan'))
        : 'Tambah pelanggan (opsional)';
    return InkWell(
      onTap: () => _openCustomerPicker(context, ctrl),
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.fromLTRB(18, 8, 12, 8),
        alignment: Alignment.centerLeft,
        child: Row(
          children: [
            Icon(
              has ? Icons.person_rounded : Icons.person_add_alt_1_outlined,
              size: 18,
              color: has ? BK.accent : BK.ink3,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(
                      color: has ? BK.ink : BK.ink2,
                    ),
                  ),
                  if (has &&
                      ctrl.customerPhone?.isNotEmpty == true &&
                      ctrl.customerName?.isNotEmpty == true)
                    Text(ctrl.customerPhone!, style: BKText.hintN),
                ],
              ),
            ),
            if (has)
              IconButton(
                tooltip: 'Hapus pelanggan',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                onPressed: ctrl.clearCustomer,
              )
            else
              const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ],
        ),
      ),
    );
  }
}

/// Baris promo opsional di keranjang kasir. Kosong → tombol "Pakai promo";
/// terpasang → kode + potongan + tombol lepas. Ketuk untuk buka input kode.
class _PromoRow extends StatelessWidget {
  const _PromoRow({required this.ctrl});
  final PosController ctrl;

  @override
  Widget build(BuildContext context) {
    final has = ctrl.hasPromo;
    return InkWell(
      onTap: has ? null : () => _openPromoSheet(context, ctrl),
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.fromLTRB(18, 8, 12, 8),
        alignment: Alignment.centerLeft,
        child: Row(
          children: [
            Icon(
              has ? Icons.local_offer_rounded : Icons.local_offer_outlined,
              size: 18,
              color: has ? BK.accent : BK.ink3,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    has
                        ? ctrl.promoLabel
                        : 'Pakai promo',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(
                      color: has ? BK.ink : BK.ink2,
                    ),
                  ),
                  if (has && ctrl.promoDiscount > 0)
                    Text('− Rp${rupiah(ctrl.promoDiscount)}',
                        style: BKText.hintN.copyWith(color: BK.live)),
                ],
              ),
            ),
            if (has)
              ctrl.promoBusy
                  ? const Padding(
                      padding: EdgeInsets.all(12),
                      child: SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    )
                  : IconButton(
                      tooltip: 'Lepas promo',
                      visualDensity: VisualDensity.compact,
                      icon: const Icon(Icons.close_rounded,
                          size: 18, color: BK.ink3),
                      onPressed: () => ctrl.clearCartPromo(),
                    )
            else
              const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ],
        ),
      ),
    );
  }
}

Future<void> _openPromoSheet(BuildContext context, PosController ctrl) async {
  await _showPosPicker<void>(
    context,
    builder: (dialog) => _PosPromoSheet(ctrl: ctrl, dialog: dialog),
  );
}

/// Sheet pilih promo untuk keranjang kasir: daftar promo yang tersedia (tanpa
/// ketik kode), input kode manual jadi opsi terakhir. Validasi final di server
/// saat dipasang (order pending dibuat lebih dulu); diskon tercermin di total.
class _PosPromoSheet extends StatelessWidget {
  const _PosPromoSheet({required this.ctrl, this.dialog = false});
  final PosController ctrl;
  final bool dialog;

  @override
  Widget build(BuildContext context) {
    // Promo XOR reward/poin: server menolak bila salah satunya sedang dipakai.
    final blocked = ctrl.hasReward
        ? 'Reward membership sedang dipakai, lepas reward dulu untuk memakai promo.'
        : ctrl.hasPoints
            ? 'Tukar poin sedang dipakai, lepas poin dulu untuk memakai promo.'
            : null;
    return PosPromoPicker(
      dialog: dialog,
      blockedReason: blocked,
      load: () => ctrl.availablePromos(ctrl.cartTotal, customerId: ctrl.customerId),
      onApply: (code) async {
        final ok = await ctrl.applyCartPromo(code);
        return ok ? null : (ctrl.promoError ?? 'Kode promo tidak valid');
      },
    );
  }
}

/// Baris tukar poin loyalti di keranjang kasir (Fase 1b). Hanya tampil bila
/// pelanggan punya saldo poin. Kosong → "Tukar poin"; terpasang → potongan +
/// tombol lepas. Poin XOR promo/reward.
class _PointsRow extends StatelessWidget {
  const _PointsRow({required this.ctrl});
  final PosController ctrl;

  Future<void> _open(BuildContext context) async {
    await _showPosPicker<void>(
      context,
      builder: (dialog) => _PosPointsSheet(ctrl: ctrl, dialog: dialog),
    );
  }

  @override
  Widget build(BuildContext context) {
    final has = ctrl.hasPoints;
    return InkWell(
      onTap: (has || ctrl.pointsBusy) ? null : () => _open(context),
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.fromLTRB(18, 8, 12, 8),
        alignment: Alignment.centerLeft,
        child: Row(
          children: [
            Icon(
              has ? Icons.stars_rounded : Icons.stars_outlined,
              size: 18,
              color: has ? BK.accent : BK.ink3,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    has ? 'Tukar ${ctrl.pointsUsed} poin' : 'Tukar poin',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(
                      color: has ? BK.ink : BK.ink2,
                    ),
                  ),
                  if (has && ctrl.pointsDiscount > 0)
                    Text('− Rp${rupiah(ctrl.pointsDiscount)}',
                        style: BKText.hintN.copyWith(color: BK.live))
                  else if (!has && ctrl.pointsBalance > 0)
                    Text('Saldo ${ctrl.pointsBalance} poin',
                        style: BKText.hintN.copyWith(color: BK.ink3)),
                ],
              ),
            ),
            if (ctrl.pointsBusy)
              const Padding(
                padding: EdgeInsets.all(12),
                child: SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              )
            else if (has)
              IconButton(
                tooltip: 'Lepas tukar poin',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                onPressed: () => ctrl.clearCartPoints(),
              )
            else
              const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ],
        ),
      ),
    );
  }
}

/// Baris tebus hadiah stempel (program stempel, kartu penuh) → diskon in-order.
/// Satu ketuk (tak perlu sheet). Terpasang → potongan + tombol lepas.
class _RewardRow extends StatelessWidget {
  const _RewardRow({required this.ctrl});
  final PosController ctrl;

  @override
  Widget build(BuildContext context) {
    final has = ctrl.hasReward;
    Future<void> apply() async {
      final ok = await ctrl.applyCartReward();
      if (!ok && context.mounted && ctrl.rewardError != null) {
        BkToast.info(context, 'Gagal tebus hadiah', subtitle: ctrl.rewardError);
      }
    }

    return InkWell(
      onTap: (has || ctrl.rewardBusy) ? null : apply,
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.fromLTRB(18, 8, 12, 8),
        alignment: Alignment.centerLeft,
        child: Row(
          children: [
            Icon(has ? Icons.card_giftcard_rounded : Icons.card_giftcard_outlined,
                size: 18, color: has ? BK.gold : BK.ink3),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    has
                        ? 'Hadiah dipakai'
                        : (ctrl.rewardLabel.isNotEmpty ? 'Tebus: ${ctrl.rewardLabel}' : 'Tebus hadiah'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(color: has ? BK.ink : BK.ink2),
                  ),
                  if (has && ctrl.rewardDiscount > 0)
                    Text('− Rp${rupiah(ctrl.rewardDiscount)}',
                        style: BKText.hintN.copyWith(color: BK.live))
                  else if (!has && ctrl.rewardValue > 0)
                    Text('Kartu penuh · ≈ Rp${rupiah(ctrl.rewardValue)}',
                        style: BKText.hintN.copyWith(color: BK.gold)),
                ],
              ),
            ),
            if (ctrl.rewardBusy)
              const Padding(
                padding: EdgeInsets.all(12),
                child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
              )
            else if (has)
              IconButton(
                tooltip: 'Lepas hadiah',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                onPressed: () => ctrl.clearCartReward(),
              )
            else
              const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ],
        ),
      ),
    );
  }
}

/// Sheet input jumlah poin yang ditukar. Server membatasi ke saldo & subtotal.
class _PosPointsSheet extends StatefulWidget {
  const _PosPointsSheet({required this.ctrl, this.dialog = false});
  final PosController ctrl;
  final bool dialog;

  @override
  State<_PosPointsSheet> createState() => _PosPointsSheetState();
}

class _PosPointsSheetState extends State<_PosPointsSheet> {
  late final TextEditingController _ptsCtrl;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    // Default: tawarkan pakai seluruh saldo (server tetap membatasi ke subtotal).
    final bal = widget.ctrl.pointsBalance;
    _ptsCtrl = TextEditingController(text: bal > 0 ? '$bal' : '');
  }

  @override
  void dispose() {
    _ptsCtrl.dispose();
    super.dispose();
  }

  Future<void> _apply() async {
    final points = int.tryParse(_ptsCtrl.text.trim()) ?? 0;
    if (points <= 0) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final ok = await widget.ctrl.applyCartPoints(points);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
    } else {
      setState(() {
        _busy = false;
        _error = widget.ctrl.pointsError ?? 'Gagal menukar poin';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final rp = widget.ctrl.pointsRpPerPoint;
    final bal = widget.ctrl.pointsBalance;
    return Container(
      decoration: BoxDecoration(
        color: BK.bg,
        borderRadius: widget.dialog
            ? BorderRadius.circular(BK.r14)
            : const BorderRadius.vertical(top: Radius.circular(20)),
      ),
      padding: EdgeInsets.fromLTRB(
        18,
        16,
        18,
        16 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Tukar poin', style: BKText.title),
          const SizedBox(height: 4),
          Text(
            'Saldo $bal poin • 1 poin = Rp${rupiah(rp)}. Poin yang melebihi tagihan tidak dipotong.',
            style: BKText.captionN,
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _ptsCtrl,
            autofocus: true,
            keyboardType: TextInputType.number,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _busy ? null : _apply(),
            decoration: InputDecoration(
              hintText: 'Jumlah poin',
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              isDense: true,
              filled: true,
              fillColor: BK.card2,
              prefixIcon:
                  const Icon(Icons.stars_outlined, size: 18, color: BK.ink3),
              contentPadding:
                  const EdgeInsets.symmetric(vertical: 13, horizontal: 12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: BorderSide.none,
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: BorderSide.none,
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: const BorderSide(color: BK.accent, width: 1.4),
              ),
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: BKText.captionN.copyWith(color: BK.crit)),
          ],
          const SizedBox(height: 14),
          BKButton.primary('Tukar poin',
              expand: true, size: BKSize.lg, loading: _busy, onPressed: _apply),
        ],
      ),
    );
  }
}

/// Baris meja opsional di keranjang kasir. Hanya dirender bila tenant punya
/// minimal satu meja aktif (`/tables`) - tenant tanpa meja tak melihat opsi ini.
/// Kosong → tombol "Tambah meja"; terisi → chip label meja + tombol hapus.
class _TableRow extends StatefulWidget {
  const _TableRow({required this.ctrl});
  final PosController ctrl;

  @override
  State<_TableRow> createState() => _TableRowState();
}

class _TableRowState extends State<_TableRow> {
  List<TenantTable>? _tables; // null = memuat; [] = tak ada meja aktif

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  Future<void> _fetch() async {
    try {
      final list = await context.read<TablesAdminRepository>().list();
      if (mounted)
        setState(() => _tables = list.where((t) => t.isActive).toList());
    } catch (_) {
      // Gagal muat (mis. tak berizin fnb) → baris tak ditampilkan, senyap.
      if (mounted) setState(() => _tables = const []);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tables = _tables;
    // Sembunyikan total selama memuat & bila tenant tak punya meja aktif.
    if (tables == null || tables.isEmpty) return const SizedBox.shrink();

    final ctrl = context.watch<PosController>();
    final has = ctrl.hasTable;
    final label = has
        ? (ctrl.tableLabel?.isNotEmpty == true ? formatTableLabel(ctrl.tableLabel!) : 'Meja')
        : 'Tambah meja (opsional)';
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Divider(height: 1, indent: 46, color: BK.line),
        InkWell(
          onTap: () => _openTablePicker(context, ctrl, tables),
          child: Container(
            constraints: const BoxConstraints(minHeight: 52),
            padding: const EdgeInsets.fromLTRB(18, 8, 12, 8),
            alignment: Alignment.centerLeft,
            child: Row(
              children: [
                Icon(
                  has
                      ? Icons.table_restaurant_rounded
                      : Icons.table_restaurant_outlined,
                  size: 18,
                  color: has ? BK.accent : BK.ink3,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(
                      color: has ? BK.ink : BK.ink2,
                    ),
                  ),
                ),
                if (has)
                  IconButton(
                    tooltip: 'Hapus meja',
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(
                      Icons.close_rounded,
                      size: 18,
                      color: BK.ink3,
                    ),
                    onPressed: ctrl.clearTable,
                  )
                else
                  const Icon(
                    Icons.chevron_right_rounded,
                    size: 20,
                    color: BK.ink3,
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Presenter picker POS yang sadar-form-factor: di tablet tampil sebagai dialog
/// terpusat & sempit (bottom sheet full-width terlihat kosong/janggal di layar
/// lebar); di HP tetap bottom sheet. [builder] menerima `dialog` agar konten
/// menyesuaikan chrome (handle & sudut membulat).
Future<T?> _showPosPicker<T>(
  BuildContext context, {
  required Widget Function(bool dialog) builder,
}) {
  if (context.isTablet) {
    return showDialog<T>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: 0.45),
      builder: (_) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 28),
        clipBehavior: Clip.none,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: builder(true),
        ),
      ),
    );
  }
  return showAdaptiveSheet<T>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => builder(false),
  );
}

Future<void> _openTablePicker(
  BuildContext context,
  PosController ctrl,
  List<TenantTable> tables,
) async {
  await _showPosPicker<void>(
    context,
    builder: (dialog) =>
        _PosTableSheet(ctrl: ctrl, tables: tables, dialog: dialog),
  );
}

/// Sheet pilih meja untuk order kasir - daftar meja aktif tenant. Opsional:
/// bisa ditutup tanpa memilih. Tak ada create di sini (kelola meja di admin).
/// Sheet pilih meja - baris full-width (tap target lega), tinggi sheet
/// menyesuaikan isi (tak melompong saat meja sedikit) & scroll bila banyak.
/// Baris terpilih ter-highlight aksen. Ketuk = pilih & tutup.
class _PosTableSheet extends StatelessWidget {
  const _PosTableSheet({
    required this.ctrl,
    required this.tables,
    this.dialog = false,
  });
  final PosController ctrl;
  final List<TenantTable> tables;
  final bool dialog;

  @override
  Widget build(BuildContext context) {
    final maxList = MediaQuery.of(context).size.height * (dialog ? 0.5 : 0.55);
    return Container(
      decoration: BoxDecoration(
        color: BK.bg,
        borderRadius: dialog
            ? BorderRadius.circular(BK.r20)
            : const BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      clipBehavior: Clip.antiAlias,
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (!dialog) ...[
              const SizedBox(height: 10),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: BK.line,
                  borderRadius: BorderRadius.circular(BK.r4),
                ),
              ),
            ] else
              const SizedBox(height: 18),
            Padding(
              padding: EdgeInsets.fromLTRB(20, 14, 20, 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Pilih meja',
                      style: BKText.t17.copyWith(fontWeight: FontWeight.w900),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Lampirkan ke pesanan, opsional',
                      style: BKText.bodySmN,
                    ),
                  ],
                ),
              ),
            ),
            Flexible(
              child: Container(
                margin: const EdgeInsets.fromLTRB(16, 4, 16, 4),
                constraints: BoxConstraints(maxHeight: maxList),
                child: GridView.builder(
                  shrinkWrap: true,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 2,
                    vertical: 2,
                  ),
                  gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                    maxCrossAxisExtent: 108,
                    mainAxisExtent: 60,
                    crossAxisSpacing: 10,
                    mainAxisSpacing: 10,
                  ),
                  itemCount: tables.length,
                  itemBuilder: (_, i) {
                    final t = tables[i];
                    final selected = ctrl.tableId == t.id;
                    return _TableChipTile(
                      label: t.label.isEmpty ? '-' : formatTableLabel(t.label),
                      selected: selected,
                      onTap: () {
                        ctrl.setTable(id: t.id, label: t.label);
                        Navigator.of(context).pop();
                      },
                    );
                  },
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
              child: SizedBox(
                width: double.infinity,
                child: ctrl.hasTable
                    ? OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: BK.crit,
                          side: const BorderSide(color: BK.line),
                          minimumSize: const Size.fromHeight(50),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.r14),
                          ),
                        ),
                        onPressed: () {
                          ctrl.clearTable();
                          Navigator.of(context).pop();
                        },
                        icon: const Icon(Icons.link_off_rounded, size: 18),
                        label: const Text(
                          'Lepas meja',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                      )
                    : TextButton(
                        style: TextButton.styleFrom(
                          foregroundColor: BK.ink3,
                          minimumSize: const Size.fromHeight(46),
                        ),
                        onPressed: () => Navigator.of(context).pop(),
                        child: const Text(
                          'Nanti saja',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Chip meja untuk grid: ikon + label meja, ter-highlight aksen bila terpilih.
/// Grid dipilih (bukan list satu-kolom) agar banyak meja terlihat sekaligus &
/// cepat di-tap di POS.
class _TableChipTile extends StatelessWidget {
  const _TableChipTile({
    required this.label,
    required this.selected,
    required this.onTap,
  });
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? BK.accent : BK.card,
      borderRadius: BorderRadius.circular(BK.r14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.r14),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: selected ? BK.accent : BK.line),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.table_restaurant_rounded,
                size: 18,
                color: selected ? Colors.white : BK.accent,
              ),
              const SizedBox(height: 3),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: BKText.bodyMd.copyWith(
                  fontWeight: FontWeight.w800,
                  color: selected ? Colors.white : BK.ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

Future<void> _openCustomerPicker(
  BuildContext context,
  PosController ctrl,
) async {
  final repo = context.read<CustomersRepository>();
  await _showPosPicker<void>(
    context,
    builder: (dialog) =>
        _PosCustomerSheet(ctrl: ctrl, repo: repo, dialog: dialog),
  );
}

/// Sheet pilih/tambah pelanggan untuk order kasir. Daftar existing (cari
/// nama/HP) + form pelanggan baru (nama+HP → find-or-create by phone di server).
class _PosCustomerSheet extends StatefulWidget {
  const _PosCustomerSheet({
    required this.ctrl,
    required this.repo,
    this.dialog = false,
  });
  final PosController ctrl;
  final CustomersRepository repo;
  final bool dialog;

  @override
  State<_PosCustomerSheet> createState() => _PosCustomerSheetState();
}

class _PosCustomerSheetState extends State<_PosCustomerSheet> {
  List<Customer>? _all;
  String? _error;
  String _q = '';
  Timer? _debounce;
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    super.dispose();
  }

  // Cari di server (30 teratas) - tak memuat semua pelanggan.
  Future<void> _fetch() async {
    final q = _q;
    try {
      final list = (await widget.repo.page(q: q.trim(), sort: 'frequent', limit: 30)).items;
      if (q != _q) return;
      if (mounted) setState(() => _all = list);
    } catch (e) {
      if (mounted)
        setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
    }
  }

  void _pickExisting(Customer c) {
    widget.ctrl.setCustomer(id: c.id, name: c.name, phone: c.phone);
    Navigator.of(context).pop();
  }

  void _useNew() {
    final name = _nameCtrl.text.trim();
    final phone = _phoneCtrl.text.trim();
    if (phone.isEmpty) {
      BkToast.info(
        context,
        'Nomor HP wajib',
        subtitle: 'Isi nomor HP pelanggan baru.',
      );
      return;
    }
    widget.ctrl.setCustomer(name: name, phone: phone);
    Navigator.of(context).pop();
  }

  bool _newOpen = false; // form pelanggan baru (sekunder) terbuka?

  InputDecoration _dec(String hint, IconData icon) => InputDecoration(
    hintText: hint,
    hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
    isDense: true,
    filled: true,
    fillColor: BK.card2,
    prefixIcon: Icon(icon, size: 18, color: BK.ink3),
    contentPadding: const EdgeInsets.symmetric(vertical: 13, horizontal: 12),
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(BK.rSm),
      borderSide: BorderSide.none,
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(BK.rSm),
      borderSide: BorderSide.none,
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(BK.rSm),
      borderSide: const BorderSide(color: BK.accent, width: 1.4),
    ),
  );

  Widget _emptyState(IconData icon, String title, {String? hint}) => Padding(
    padding: const EdgeInsets.fromLTRB(28, 24, 28, 32),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 40, color: BK.ink3),
        const SizedBox(height: 12),
        Text(
          title,
          textAlign: TextAlign.center,
          style: BKText.bodyStrong.copyWith(
            fontWeight: FontWeight.w600,
            color: BK.ink2,
          ),
        ),
        if (hint != null) ...[
          const SizedBox(height: 4),
          Text(hint, textAlign: TextAlign.center, style: BKText.captionN),
        ],
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final q = _q.trim().toLowerCase();
    final items = (_all ?? [])
        .where(
          (c) =>
              q.isEmpty ||
              c.name.toLowerCase().contains(q) ||
              c.phone.contains(q),
        )
        .toList();
    final phoneOk = _phoneCtrl.text.trim().isNotEmpty;
    final maxSheet =
        MediaQuery.of(context).size.height * (widget.dialog ? 0.8 : 0.88);
    return Container(
      decoration: BoxDecoration(
        color: BK.bg,
        borderRadius: widget.dialog
            ? BorderRadius.circular(BK.r20)
            : const BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      clipBehavior: Clip.antiAlias,
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxSheet),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (!widget.dialog) ...[
              const SizedBox(height: 10),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: BK.line,
                  borderRadius: BorderRadius.circular(BK.r4),
                ),
              ),
            ] else
              const SizedBox(height: 16),
            Padding(
              padding: EdgeInsets.fromLTRB(18, 12, 18, 2),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Pelanggan',
                      style: BKText.title.copyWith(fontWeight: FontWeight.w900),
                    ),
                    SizedBox(height: 1),
                    Text(
                      'Lampirkan ke pesanan, opsional',
                      style: BKText.captionN,
                    ),
                  ],
                ),
              ),
            ),
            // Aksi utama: cari & pilih pelanggan tersimpan.
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: TextField(
                onChanged: (v) {
                  setState(() => _q = v);
                  _debounce?.cancel();
                  _debounce = Timer(const Duration(milliseconds: 250), _fetch);
                },
                decoration: _dec('Cari nama atau No. HP', Icons.search_rounded),
              ),
            ),
            Flexible(
              child: _error != null
                  ? _emptyState(Icons.error_outline_rounded, _error!)
                  : _all == null
                  ? const SizedBox(
                      height: 140,
                      child: Center(
                        child: CircularProgressIndicator(color: BK.accent),
                      ),
                    )
                  : items.isEmpty
                  ? _emptyState(
                      q.isEmpty
                          ? Icons.people_outline_rounded
                          : Icons.search_off_rounded,
                      q.isEmpty
                          ? 'Belum ada pelanggan tersimpan.'
                          : 'Tak ada pelanggan cocok.',
                      hint: q.isEmpty
                          ? 'Tambahkan lewat "Pelanggan baru" di bawah.'
                          : null,
                    )
                  : Container(
                      margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                      decoration: BoxDecoration(
                        color: BK.card,
                        borderRadius: BorderRadius.circular(BK.r16),
                        border: Border.all(color: BK.line),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: ListView.separated(
                        shrinkWrap: true,
                        padding: EdgeInsets.zero,
                        itemCount: items.length,
                        separatorBuilder: (_, _) => const Divider(
                          height: 1,
                          indent: 60,
                          color: BK.line,
                        ),
                        itemBuilder: (_, i) {
                          final c = items[i];
                          return ListTile(
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 2,
                            ),
                            leading: CircleAvatar(
                              backgroundColor: BK.accentSoft,
                              child: Text(
                                (c.name.isNotEmpty ? c.name[0] : '?')
                                    .toUpperCase(),
                                style: const TextStyle(
                                  color: BK.accent,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            title: Text(
                              c.name.isEmpty ? 'Tanpa nama' : c.name,
                              style: BKText.bodyLg.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            subtitle: c.phone.isEmpty
                                ? null
                                : Text(c.phone, style: BKText.captionN),
                            trailing: const Icon(
                              Icons.chevron_right_rounded,
                              color: BK.ink3,
                            ),
                            onTap: () => _pickExisting(c),
                          );
                        },
                      ),
                    ),
            ),
            // Aksi sekunder: tambah pelanggan baru (tersembunyi sampai diketuk agar
            // daftar tersimpan tetap jadi fokus utama).
            const Divider(height: 1, color: BK.line),
            SafeArea(
              top: false,
              child: AnimatedSize(
                duration: const Duration(milliseconds: 180),
                curve: Curves.easeOut,
                child: _newOpen
                    ? Padding(
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    'Pelanggan baru',
                                    style: BKText.bodyMd.copyWith(
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                                GestureDetector(
                                  onTap: () => setState(() => _newOpen = false),
                                  child: const Icon(
                                    Icons.close_rounded,
                                    size: 18,
                                    color: BK.ink3,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _nameCtrl,
                              textCapitalization: TextCapitalization.words,
                              decoration: _dec(
                                'Nama (opsional)',
                                Icons.badge_outlined,
                              ),
                            ),
                            const SizedBox(height: 8),
                            TextField(
                              controller: _phoneCtrl,
                              keyboardType: TextInputType.phone,
                              onChanged: (_) => setState(() {}),
                              decoration: _dec(
                                'No. HP (wajib)',
                                Icons.phone_outlined,
                              ),
                            ),
                            const SizedBox(height: 10),
                            SizedBox(
                              width: double.infinity,
                              child: FilledButton.icon(
                                style: FilledButton.styleFrom(
                                  backgroundColor: BK.accent,
                                  minimumSize: const Size.fromHeight(46),
                                ),
                                onPressed: phoneOk ? _useNew : null,
                                icon: const Icon(Icons.check_rounded, size: 18),
                                label: const Text(
                                  'Gunakan pelanggan ini',
                                  style: TextStyle(fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                          ],
                        ),
                      )
                    : Padding(
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: BK.accent,
                            side: const BorderSide(color: BK.line),
                            minimumSize: const Size.fromHeight(46),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(BK.rSm),
                            ),
                          ),
                          onPressed: () => setState(() => _newOpen = true),
                          icon: const Icon(
                            Icons.person_add_alt_1_rounded,
                            size: 18,
                          ),
                          label: const Text(
                            'Pelanggan baru',
                            style: TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> _openPayment(BuildContext context, PosController ctrl) async {
  if (ctrl.cartCount == 0) return;
  // Order belum dibuat di titik ini - dibuat saat konfirmasi bayar, jadi
  // menutup sheet tanpa bayar tidak meninggalkan order menggantung.
  final outcome = await showAdaptiveSheet<PosPaymentOutcome>(
    context: context,
    backgroundColor: BK.card,
    isScrollControlled: true,
    // Batasi lebar di layar lebar (tablet) → sheet ter-center, tak melar penuh.
    // Di HP lebar layar < 520 jadi tak berpengaruh.
    constraints: const BoxConstraints(maxWidth: 520),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
    ),
    builder: (_) => ChangeNotifierProvider<PosController>.value(
      value: ctrl,
      child: PosPaymentSheet(
        total: ctrl.effectiveTotal,
        methods: ctrl.paymentMethods,
      ),
    ),
  );
  if (outcome == null || !context.mounted) return;
  // Pembayaran lunas memotong stok di server → segarkan grid menu agar badge
  // "Sisa N porsi" ikut turun (senyap, tak mengedipkan daftar).
  ctrl.load(silent: true);
  if (outcome.keptOpen) {
    BkToast.success(
      context,
      'Pembayaran tercatat',
      subtitle: 'Bon tetap terbuka di Pesanan terbuka.',
    );
  } else {
    // Struk ditampilkan dari context KasirScreen yang stabil setelah sheet tertutup.
    final result = ctrl.lastResult;
    if (result != null) _showResult(context, ctrl, result);
  }
}

void _showResult(BuildContext context, PosController ctrl, PosResult r) {
  final pending = r.awaitingVerification;
  final isCash = !pending && r.cashReceived != null;

  // Kartu rincian dipakai di sheet (pending) maupun success screen (lunas).
  final detail = BKCard(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
    child: Column(
      children: [
        _resultRow('Total belanja', 'Rp${rupiah(r.total)}'),
        if (isCash) ...[
          const Divider(height: 1, color: BK.line),
          _resultRow('Tunai diterima', 'Rp${rupiah(r.cashReceived!)}'),
          const Divider(height: 1, color: BK.line),
          _resultRow('Kembalian', 'Rp${rupiah(r.change)}', strong: true),
        ],
      ],
    ),
  );

  if (pending) {
    // Menunggu verifikasi → sheet info (umpan balik ringan, bukan momen menang).
    BkStatus.sheet<void>(
      context,
      kind: BkStatusKind.info,
      title: 'Menunggu verifikasi',
      message: 'Order ${r.orderNumber} · menunggu konfirmasi pembayaran',
      primaryLabel: 'Selesai',
      content: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 18),
            decoration: BoxDecoration(
              color: BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.rLg),
            ),
            child: Column(
              children: [
                Text(
                  'Total dibayar',
                  style: BKText.bodySm.copyWith(
                    fontWeight: FontWeight.w700,
                    color: BK.accent,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Rp${rupiah(r.total)}',
                  style: const TextStyle(
                    fontSize: 30,
                    fontWeight: FontWeight.w900,
                    color: BK.accent,
                    height: 1.1,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          detail,
        ],
      ),
    ).whenComplete(() => ctrl.clearResult());
    return;
  }

  // Pembayaran lunas → "momen menang" + opsi cetak nota (auto & manual).
  // Logika dibagikan dengan jalur tutup bon terbuka (lihat receipt_actions).
  presentPosSuccess(context, r, onDone: () => ctrl.clearResult());
}

/// Ikon Kas dengan badge status sesi: titik hijau saat sesi terbuka, badge
/// merah saat sesi basi (dibuka kemarin, belum ditutup). Tanpa sesi → polos.
class _CashAction extends StatelessWidget {
  final CashSession? session;
  final VoidCallback onTap;
  const _CashAction({required this.session, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final open = session != null;
    final stale = session?.stale == true;
    final dotColor = stale ? BK.crit : (open ? BK.live : null);
    return IconButton(
      tooltip: stale
          ? 'Sesi kas belum ditutup'
          : (open ? 'Kas: sesi terbuka' : 'Kas'),
      onPressed: onTap,
      icon: Stack(
        clipBehavior: Clip.none,
        children: [
          const Icon(Icons.account_balance_wallet_outlined, color: BK.ink),
          if (dotColor != null)
            Positioned(
              right: -2,
              top: -2,
              child: Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  color: dotColor,
                  shape: BoxShape.circle,
                  border: Border.all(color: BK.bg, width: 1.5),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

Widget _resultRow(String k, String v, {bool strong = false}) => Padding(
  padding: const EdgeInsets.symmetric(vertical: 9),
  child: Row(
    children: [
      Text(
        k,
        style: TextStyle(
          fontSize: 13,
          color: strong ? BK.ink : BK.ink2,
          fontWeight: strong ? FontWeight.w700 : FontWeight.w500,
        ),
      ),
      const Spacer(),
      Text(
        v,
        style: TextStyle(
          fontSize: strong ? 15.5 : 13.5,
          fontWeight: strong ? FontWeight.w900 : FontWeight.w700,
          color: BK.ink,
        ),
      ),
    ],
  ),
);
