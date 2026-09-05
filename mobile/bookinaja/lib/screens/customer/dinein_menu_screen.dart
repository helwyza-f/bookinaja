import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/fnb_item.dart';
import '../../repositories/dinein_repository.dart';
import '../../state/auth_controller.dart';
import '../../ui/toast.dart';
import '../../ui/bk_image.dart';
import 'customer_auth_screen.dart';
import 'customer_order_detail_screen.dart';

/// Pesan di Meja (self-order dine-in). Dua entry:
///  - QR meja `bookinaja://table/<qr_token>` → resolve token → meja terikat.
///  - Browse "Makan di tempat" (tanpa scan) → [DineInMenuScreen.forTenant]; saat
///    kirim, customer memilih "di tempat (pilih meja)" atau "bawa pulang".
/// Alur: menu tenant → keranjang → kirim (wajib login) → detail order.
class DineInMenuScreen extends StatefulWidget {
  const DineInMenuScreen({super.key, this.qrToken, this.tenantId, this.tenantName})
      : assert(qrToken != null || tenantId != null,
            'Butuh qrToken (scan) atau tenantId (discovery)');

  /// Entry via scan QR meja.
  final String? qrToken;

  /// Entry via discovery (tanpa scan) — tenant sudah diketahui, meja belum.
  final String? tenantId;
  final String? tenantName;

  /// Entry dari feed "Makan di tempat" (tanpa scan).
  const DineInMenuScreen.forTenant({Key? key, required String tenantId, String? tenantName})
      : this(key: key, tenantId: tenantId, tenantName: tenantName);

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
  List<FnbItem> _menu = const [];
  String _category = ''; // '' = semua kategori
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
  List<FnbItem> get _visibleMenu => _category.isEmpty
      ? _menu
      : _menu.where((m) => (m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel) == _category).toList();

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
      if (!mounted) return;
      setState(() {
        _menu = menu.where((m) => m.isAvailable).toList();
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

  /// Tap bar → sheet review keranjang (item, qty, subtotal, catatan) → baru kirim.
  Future<void> _reviewAndSubmit() async {
    if (_cart.isEmpty) return;
    final result = await showModalBottomSheet<({Map<String, int> cart, String notes})>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => _CartReviewSheet(
        menu: _menu,
        initialCart: Map<String, int>.from(_cart),
      ),
    );
    if (result == null || !mounted) return;
    setState(() {
      _cart
        ..clear()
        ..addAll(result.cart);
    });
    if (_cart.isEmpty) return; // semua dihapus di review
    await _submit(notes: result.notes);
  }

  Future<void> _submit({String notes = ''}) async {
    if (_cart.isEmpty) return;

    final auth = context.read<AuthController>();
    if (!auth.isCustomer) {
      // Gate login: setelah login, kembali & lanjutkan.
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const CustomerAuthScreen()),
      );
      if (!mounted) return;
      if (!context.read<AuthController>().isCustomer) {
        BkToast.error(context, 'Login dulu untuk mengirim pesanan');
        return;
      }
    }

