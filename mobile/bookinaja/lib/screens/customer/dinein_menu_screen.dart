import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../models/fnb_item.dart';
import '../../repositories/dinein_repository.dart';
import '../../state/auth_controller.dart';
import '../../ui/toast.dart';
import '../../utils/cdn_image.dart';
import 'customer_auth_screen.dart';
import 'customer_order_detail_screen.dart';

/// Pesan di Meja (self-order dine-in). Dibuka dari deep link QR meja
/// `bookinaja://table/<qr_token>`. Alur: resolve token → menu tenant → keranjang
/// → kirim (wajib login) → detail order.
class DineInMenuScreen extends StatefulWidget {
  const DineInMenuScreen({super.key, required this.qrToken});
  final String qrToken;

  @override
  State<DineInMenuScreen> createState() => _DineInMenuScreenState();
}

class _DineInMenuScreenState extends State<DineInMenuScreen> {
  late final DineInRepository _repo = context.read<DineInRepository>();

  bool _loading = true;
  String? _error;
  ResolvedTable? _table;
  List<FnbItem> _menu = const [];
  final Map<String, int> _cart = {}; // fnbItemId → qty
  bool _submitting = false;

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
      final table = await _repo.resolveTable(widget.qrToken);
      if (!table.allowsDineIn) {
        throw Exception('Tenant ini tidak menerima pesanan di meja.');
      }
      final menu = await _repo.menu(table.tenantId);
      if (!mounted) return;
      setState(() {
        _table = table;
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

  Future<void> _submit() async {
    final table = _table;
    if (table == null || _cart.isEmpty) return;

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

    setState(() => _submitting = true);
    try {
      final orderId = await _repo.createOrder(
        tenantId: table.tenantId,
        tableId: table.tableId,
        items: Map<String, int>.from(_cart),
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
              _table?.tenantName.isNotEmpty == true ? _table!.tenantName : 'Pesan di Meja',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
            ),
            if (_table?.tableLabel.isNotEmpty == true)
              Text('Meja ${_table!.tableLabel}',
                  style: const TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w600)),
          ],
        ),
      ),
      body: _buildBody(),
      bottomNavigationBar: _buildBottomBar(),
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
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      itemCount: _menu.length,
      separatorBuilder: (context, index) => const SizedBox(height: 10),
      itemBuilder: (_, i) => _menuTile(_menu[i]),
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
          if (item.imageUrl != null)
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Image.network(
                cdnImage(item.imageUrl, width: 120),
                width: 60,
                height: 60,
                fit: BoxFit.cover,
                errorBuilder: (context, error, stack) => _imgFallback(),
              ),
            )
          else
            _imgFallback(),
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
                    style: const TextStyle(fontWeight: FontWeight.w800, color: BK.accent, fontSize: 13.5)),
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
          foregroundColor: BK.accent,
          side: const BorderSide(color: BK.accent),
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
          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(8)),
          child: Icon(icon, size: 18, color: BK.accent),
        ),
      );

  Widget? _buildBottomBar() {
    if (_loading || _error != null || _cart.isEmpty) return null;
    return SafeArea(
      minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      child: FilledButton(
        onPressed: _submitting ? null : _submit,
        style: FilledButton.styleFrom(
          backgroundColor: BK.accent,
          padding: const EdgeInsets.symmetric(vertical: 14),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        child: _submitting
            ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
            : Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Kirim pesanan · $_itemCount item',
                      style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
                  Text(_rupiah(_total),
                      style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
                ],
              ),
      ),
    );
  }

  static String _rupiah(int v) {
    final s = v.toString();
    final buf = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) buf.write('.');
      buf.write(s[i]);
    }
    return 'Rp$buf';
  }
}
