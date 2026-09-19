import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';

/// Hub Inventory (stok) tenant: setelan modul, daftar item terlacak + stok,
/// terima stok (restock), kartu stok, dan stock opname. Gated backend
/// (inventory.read/adjust/opname) + opt-in per tenant.
class InventoryScreen extends StatefulWidget {
  const InventoryScreen({super.key});

  @override
  State<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends State<InventoryScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  InventorySettings? _settings;
  List<InventoryItem> _items = const [];
  bool _loading = true;
  String? _error;
  bool _busy = false;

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
      final s = await _repo.getSettings();
      List<InventoryItem> items = const [];
      if (s.enabled) items = await _repo.items(trackedOnly: true);
      if (!mounted) return;
      setState(() {
        _settings = s;
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _setSetting({bool? enabled, bool? allowNegative, bool? autoOOS}) async {
    final base = _settings ?? const InventorySettings();
    setState(() => _busy = true);
    try {
      final updated = await _repo.updateSettings(base.copyWith(
        enabled: enabled,
        allowNegative: allowNegative,
        autoOutOfStock: autoOOS,
      ));
      if (!mounted) return;
      setState(() => _settings = updated);
      if (enabled == true) await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan setelan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomPad = MediaQuery.of(context).padding.bottom + 24;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          titleSpacing: 16,
          title: Text('Stok & Inventory', style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
          actions: [
            if (_settings?.enabled == true)
              TextButton.icon(
                onPressed: _openOpname,
                icon: const Icon(Icons.fact_check_outlined, size: 18, color: BK.accent),
                label: Text('Opname', style: BKText.bodyStrong.copyWith(color: BK.accent)),
              ),
          ],
        ),
        body: RefreshIndicator(
          color: BK.accent,
          onRefresh: _load,
          child: _loading
              ? const Center(child: CircularProgressIndicator(color: BK.accent))
              : _error != null
                  ? _errorView()
                  : ListView(
                      padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
                      children: (_settings?.enabled ?? false) ? _enabledBody() : _disabledBody(),
                    ),
        ),
      ),
    );
  }

  Widget _errorView() => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 80),
          const Icon(Icons.cloud_off_rounded, size: 40, color: BK.ink3),
          const SizedBox(height: 12),
          Text('Gagal memuat', textAlign: TextAlign.center, style: BKText.title),
          const SizedBox(height: 6),
          Text('$_error', textAlign: TextAlign.center, style: BKText.hintN),
          const SizedBox(height: 16),
          Center(
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _load,
              child: const Text('Coba lagi'),
            ),
          ),
        ],
      );

  List<Widget> _disabledBody() => [
        const SizedBox(height: 24),
        BKCard(
          child: Column(children: [
            Container(
              width: 56,
              height: 56,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
              child: const Icon(Icons.inventory_2_outlined, color: BK.accent, size: 28),
            ),
            const SizedBox(height: 14),
            Text('Aktifkan Inventory', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            Text(
              'Lacak stok produk/menu: terima stok, potong otomatis saat terjual, '
              'peringatan stok menipis, dan stock opname (hitung fisik & selisih). '
              'Opsional — item yang tak dilacak tetap berjalan seperti biasa.',
              textAlign: TextAlign.center,
              style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
            ),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
                onPressed: _busy ? null : () => _setSetting(enabled: true),
                child: _busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Text('Aktifkan sekarang'),
              ),
            ),
          ]),
        ),
      ];

  List<Widget> _enabledBody() {
    final s = _settings!;
    return [
      // Setelan modul.
      BKCard(
        padding: EdgeInsets.zero,
        child: Column(children: [
          _switchRow(
            'Izinkan stok minus',
            'Boleh tetap menjual walau stok habis (disesuaikan saat opname).',
            s.allowNegative,
            (v) => _setSetting(allowNegative: v),
          ),
          const Divider(height: 1, color: BK.line),
          _switchRow(
            'Auto tandai habis',
            'Saat stok 0, item otomatis "Habis" di katalog.',
            s.autoOutOfStock,
            (v) => _setSetting(autoOOS: v),
          ),
          const Divider(height: 1, color: BK.line),
          _switchRow(
            'Modul aktif',
            'Matikan untuk sembunyikan stok (data tetap tersimpan).',
            s.enabled,
            (v) => _setSetting(enabled: v),
          ),
        ]),
      ),
      const SizedBox(height: 18),
      Row(children: [
        Expanded(child: Text('ITEM DILACAK', style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1))),
        Text('${_items.length}', style: BKText.hintN.copyWith(fontWeight: FontWeight.w800)),
      ]),
      const SizedBox(height: 8),
      if (_items.isEmpty)
        BKCard(
          child: Column(children: [
            const Icon(Icons.category_outlined, size: 34, color: BK.ink3),
            const SizedBox(height: 10),
            Text('Belum ada item dilacak', style: BKText.bodyStrong),
            const SizedBox(height: 4),
            Text(
              'Buka Menu/Produk, edit item, lalu nyalakan "Lacak stok". '
              'Item itu akan muncul di sini.',
              textAlign: TextAlign.center,
              style: BKText.hintN,
            ),
          ]),
        )
      else
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          child: Column(children: [
            for (int i = 0; i < _items.length; i++) ...[
              _itemRow(_items[i]),
              if (i < _items.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        ),
    ];
  }

  Widget _switchRow(String title, String sub, bool value, ValueChanged<bool> onChanged) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text(sub, style: BKText.hintN),
          ]),
        ),
        Switch(
          value: value,
          activeThumbColor: BK.accent,
          onChanged: _busy ? null : onChanged,
        ),
      ]),
    );
  }

  Widget _itemRow(InventoryItem it) {
    final (color, label) = _statusStyle(it.status);
    return InkWell(
      onTap: () => _showMovements(it),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r20)),
                  child: Text(label, style: BKText.small.copyWith(color: color, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 8),
                Text(it.qtyLabel, style: BKText.hintN),
              ]),
            ]),
          ),
          const SizedBox(width: 8),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.accent,
              side: const BorderSide(color: BK.line),
              padding: const EdgeInsets.symmetric(horizontal: 10),
            ),
            onPressed: () => _restock(it),
            icon: const Icon(Icons.add_rounded, size: 16),
            label: const Text('Stok'),
          ),
        ]),
      ),
    );
  }

  (Color, String) _statusStyle(String status) {
    switch (status) {
      case 'out':
        return (BK.crit, 'Habis');
      case 'low':
        return (BK.pend, 'Menipis');
      case 'ok':
        return (BK.live, 'Aman');
      default:
        return (BK.ink3, 'Tak dilacak');
    }
  }

  // --- Restock / adjust ---
  Future<void> _restock(InventoryItem it) async {
    final result = await showModalBottomSheet<_AdjustResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _AdjustSheet(item: it),
    );
    if (result == null) return;
    try {
      await _repo.adjust(
        itemId: it.id,
        delta: result.delta,
        reason: result.reason,
        unitCost: result.unitCost,
        note: result.note,
      );
      if (!mounted) return;
      BkToast.success(context, 'Stok diperbarui');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  // --- Kartu stok ---
  Future<void> _showMovements(InventoryItem it) async {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _MovementsSheet(item: it, repo: _repo),
    );
  }

  // --- Opname ---
  Future<void> _openOpname() async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const OpnameScreen()));
    if (mounted) _load();
  }
}