    // Alur discovery (tanpa scan) & belum menentukan meja/takeaway → tanya dulu.
    if (!_fromScan && _tableId == null && !_takeaway) {
      final decided = await _chooseDineInMode();
      if (!decided || !mounted) return;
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
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => CustomerOrderDetailScreen(orderId: orderId)),
      );
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Gagal mengirim pesanan',
          subtitle: '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  /// Tanya "di tempat (pilih meja)" atau "bawa pulang". Return true bila sudah
  /// menentukan (set _tableId atau _takeaway), false bila dibatalkan.
  Future<bool> _chooseDineInMode() async {
    final mode = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40, height: 4,
                  decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
                ),
              ),
              const SizedBox(height: 16),
              const Text('Pesan untuk?',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: BK.ink)),
              const SizedBox(height: 4),
              const Text('Pilih cara menikmati pesananmu.',
                  style: TextStyle(fontSize: 12.5, color: BK.ink3)),
              const SizedBox(height: 16),
              _modeOption(ctx, Icons.table_restaurant_rounded, 'Makan di tempat', 'Pilih meja kamu', 'dinein'),
              const SizedBox(height: 10),
              _modeOption(ctx, Icons.takeout_dining_rounded, 'Bawa pulang', 'Tanpa meja', 'takeaway'),
            ],
          ),
        ),
      ),
    );
    if (mode == 'takeaway') {
      setState(() => _takeaway = true);
      return true;
    }
    if (mode == 'dinein') {
      return _pickTable();
    }
    return false;
  }

  Widget _modeOption(BuildContext ctx, IconData icon, String title, String sub, String value) => Material(
        color: BK.makanSoft,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () => Navigator.pop(ctx, value),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(children: [
              Container(
                width: 44, height: 44,
                decoration: BoxDecoration(color: BK.makan, borderRadius: BorderRadius.circular(13)),
                child: Icon(icon, color: Colors.white, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: BK.ink)),
                  const SizedBox(height: 2),
                  Text(sub, style: const TextStyle(fontSize: 12.5, color: BK.ink2)),
                ]),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.makan),
            ]),
          ),
        ),
      );

  /// Pilih meja dari daftar meja aktif tenant. Return true bila terpilih.
  Future<bool> _pickTable() async {
    List<PublicTable> tables;
    try {
      tables = await _repo.tables(_tenantId);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal memuat meja', subtitle: '$e');
      return false;
    }
    if (!mounted) return false;
    if (tables.isEmpty) {
      BkToast.error(context, 'Tenant belum menyiapkan meja',
          subtitle: 'Coba pilih "Bawa pulang".');
      return false;
    }
    final picked = await showModalBottomSheet<PublicTable>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 8),
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('Pilih meja',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: BK.ink)),
            ),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: [
                  for (final t in tables)
                    ListTile(
                      leading: const Icon(Icons.chair_alt_outlined, color: BK.makan),
                      title: Text(t.label),
                      onTap: () => Navigator.pop(ctx, t),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (picked == null) return false;
    setState(() {
      _tableId = picked.id;
      _tableLabel = picked.label;
    });
    return true;
  }

  @override
  Widget build(BuildContext context) {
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
              _tenantName.isNotEmpty ? _tenantName : 'Pesan di Meja',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
            ),
            Text(
              _tableLabel.isNotEmpty
                  ? 'Meja $_tableLabel'
                  : (_takeaway ? 'Bawa pulang' : 'Pilih saat kirim'),
              style: const TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
      body: Column(children: [
        // Chip filter KATEGORI menu (Semua / Makanan / Minuman / …).
        if (!_loading && _error == null && _categories.length > 1) _categoryBar(),
        Expanded(child: _buildBody()),
      ]),
      bottomNavigationBar: _buildBottomBar(),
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
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: sel ? BK.makan : BK.line),
              ),
              child: Text(label,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: sel ? Colors.white : BK.ink2)),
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
            chip('Semua', _category.isEmpty, () => setState(() => _category = '')),
            for (final c in _categories) chip(c, _category == c, () => setState(() => _category = c)),
          ],
        ),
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
    if (_menu.isEmpty) {
      return const Center(
        child: Text('Menu belum tersedia untuk tenant ini.', style: TextStyle(color: BK.ink3)),
      );
    }
    // Kelompokkan menu (terfilter) per kategori — header hanya saat "Semua"
    // (banyak kategori). Saat satu kategori dipilih → daftar rata tanpa header.
    final groups = <String, List<FnbItem>>{};
    for (final m in _visibleMenu) {
      (groups[m.categoryLabel.isEmpty ? 'Lainnya' : m.categoryLabel] ??= []).add(m);
    }
    final singleGroup = groups.length <= 1;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        for (final entry in groups.entries) ...[
          if (!singleGroup)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 8),
              child: Text(entry.key.toUpperCase(),
                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 0.4)),
            ),
          for (int i = 0; i < entry.value.length; i++) ...[
            _menuTile(entry.value[i]),
            if (i < entry.value.length - 1) const SizedBox(height: 10),
          ],
          const SizedBox(height: 16),
        ],
      ],
    );
  }

  Widget _menuTile(FnbItem item) {
    final qty = _cart[item.id] ?? 0;
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: BK.line),
      ),
      padding: const EdgeInsets.all(10),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: BkImage(item.imageUrl, width: 60, height: 60, cdnWidth: 120, error: _imgFallback()),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.name,
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5, color: BK.ink)),
                if (item.description.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(item.description,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12, color: BK.ink3)),
                  ),
                const SizedBox(height: 4),
                Text(_rupiah(item.price),
                    style: const TextStyle(fontWeight: FontWeight.w800, color: BK.makan, fontSize: 13.5)),
              ],
            ),
          ),
          _stepper(item, qty),
        ],
      ),
    );
  }

  Widget _imgFallback() => Container(
        width: 60,
        height: 60,
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(10)),
        child: const Icon(Icons.restaurant, color: BK.ink3, size: 22),
      );

  Widget _stepper(FnbItem item, int qty) {
    if (qty == 0) {
      return OutlinedButton(
        onPressed: () => _setQty(item, 1),
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.makan,
          side: const BorderSide(color: BK.makan),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        ),
        child: const Text('Tambah', style: TextStyle(fontWeight: FontWeight.w700)),
      );
    }
    return Row(
      children: [
        _roundBtn(Icons.remove, () => _setQty(item, qty - 1)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Text('$qty', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
        ),
        _roundBtn(Icons.add, () => _setQty(item, qty + 1)),
      ],
    );
  }

  Widget _roundBtn(IconData icon, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          width: 30,
          height: 30,
          decoration: BoxDecoration(color: BK.makanSoft, borderRadius: BorderRadius.circular(8)),
          child: Icon(icon, size: 18, color: BK.makan),
        ),
      );

  Widget? _buildBottomBar() {
    if (_loading || _error != null || _cart.isEmpty) return null;
    return SafeArea(
      minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      child: Material(
        color: BK.makan,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: _submitting ? null : _reviewAndSubmit,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: _submitting
                ? const Center(
                    child: SizedBox(height: 22, width: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)))
                : Row(children: [
                    // Badge jumlah item.
                    Container(
                      width: 30, height: 30,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.22), borderRadius: BorderRadius.circular(9)),
                      child: Text('$_itemCount',
                          style: const TextStyle(fontWeight: FontWeight.w900, color: Colors.white, fontSize: 14)),
                    ),
                    const SizedBox(width: 12),
                    const Expanded(
                      child: Text('Lihat keranjang',
                          style: TextStyle(fontWeight: FontWeight.w800, color: Colors.white, fontSize: 15)),
                    ),
                    Text(_rupiah(_total),
                        style: const TextStyle(fontWeight: FontWeight.w900, color: Colors.white, fontSize: 15)),
                    const SizedBox(width: 6),
                    const Icon(Icons.chevron_right_rounded, color: Colors.white),
                  ]),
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

