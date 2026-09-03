import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:provider/provider.dart';
import '../theme.dart';
import '../utils/cdn_image.dart';
import '../ui/toast.dart';
import '../ui/responsive.dart';
import '../ui/status.dart';
import '../ui/mascot.dart';
import '../models/menu_item.dart';
import '../models/cash.dart';
import '../ui/receipt_actions.dart';
import '../state/pos_controller.dart';
import '../state/cash_controller.dart';
import '../state/auth_controller.dart';
import 'kasir_open_orders.dart';
import 'pos_payment_sheet.dart';
import 'cash_session_sheet.dart';
import '../widgets/adaptive_page.dart';

/// Perkiraan tinggi header (search + chip) — dipakai sebagai padding atas grid
/// agar item pertama tak tertutup header yang mengambang.
const double _kHeaderHeight = 112;

class KasirScreen extends StatefulWidget with FullWidthPage {
  const KasirScreen({super.key});
  @override
  State<KasirScreen> createState() => _KasirScreenState();
}

class _KasirScreenState extends State<KasirScreen> {
  bool _headerVisible = true;
  bool _promptedStaleSession = false; // cegah prompt sesi basi berulang

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final c = context.read<PosController>();
      // Selalu refresh saat kasir dibuka supaya item F&B yang baru ditambah
      // langsung muncul; silent (tanpa kedip) bila menu lama masih ada.
      c.load(silent: c.menu.hasData);
      _initCash();
    });
  }

  /// Muat setelan/sesi kas (opt-in; senyap bila fitur mati), lalu ingatkan
  /// sekali bila ada sesi kas basi (dibuka kemarin, belum ditutup).
  Future<void> _initCash() async {
    final cash = context.read<CashController>();
    cash.bindTenant(context.read<AuthController>().workspace?.slug ?? '');
    await cash.ensureLoaded();
    if (!mounted) return;
    if (!_promptedStaleSession && cash.session?.stale == true) {
      _promptedStaleSession = true;
      _promptStaleSession(cash.session!);
    }
  }

  /// Sheet peringatan sekali: sesi kas kemarin belum ditutup.
  Future<void> _promptStaleSession(CashSession s) async {
    final close = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Row(children: const [
          Icon(Icons.warning_amber_rounded, color: BK.crit, size: 22),
          SizedBox(width: 10),
          Expanded(child: Text('Sesi kas belum ditutup', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: BK.ink))),
        ]),
        content: Text(
          'Sesi kas dibuka ${s.openedClock.isEmpty ? 'kemarin' : 'kemarin pukul ${s.openedClock}'} dan belum ditutup. '
          'Tutup buku dulu supaya penjualan hari ini tak tercampur ke laporan kemarin.',
          style: const TextStyle(fontSize: 13.5, color: BK.ink2, height: 1.4),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Nanti', style: TextStyle(color: BK.ink2))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Tutup buku'),
          ),
        ],
      ),
    );
    if (close == true && mounted) showCashSheet(context);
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
    final ctrl = context.watch<PosController>();
    final cash = context.watch<CashController>();
    final session = cash.session;
    final stale = session?.stale == true;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        leadingWidth: 52,
        titleSpacing: 0,
        title: const Text(
          'Kasir',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: BK.ink),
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
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                    child: Row(children: [
                      const Icon(Icons.warning_amber_rounded, size: 16, color: BK.crit),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Sesi kas kemarin belum ditutup${session!.openedClock.isEmpty ? '' : ' (buka ${session.openedClock})'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: BK.crit),
                        ),
                      ),
                      const Text('Tutup buku', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: BK.crit)),
                      const Icon(Icons.chevron_right_rounded, size: 16, color: BK.crit),
                    ]),
                  ),
                ),
              )
            : null,
        actions: [
          if (cash.anyFeatureOn)
            _CashAction(session: session, onTap: () => showCashSheet(context)),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: TextButton.icon(
              onPressed: () => _openOpenOrders(context),
              style: TextButton.styleFrom(
                foregroundColor: BK.accent,
                backgroundColor: BK.accentSoft,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              icon: const Icon(Icons.receipt_long_rounded, size: 18),
              label: const Text('Pesanan', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
            ),
          ),
        ],
      ),
      backgroundColor: BK.bg,
      body: ctrl.menu.when(
        loading: () => const LoadingList(),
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
        data: (_) => _wrap(context, ctrl, Stack(children: [
          // Katalog menu — layer bawah, full. Header mengambang di atasnya jadi
          // hide/show header tidak mengubah layout grid.
          Positioned.fill(
            child: NotificationListener<UserScrollNotification>(
              onNotification: _onUserScroll,
              child: ctrl.visibleMenu.isEmpty
                  ? StateView(
                      icon: Icons.restaurant_menu_rounded,
                      mascot: ctrl.query.isEmpty ? MascotPose.working : MascotPose.noResult,
                      color: BK.ink3,
                      title: ctrl.query.isEmpty ? 'Menu kosong' : 'Tidak ada hasil',
                      hint: ctrl.query.isEmpty ? 'Tambahkan item F&B lewat pengaturan.' : 'Coba kata kunci lain.',
                    )
                  : GridView.builder(
                      padding: const EdgeInsets.fromLTRB(16, _kHeaderHeight + 4, 16, 16),
                      // HP: 2 kolom (childAspectRatio 0.64, disengaja). Tablet:
                      // kolom menyesuaikan lebar (maxCrossAxisExtent) supaya
                      // katalog memanfaatkan layar lebar.
                      gridDelegate: context.isTablet
                          ? const SliverGridDelegateWithMaxCrossAxisExtent(
                              maxCrossAxisExtent: 220,
                              childAspectRatio: 0.64,
                              mainAxisSpacing: 12,
                              crossAxisSpacing: 12,
                            )
                          : const SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: 2,
                              childAspectRatio: 0.64,
                              mainAxisSpacing: 12,
                              crossAxisSpacing: 12,
                            ),
                      itemCount: ctrl.visibleMenu.length,
                      itemBuilder: (_, i) => _MenuCard(ctrl.visibleMenu[i]),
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
                    color: BK.bg,
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                  _SearchBar(value: ctrl.query, onChanged: ctrl.setQuery),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                    child: SizedBox(
                      height: 42,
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
                              borderRadius: BorderRadius.circular(999),
                              child: Container(
                                alignment: Alignment.center,
                                padding: const EdgeInsets.symmetric(horizontal: 16),
                                decoration: BoxDecoration(
                                  color: on ? BK.ink : BK.card,
                                  borderRadius: BorderRadius.circular(999),
                                  border: Border.all(color: on ? BK.ink : BK.line),
                                ),
                                child: Text(
                                  cat,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w800,
                                    color: on ? Colors.white : BK.ink2,
                                  ),
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        ])),
      ),
      // Bilah cart bawah hanya di HP; di tablet cart tampil sebagai panel samping.
      bottomNavigationBar: (context.isTablet || ctrl.cartCount == 0)
          ? null
          : SafeArea(
              child: Container(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                decoration: const BoxDecoration(color: BK.card, border: Border(top: BorderSide(color: BK.line))),
                child: Row(children: [
                  Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                    Text('${ctrl.cartCount} item', style: const TextStyle(fontSize: 12, color: BK.ink2)),
                    Text('Rp${rupiah(ctrl.cartTotal)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: BK.ink)),
                  ]),
                  const Spacer(),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14)),
                    onPressed: () => _openCart(context),
                    icon: const Icon(Icons.shopping_cart_rounded, size: 18),
                    label: const Text('Lihat & bayar', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ]),
              ),
            ),
    );
  }

  /// Katalog di HP; di tablet katalog + panel cart menetap di kanan (bukan
  /// bottom sheet) — layout POS tablet yang lebih efisien.
  Widget _wrap(BuildContext context, PosController ctrl, Widget catalog) {
    if (!context.isTablet) return catalog;
    return Row(children: [
      Expanded(child: catalog),
      const VerticalDivider(width: 1, thickness: 1, color: BK.line),
      SizedBox(
        width: 340,
        child: _CartBody(
          onPay: () => _openPayment(context, ctrl),
          onOpenBon: () => _openBon(context, ctrl),
        ),
      ),
    ]);
  }

  Future<void> _openCart(BuildContext context) async {
    final ctrl = context.read<PosController>();
    // 'pay' = lanjut ke pembayaran; 'open' = simpan sebagai pesanan terbuka.
    final action = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => ChangeNotifierProvider<PosController>.value(value: ctrl, child: const _CartSheet()),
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
    ok
        ? BkToast.success(context, 'Pesanan dibuka', subtitle: 'Tersimpan di Pesanan terbuka.')
        : BkToast.error(context, ctrl.checkoutError ?? 'Gagal membuka pesanan');
  }

  Future<void> _openOpenOrders(BuildContext context) async {
    await Navigator.of(context).push(
      adaptiveRoute(const KasirOpenOrdersScreen(),),
    );
  }
}