class _AdjustResult {
  final double delta;
  final String reason;
  final int unitCost;
  final String note;
  const _AdjustResult(this.delta, this.reason, this.unitCost, this.note);
}

/// Sheet terima stok / penyesuaian: pilih jenis (masuk/keluar/koreksi) + jumlah.
class _AdjustSheet extends StatefulWidget {
  final InventoryItem item;
  const _AdjustSheet({required this.item});
  @override
  State<_AdjustSheet> createState() => _AdjustSheetState();
}

class _AdjustSheetState extends State<_AdjustSheet> {
  String _mode = 'restock'; // restock | waste | manual
  final _qty = TextEditingController();
  final _cost = TextEditingController();
  final _note = TextEditingController();

  @override
  void dispose() {
    _qty.dispose();
    _cost.dispose();
    _note.dispose();
    super.dispose();
  }

  void _submit() {
    final qty = double.tryParse(_qty.text.trim().replaceAll(',', '.')) ?? 0;
    if (qty <= 0) {
      BkToast.warning(context, 'Isi jumlah dulu');
      return;
    }
    // restock = tambah (+), waste = kurang (−), manual = koreksi (pakai tanda user).
    double delta;
    switch (_mode) {
      case 'waste':
        delta = -qty;
      case 'manual':
        delta = qty; // manual: user isi + / - lewat toggle? sederhana: + saja
      default:
        delta = qty;
    }
    final cost = int.tryParse(_cost.text.trim().replaceAll('.', '')) ?? 0;
    Navigator.of(context).pop(_AdjustResult(delta, _mode, cost, _note.text.trim()));
  }