/// Sheet review keranjang sebelum kirim: item + qty (bisa diubah), subtotal,
/// dan catatan pesanan (mis. "pedas", "tanpa bawang"). Return null bila batal.
class _CartReviewSheet extends StatefulWidget {
  const _CartReviewSheet({required this.menu, required this.initialCart});
  final List<FnbItem> menu;
  final Map<String, int> initialCart;

  @override
  State<_CartReviewSheet> createState() => _CartReviewSheetState();
}

class _CartReviewSheetState extends State<_CartReviewSheet> {
  late final Map<String, int> _cart = Map<String, int>.from(widget.initialCart);
  final _notesCtrl = TextEditingController();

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

  void _setQty(FnbItem m, int qty) => setState(() {
        if (qty <= 0) {
          _cart.remove(m.id);
        } else {
          _cart[m.id] = qty;
        }
      });

  @override
  Widget build(BuildContext context) {
    final lines = _lines;
    return Padding(
      padding: EdgeInsets.only(
        left: 18, right: 18, top: 16, bottom: MediaQuery.of(context).viewInsets.bottom + 18,
      ),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(
          child: Container(
            width: 40, height: 4,
            decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
          ),
        ),
        const SizedBox(height: 14),
        Row(children: [
          const Text('Ringkasan pesanan',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: BK.ink)),
          const Spacer(),
          Text('${lines.fold<int>(0, (a, m) => a + (_cart[m.id] ?? 0))} item',
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: BK.ink3)),
        ]),
        const SizedBox(height: 12),
        Flexible(
          child: SingleChildScrollView(
            child: Column(children: [
              for (final m in lines)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 7),
                  child: Row(children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(10),
                      child: BkImage(m.imageUrl, width: 44, height: 44, cdnWidth: 88, error: Container(
                        width: 44, height: 44, color: BK.card2,
                        child: const Icon(Icons.restaurant, size: 18, color: BK.ink3),
                      )),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(m.name,
                            maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: BK.ink)),
                        const SizedBox(height: 2),
                        Text('${_rupiah(m.price)} × ${_cart[m.id] ?? 0}',
                            style: const TextStyle(fontSize: 12, color: BK.ink3)),
                      ]),
                    ),
                    const SizedBox(width: 8),
                    Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                      _miniStepper(m),
                      const SizedBox(height: 5),
                      Text(_rupiah(m.price * (_cart[m.id] ?? 0)),
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: BK.makan)),
                    ]),
                  ]),
                ),
            ]),
          ),
        ),
        const Divider(height: 20),
        Row(children: [
          const Text('Subtotal', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: BK.ink2)),
          const Spacer(),
          Text(_rupiah(_total), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: BK.ink)),
        ]),
        const SizedBox(height: 14),
        TextField(
          controller: _notesCtrl,
          minLines: 1,
          maxLines: 3,
          style: const TextStyle(fontSize: 14, color: BK.ink),
          decoration: InputDecoration(
            labelText: 'Catatan (opsional)',
            hintText: 'Mis. pedas, tanpa bawang, es sedikit',
            isDense: true,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          ),
        ),
        const SizedBox(height: 14),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: BK.makan,
            padding: const EdgeInsets.symmetric(vertical: 14),
            disabledBackgroundColor: BK.line,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: lines.isEmpty
              ? null
              : () => Navigator.pop(context, (cart: Map<String, int>.from(_cart), notes: _notesCtrl.text.trim())),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('Kirim pesanan', style: TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
              Text(_rupiah(_total), style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
            ],
          ),
        ),
      ]),
    );
  }

  Widget _miniStepper(FnbItem m) {
    final qty = _cart[m.id] ?? 0;
    Widget btn(IconData icon, VoidCallback onTap) => InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(8),
          child: Container(
            width: 28, height: 28,
            decoration: BoxDecoration(color: BK.makanSoft, borderRadius: BorderRadius.circular(8)),
            child: Icon(icon, size: 16, color: BK.makan),
          ),
        );
    return Row(children: [
      btn(Icons.remove, () => _setQty(m, qty - 1)),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10),
        child: Text('$qty', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
      ),
      btn(Icons.add, () => _setQty(m, qty + 1)),
    ]);
  }
}