class _SearchBar extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  const _SearchBar({required this.value, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
      child: TextField(
        onChanged: onChanged,
        textInputAction: TextInputAction.search,
        style: const TextStyle(fontSize: 14, color: BK.ink),
        decoration: InputDecoration(
          isDense: true,
          hintText: 'Cari menu…',
          hintStyle: const TextStyle(color: BK.ink3, fontSize: 14),
          prefixIcon: const Icon(Icons.search_rounded, color: BK.ink3, size: 20),
          filled: true,
          fillColor: BK.bg,
          contentPadding: const EdgeInsets.symmetric(vertical: 12),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: BK.accent)),
        ),
      ),
    );
  }
}

class _MenuCard extends StatelessWidget {
  final MenuItem m;
  const _MenuCard(this.m);

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PosController>();
    final qty = ctrl.qtyOf(m.id);
    return BKCard(
      padding: EdgeInsets.zero,
      border: qty > 0 ? BK.accent : BK.line,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Stack(
            children: [
              ClipRRect(
                borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.radius)),
                child: AspectRatio(
                  aspectRatio: 1,
                  child: m.hasImage
                      ? Image.network(
                          cdnImage(m.imageUrl, width: 320),
                          fit: BoxFit.cover,
                          loadingBuilder: (ctx, child, progress) =>
                              progress == null ? child : _MenuThumbPlaceholder(loading: true, label: m.name),
                          errorBuilder: (ctx, _, _) => _MenuThumbPlaceholder(label: m.name),
                        )
                      : _MenuThumbPlaceholder(label: m.name),
                ),
              ),
              Positioned(
                left: 10,
                top: 10,
                child: AnimatedOpacity(
                  opacity: qty > 0 ? 1 : 0,
                  duration: const Duration(milliseconds: 180),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                    decoration: BoxDecoration(
                      color: BK.ink,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '$qty item',
                      style: const TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    m.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                      height: 1.1,
                      color: BK.ink,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    'Rp${rupiah(m.price)}',
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: BK.ink2,
                    ),
                  ),
                  const Spacer(),
                  if (qty == 0)
                    SizedBox(
                      width: double.infinity,
                      height: 34,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accentSoft,
                          foregroundColor: BK.accent,
                          padding: EdgeInsets.zero,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                        onPressed: () => ctrl.add(m),
                        child: const Text(
                          'Tambah',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                        ),
                      ),
                    )
                  else
                    Container(
                      height: 34,
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      decoration: BoxDecoration(
                        color: BK.accentSoft,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: BK.accent.withValues(alpha: .10)),
                      ),
                      child: Row(
                        children: [
                          _stepBtn(Icons.remove, () => ctrl.remove(m)),
                          Expanded(
                            child: Text(
                              '$qty',
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                fontWeight: FontWeight.w900,
                                fontSize: 14,
                                color: BK.ink,
                              ),
                            ),
                          ),
                          _stepBtn(Icons.add, () => ctrl.add(m)),
                        ],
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

  Widget _stepBtn(IconData i, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          width: 30,
          height: 30,
          decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(9)),
          child: Icon(i, color: Colors.white, size: 16),
      ),
    );
}