  @override
  Widget build(BuildContext context) {
    final pad = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: pad),
      child: Container(
        decoration: const BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(
            child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2))),
          ),
          const SizedBox(height: 14),
          Text(widget.item.name, style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
          Text('Stok saat ini: ${widget.item.qtyLabel}', style: BKText.hintN),
          const SizedBox(height: 16),
          _segmented(),
          const SizedBox(height: 14),
          _field(_qty, _mode == 'waste' ? 'Jumlah keluar' : 'Jumlah masuk', keyboard: true),
          if (_mode == 'restock') ...[
            const SizedBox(height: 10),
            _field(_cost, 'Harga beli / unit (opsional)', keyboard: true),
          ],
          const SizedBox(height: 10),
          _field(_note, 'Catatan (opsional)'),
          const SizedBox(height: 18),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
              onPressed: _submit,
              child: const Text('Simpan'),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _segmented() {
    final opts = [('restock', 'Terima'), ('waste', 'Rusak/Buang'), ('manual', 'Koreksi')];
    return Row(
      children: [
        for (final o in opts)
          Expanded(
            child: GestureDetector(
              onTap: () => setState(() => _mode = o.$1),
              child: Container(
                margin: const EdgeInsets.only(right: 6),
                padding: const EdgeInsets.symmetric(vertical: 10),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: _mode == o.$1 ? BK.accentSoft : BK.card2,
                  borderRadius: BorderRadius.circular(BK.r10),
                  border: Border.all(color: _mode == o.$1 ? BK.accent : BK.line),
                ),
                child: Text(o.$2,
                    style: BKText.bodySm.copyWith(
                      fontWeight: FontWeight.w800,
                      color: _mode == o.$1 ? BK.accent : BK.ink2,
                    )),
              ),
            ),
          ),
      ],
    );
  }

  Widget _field(TextEditingController c, String hint, {bool keyboard = false}) {
    return TextField(
      controller: c,
      keyboardType: keyboard ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      inputFormatters: keyboard ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))] : null,
      decoration: InputDecoration(
        hintText: hint,
        filled: true,
        fillColor: BK.card2,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: BorderSide.none),
      ),
    );
  }
}

/// Sheet kartu stok (riwayat mutasi) satu item.
class _MovementsSheet extends StatelessWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  const _MovementsSheet({required this.item, required this.repo});

  String _reasonLabel(String r) {
    switch (r) {
      case 'restock':
        return 'Terima stok';
      case 'sale':
        return 'Terjual';
      case 'void_return':
        return 'Dikembalikan';
      case 'opname_adjust':
        return 'Penyesuaian opname';
      case 'waste':
        return 'Rusak/Buang';
      default:
        return 'Koreksi';
    }
  }

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      initialChildSize: 0.7,
      minChildSize: 0.4,
      maxChildSize: 0.92,
      expand: false,
      builder: (_, controller) => Container(
        decoration: const BoxDecoration(color: BK.card, borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)))),
          const SizedBox(height: 14),
          Text(item.name, style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
          Text('Kartu stok · ${item.qtyLabel}', style: BKText.hintN),
          const SizedBox(height: 12),
          Expanded(
            child: FutureBuilder<List<StockMovement>>(
              future: repo.movements(item.id),
              builder: (_, snap) {
                if (!snap.hasData) {
                  return const Center(child: CircularProgressIndicator(color: BK.accent));
                }
                final rows = snap.data!;
                if (rows.isEmpty) {
                  return Center(child: Text('Belum ada mutasi', style: BKText.hintN));
                }
                return ListView.separated(
                  controller: controller,
                  itemCount: rows.length,
                  separatorBuilder: (_, _) => const Divider(height: 1, color: BK.line),
                  itemBuilder: (_, i) {
                    final m = rows[i];
                    final pos = m.delta >= 0;
                    final qtyStr = (m.delta == m.delta.roundToDouble())
                        ? m.delta.toStringAsFixed(0)
                        : m.delta.toStringAsFixed(2);
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(_reasonLabel(m.reason), style: BKText.bodyStrong),
                            const SizedBox(height: 2),
                            Text(
                              [
                                if (m.actorName.isNotEmpty) m.actorName,
                                if (m.note.isNotEmpty) m.note,
                              ].join(' · '),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: BKText.hintN,
                            ),
                          ]),
                        ),
                        Text('${pos ? '+' : ''}$qtyStr',
                            style: BKText.bodyStrong.copyWith(
                              fontWeight: FontWeight.w800,
                              color: pos ? BK.live : BK.crit,
                            )),
                      ]),
                    );
                  },
                );
              },
            ),
          ),
        ]),
      ),
    );
  }
}

/// Layar Stock Opname: hitung fisik tiap item terlacak, lihat selisih, tutup.
class OpnameScreen extends StatefulWidget {
  const OpnameScreen({super.key});
  @override
  State<OpnameScreen> createState() => _OpnameScreenState();
}