class _MenuThumbPlaceholder extends StatelessWidget {
  final bool loading;
  final String label;
  const _MenuThumbPlaceholder({this.loading = false, this.label = ''});

  @override
  Widget build(BuildContext context) {
    final initials = _placeholderInitials(label);
    return Container(
      decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0xFFFBE2B0), Color(0xFFF0C268)])),
      child: Center(
        child: loading
            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white70))
            : Text(
                initials,
                style: const TextStyle(
                  color: Colors.white70,
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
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
/// Sheet cart di HP — pembungkus tipis di atas [_CartBody]. Tombol menutup
/// sheet dengan hasil ('pay'/'open') yang ditangani KasirScreen.
class _CartSheet extends StatelessWidget {
  const _CartSheet();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: _CartBody(
        sheet: true,
        onPay: () => Navigator.of(context).pop('pay'),
        onOpenBon: () => Navigator.of(context).pop('open'),
      ),
    );
  }
}

/// Isi cart bersama — dipakai sheet (HP) & panel samping (tablet). [sheet]
/// menampilkan handle & menumpuk tinggi minimal; panel mengisi tinggi penuh
/// dengan daftar yang menggulir.
class _CartBody extends StatelessWidget {
  const _CartBody({this.sheet = false, required this.onPay, required this.onOpenBon});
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
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Icon(Icons.shopping_cart_outlined, size: 34, color: BK.ink3),
                SizedBox(height: 10),
                Text('Keranjang kosong', style: TextStyle(color: BK.ink3, fontWeight: FontWeight.w600)),
                SizedBox(height: 4),
                Text('Ketuk “Tambah” di menu untuk mulai.',
                    textAlign: TextAlign.center, style: TextStyle(color: BK.ink3, fontSize: 12)),
              ]),
            ),
          )
        : ListView.separated(
            shrinkWrap: sheet,
            physics: sheet ? null : const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            itemCount: lines.length,
            separatorBuilder: (_, _) => const Divider(height: 1, color: BK.line),
            itemBuilder: (_, i) {
              final l = lines[i];
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(l.item.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5, color: BK.ink)),
                      const SizedBox(height: 2),
                      Text('${l.qty} × Rp${rupiah(l.item.price)}', style: const TextStyle(fontSize: 12, color: BK.ink3)),
                    ]),
                  ),
                  const SizedBox(width: 8),
                  Text('Rp${rupiah(l.subtotal)}',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: BK.ink)),
                  const SizedBox(width: 10),
                  _miniStep(Icons.remove, () => ctrl.remove(l.item)),
                  SizedBox(width: 24, child: Text('${l.qty}', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800, color: BK.ink))),
                  _miniStep(Icons.add, () => ctrl.add(l.item)),
                ]),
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
            Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(4))),
          ],
          Padding(
            padding: EdgeInsets.fromLTRB(18, sheet ? 12 : 16, 12, 4),
            child: Row(children: [
              const Text('Keranjang', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
              if (!empty) ...[
                const SizedBox(width: 8),
                Text('${ctrl.cartCount} item', style: const TextStyle(fontSize: 12, color: BK.ink3)),
              ],
              const Spacer(),
              if (!empty)
                TextButton(onPressed: () => ctrl.clearCart(), child: const Text('Kosongkan', style: TextStyle(color: BK.crit))),
            ]),
          ),
          sheet ? Flexible(child: list) : Expanded(child: list),
          const Divider(height: 1, color: BK.line),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 6),
            child: Row(children: [
              const Text('Total', style: TextStyle(fontSize: 13, color: BK.ink2)),
              const Spacer(),
              Text('Rp${rupiah(ctrl.cartTotal)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: BK.ink)),
            ]),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
              child: Row(children: [
                Expanded(
                  flex: 2,
                  child: SizedBox(
                    height: 50,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.ink,
                        padding: EdgeInsets.zero,
                        side: const BorderSide(color: BK.line),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: empty ? null : onOpenBon,
                      child: const FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text('Buka bon', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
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
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: empty ? null : onPay,
                      child: const FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text('Ke pembayaran', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                      ),
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ],
      ),
    );
  }

  Widget _miniStep(IconData i, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          width: 30,
          height: 30,
          decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(8), border: Border.all(color: BK.line)),
          child: Icon(i, size: 16, color: BK.ink),
        ),
      );
}

Future<void> _openPayment(BuildContext context, PosController ctrl) async {
  if (ctrl.cartCount == 0) return;
  // Order belum dibuat di titik ini — dibuat saat konfirmasi bayar, jadi
  // menutup sheet tanpa bayar tidak meninggalkan order menggantung.
  final outcome = await showModalBottomSheet<PosPaymentOutcome>(
    context: context,
    backgroundColor: BK.card,
    isScrollControlled: true,
    // Batasi lebar di layar lebar (tablet) → sheet ter-center, tak melar penuh.
    // Di HP lebar layar < 520 jadi tak berpengaruh.
    constraints: const BoxConstraints(maxWidth: 520),
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (_) => ChangeNotifierProvider<PosController>.value(
      value: ctrl,
      child: PosPaymentSheet(total: ctrl.cartTotal, methods: ctrl.paymentMethods),
    ),
  );
  if (outcome == null || !context.mounted) return;
  if (outcome.keptOpen) {
    BkToast.success(context, 'Pembayaran tercatat', subtitle: 'Bon tetap terbuka di Pesanan terbuka.');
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
    child: Column(children: [
      _resultRow('Total belanja', 'Rp${rupiah(r.total)}'),
      if (isCash) ...[
        const Divider(height: 1, color: BK.line),
        _resultRow('Tunai diterima', 'Rp${rupiah(r.cashReceived!)}'),
        const Divider(height: 1, color: BK.line),
        _resultRow('Kembalian', 'Rp${rupiah(r.change)}', strong: true),
      ],
    ]),
  );

  if (pending) {
    // Menunggu verifikasi → sheet info (umpan balik ringan, bukan momen menang).
    BkStatus.sheet<void>(
      context,
      kind: BkStatusKind.info,
      title: 'Menunggu verifikasi',
      message: 'Order ${r.orderNumber} · menunggu konfirmasi pembayaran',
      primaryLabel: 'Selesai',
      content: Column(children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 18),
          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rLg)),
          child: Column(children: [
            const Text('Total dibayar',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: BK.accent)),
            const SizedBox(height: 4),
            Text('Rp${rupiah(r.total)}',
                style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: BK.accent, height: 1.1)),
          ]),
        ),
        const SizedBox(height: 12),
        detail,
      ]),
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
      tooltip: stale ? 'Sesi kas belum ditutup' : (open ? 'Kas — sesi terbuka' : 'Kas'),
      onPressed: onTap,
      icon: Stack(clipBehavior: Clip.none, children: [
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
      ]),
    );
  }
}

Widget _resultRow(String k, String v, {bool strong = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(children: [
        Text(k, style: TextStyle(fontSize: 13, color: strong ? BK.ink : BK.ink2, fontWeight: strong ? FontWeight.w700 : FontWeight.w500)),
        const Spacer(),
        Text(v, style: TextStyle(fontSize: strong ? 15.5 : 13.5, fontWeight: strong ? FontWeight.w900 : FontWeight.w700, color: BK.ink)),
      ]),
    );