class _OpnameScreenState extends State<OpnameScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  OpnameView _view = const OpnameView();
  List<InventoryItem> _items = const [];
  final Map<String, TextEditingController> _ctrls = {};
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _ctrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final view = await _repo.currentOpname();
      final items = await _repo.items(trackedOnly: true);
      if (!mounted) return;
      final counted = {for (final l in view.lines) l.itemId: l.countedQty};
      for (final it in items) {
        _ctrls.putIfAbsent(it.id, () => TextEditingController());
        final c = counted[it.id];
        if (c != null) _ctrls[it.id]!.text = _fmt(c);
      }
      setState(() {
        _view = view;
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      BkToast.error(context, 'Gagal memuat', subtitle: '$e');
    }
  }

  String _fmt(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2);

  Future<void> _start() async {
    setState(() => _busy = true);
    try {
      final v = await _repo.openOpname();
      if (!mounted) return;
      setState(() => _view = v);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mulai', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveLine(InventoryItem it) async {
    final raw = _ctrls[it.id]?.text.trim().replaceAll(',', '.') ?? '';
    final val = double.tryParse(raw);
    if (val == null) return;
    try {
      await _repo.saveOpnameLine(itemId: it.id, countedQty: val);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal simpan', subtitle: '$e');
    }
  }

  Future<void> _close() async {
    // Simpan semua baris terisi dulu.
    for (final it in _items) {
      final raw = _ctrls[it.id]?.text.trim() ?? '';
      if (raw.isNotEmpty) await _saveLine(it);
    }
    setState(() => _busy = true);
    try {
      final v = await _repo.closeOpname();
      if (!mounted) return;
      final adjusted = v.lines.where((l) => (l.variance ?? 0) != 0).length;
      BkToast.success(context, 'Opname selesai',
          subtitle: adjusted == 0 ? 'Tidak ada selisih' : '$adjusted item disesuaikan');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal tutup', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancel() async {
    setState(() => _busy = true);
    try {
      await _repo.cancelOpname();
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal batal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final open = _view.session?.isOpen ?? false;
    final bottomPad = MediaQuery.of(context).padding.bottom + 90;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Stock Opname', style: BKText.title),
          actions: [
            if (open)
              TextButton(
                onPressed: _busy ? null : _cancel,
                child: Text('Batal', style: BKText.bodyStrong.copyWith(color: BK.crit)),
              ),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator(color: BK.accent))
            : !open
                ? _startView()
                : ListView(
                    padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
                    children: [
                      Text('Hitung fisik tiap item, lalu Tutup. Selisih terhadap sistem akan disesuaikan otomatis.',
                          style: BKText.hintN),
                      const SizedBox(height: 12),
                      BKCard(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                        child: Column(children: [
                          for (int i = 0; i < _items.length; i++) ...[
                            _countRow(_items[i]),
                            if (i < _items.length - 1) const Divider(height: 1, color: BK.line),
                          ],
                        ]),
                      ),
                    ],
                  ),
        bottomNavigationBar: open
            ? SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(50)),
                    onPressed: _busy ? null : _close,
                    child: _busy
                        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Text('Tutup opname & sesuaikan'),
                  ),
                ),
              )
            : null,
      ),
    );
  }

  Widget _startView() => ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const SizedBox(height: 40),
          BKCard(
            child: Column(children: [
              Container(
                width: 56,
                height: 56,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
                child: const Icon(Icons.fact_check_outlined, color: BK.accent, size: 28),
              ),
              const SizedBox(height: 14),
              Text('Mulai sesi opname', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
              const SizedBox(height: 6),
              Text(
                'Sistem akan mencatat stok saat ini sebagai pembanding. Kamu tetap bisa '
                'berjualan selama opname — selisih dihitung saat ditutup.',
                textAlign: TextAlign.center,
                style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
                  onPressed: _busy ? null : _start,
                  child: _busy
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Mulai opname'),
                ),
              ),
            ]),
          ),
        ],
      );

  Widget _countRow(InventoryItem it) {
    final ctrl = _ctrls[it.id]!;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('Sistem: ${it.qtyLabel}', style: BKText.hintN),
          ]),
        ),
        SizedBox(
          width: 96,
          child: TextField(
            controller: ctrl,
            textAlign: TextAlign.center,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
            onEditingComplete: () => _saveLine(it),
            decoration: InputDecoration(
              hintText: 'fisik',
              isDense: true,
              filled: true,
              fillColor: BK.card2,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: BorderSide.none),
            ),
          ),
        ),
      ]),
    );
  }
}
