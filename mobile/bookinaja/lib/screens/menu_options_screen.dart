// Kelola opsi bersama menu (Wadah: Gelas/Cup, level gula, extra shot…) —
// varian hibrida Fase 1. PARITAS web /admin/fnb/opsi (fnb/opsi/page.tsx).
// Grup dipasang ke kategori; pengecualian / pemasangan per menu dari form menu.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/fnb_item.dart';
import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../models/menu_option.dart';
import '../repositories/fnb_repository.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/bk_sheet_frame.dart';
import '../ui/toast.dart';

class MenuOptionsScreen extends StatefulWidget {
  const MenuOptionsScreen({super.key});

  @override
  State<MenuOptionsScreen> createState() => _MenuOptionsScreenState();
}

class _MenuOptionsScreenState extends State<MenuOptionsScreen> {
  MenuOptionCatalog? _catalog;
  List<String> _categories = const [];
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = context.read<FnbRepository>();
    try {
      final results = await Future.wait([repo.optionCatalog(), repo.list()]);
      final items = results[1] as List<FnbItem>;
      if (!mounted) return;
      setState(() {
        _catalog = results[0] as MenuOptionCatalog;
        _categories = {for (final i in items) i.category.trim()}.where((c) => c.isNotEmpty).toList();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _edit(MenuOptionGroup? g) async {
    final saved = await showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _GroupForm(
        group: g,
        links: g == null ? const [] : _catalog!.links.where((l) => l.groupId == g.id).toList(),
        categories: _categories,
        repo: context.read<FnbRepository>(),
      ),
    );
    if (saved == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final cat = _catalog;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text('Opsi menu', style: BKText.title),
        actions: [
          TextButton.icon(
            onPressed: cat == null ? null : () => _edit(null),
            icon: const Icon(Icons.add_rounded, size: 18),
            label: const Text('Grup opsi'),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: cat == null
          ? Center(
              child: _error != null
                  ? TextButton(onPressed: _load, child: const Text('Gagal memuat. Coba lagi'))
                  : const CircularProgressIndicator(),
            )
          : RefreshIndicator(
              onRefresh: _load,
              // Lebar konten sama dgn daftar Menu di tablet (tak melebar penuh).
              child: Center(
                child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
                children: [
                  Text(
                    'Pilihan yang dipakai banyak menu, mis. Wadah (Gelas / Cup +Rp2.750), level gula, extra shot. '
                    'Pasang ke kategori; kecualikan menu tertentu dari form menu.',
                    style: BKText.bodySmN,
                  ),
                  const SizedBox(height: 14),
                  if (cat.groups.isEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 36),
                      decoration: BoxDecoration(
                        border: Border.all(color: BK.line),
                        borderRadius: BorderRadius.circular(BK.r14),
                      ),
                      child: Text('Belum ada grup opsi.', textAlign: TextAlign.center, style: BKText.bodySmN),
                    )
                  else
                    Container(
                      decoration: BoxDecoration(
                        color: BK.card,
                        border: Border.all(color: BK.line),
                        borderRadius: BorderRadius.circular(BK.r14),
                      ),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        for (var i = 0; i < cat.groups.length; i++) ...[
                          if (i > 0) const Divider(height: 1, color: BK.line),
                          _groupRow(cat, cat.groups[i]),
                        ],
                      ]),
                    ),
                ],
              ),
              ),
              ),
            ),
    );
  }

  Widget _groupRow(MenuOptionCatalog cat, MenuOptionGroup g) {
    final links = cat.links.where((l) => l.groupId == g.id).toList();
    final cats = links.where((l) => l.category != null).map((l) => l.category!).toList();
    final items = links.where((l) => l.fnbItemId != null && !l.exclude).length;
    final excl = links.where((l) => l.exclude).length;
    final where = [
      if (cats.isNotEmpty) cats.join(', '),
      if (items > 0) '$items menu',
      if (excl > 0) 'kecuali $excl menu',
    ].join(' · ');
    final rule = '${g.required ? 'Wajib' : 'Opsional'} · '
        '${g.single ? 'pilih 1' : g.maxSelect > 1 ? 'maks ${g.maxSelect}' : 'bebas'}'
        '${g.isActive ? '' : ' · nonaktif'}';
    // Efek stok per pilihan, mis. "Cup → 1 cup 14oz".
    final stockLines = [
      for (final c in g.choices)
        if (c.stock.isNotEmpty)
          '${c.name} → ${c.stock.map((s) => '${_fmtQty(s.qty)} ${s.ingredientName}').join(', ')}',
    ];
    return InkWell(
      onTap: () => _edit(g),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
        child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(g.name, style: BKText.bodyStrong.copyWith(color: g.isActive ? BK.ink : BK.ink3)),
            Text(rule, style: BKText.captionN),
          ]),
          const SizedBox(height: 2),
          Text(
            g.choices.map((c) => c.priceDelta > 0 ? '${c.name} ${formatDelta(c.priceDelta)}' : c.name).join(' · '),
            style: BKText.bodySmN,
          ),
          Text(where.isEmpty ? 'Belum dipasang ke menu' : 'Dipasang: $where', style: BKText.captionN),
          if (stockLines.isNotEmpty)
            Text('Potong stok: ${stockLines.join(' · ')}', style: BKText.captionN),
        ])),
          const Icon(Icons.chevron_right_rounded, color: BK.ink3),
        ]),
      ),
    );
  }

  String _fmtQty(double q) => q == q.roundToDouble() ? q.toInt().toString() : q.toString();
}

class _DraftStock {
  final String ingredientId;
  final String name;
  final String unit;
  final TextEditingController qty;
  _DraftStock(this.ingredientId, this.name, this.unit, double q)
      : qty = TextEditingController(text: _fmtQty(q));
  static String _fmtQty(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : '$v'.replaceAll('.', ',');
}

class _DraftChoice {
  String? id;
  final TextEditingController name;
  final TextEditingController price;
  bool isDefault;
  final List<_DraftStock> stock;
  _DraftChoice({this.id, String name = '', int price = 0, this.isDefault = false, List<_DraftStock>? stock})
      : name = TextEditingController(text: name),
        price = TextEditingController(text: price > 0 ? rupiah(price) : ''),
        stock = stock ?? [];
}

class _GroupForm extends StatefulWidget {
  final MenuOptionGroup? group;
  final List<MenuOptionLink> links;
  final List<String> categories;
  final FnbRepository repo;
  const _GroupForm({required this.group, required this.links, required this.categories, required this.repo});

  @override
  State<_GroupForm> createState() => _GroupFormState();
}

class _GroupFormState extends State<_GroupForm> {
  late final TextEditingController _name = TextEditingController(text: widget.group?.name ?? '');
  late final TextEditingController _max = TextEditingController(
    text: (widget.group?.maxSelect ?? 1) > 1 ? '${widget.group!.maxSelect}' : '',
  );
  late bool _required = widget.group?.required ?? true;
  late bool _multi = widget.group != null && !widget.group!.single;
  late bool _active = widget.group?.isActive ?? true;
  late final List<_DraftChoice> _choices = widget.group == null
      ? [_DraftChoice(isDefault: true), _DraftChoice()]
      : [
          for (final c in widget.group!.choices)
            _DraftChoice(
              id: c.id,
              name: c.name,
              price: c.priceDelta,
              isDefault: c.isDefault,
              stock: [for (final st in c.stock) _DraftStock(st.ingredientId, st.ingredientName, st.unit, st.qty)],
            ),
        ];
  late final List<String> _cats = widget.links.where((l) => l.category != null).map((l) => l.category!).toList();
  late final List<MenuOptionLink> _itemLinks = widget.links.where((l) => l.fnbItemId != null).toList();
  bool _saving = false;
  // Bahan utk efek stok (modul Stok aktif). null = tak tersedia → editor disembunyikan.
  List<InventoryItem>? _ingredients;

  @override
  void initState() {
    super.initState();
    _loadIngredients();
  }

  Future<void> _loadIngredients() async {
    try {
      final list = await context.read<InventoryRepository>().ingredients(includeSellable: true);
      if (mounted) setState(() => _ingredients = list);
    } catch (_) {/* modul Stok nonaktif → tanpa editor */}
  }

  Future<void> _addStock(_DraftChoice c) async {
    final used = c.stock.map((s) => s.ingredientId).toSet();
    final options = (_ingredients ?? const <InventoryItem>[]).where((i) => !used.contains(i.id)).toList();
    final picked = await showAdaptiveSheet<InventoryItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => BkSheetFrame(
        title: 'Potong stok',
        subtitle: 'Bahan yang dipotong tiap porsi ${c.name.text.trim().isEmpty ? 'pilihan ini' : c.name.text.trim()}',
        child: Column(children: [
          if (options.isEmpty) Text('Belum ada bahan / item stok.', style: BKText.bodySmN),
          for (final i in options)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(i.name, style: BKText.bodyN.copyWith(color: BK.ink)),
              trailing: Text(i.unit, style: BKText.captionN),
              onTap: () => Navigator.of(ctx).pop(i),
            ),
        ]),
      ),
    );
    if (picked == null || !mounted) return;
    setState(() => c.stock.add(_DraftStock(picked.id, picked.name, picked.unit.isEmpty ? 'pcs' : picked.unit, 1)));
  }

  @override
  void dispose() {
    _name.dispose();
    _max.dispose();
    for (final c in _choices) {
      c.name.dispose();
      c.price.dispose();
      for (final st in c.stock) {
        st.qty.dispose();
      }
    }
    super.dispose();
  }

  Future<void> _save() async {
    final choices = _choices.where((c) => c.name.text.trim().isNotEmpty).toList();
    if (_name.text.trim().isEmpty) {
      BkToast.warning(context, 'Nama grup wajib diisi');
      return;
    }
    if (choices.isEmpty) {
      BkToast.warning(context, 'Tambahkan minimal satu pilihan');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.repo.saveOptionGroup(widget.group?.id, {
        'name': _name.text.trim(),
        'required': _required,
        'max_select': _multi ? (int.tryParse(_max.text.trim()) ?? 0) : 1,
        'is_active': _active,
        'choices': [
          for (final c in choices)
            {
              if (c.id != null) 'id': c.id,
              'name': c.name.text.trim(),
              'price_delta': int.tryParse(c.price.text.replaceAll('.', '').trim()) ?? 0,
              'is_default': c.isDefault,
              'stock': [
                for (final st in c.stock)
                  if ((double.tryParse(st.qty.text.trim().replaceAll(',', '.')) ?? 0) > 0)
                    {
                      'ingredient_id': st.ingredientId,
                      'qty': double.parse(st.qty.text.trim().replaceAll(',', '.')),
                      'unit': st.unit,
                    },
              ],
            },
        ],
        'links': [
          for (final cat in _cats) {'category': cat},
          for (final l in _itemLinks) {'fnb_item_id': l.fnbItemId, 'exclude': l.exclude},
        ],
      });
      if (!mounted) return;
      BkToast.success(context, 'Opsi tersimpan');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan opsi', subtitle: '$e');
    }
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        title: Text('Hapus grup "${widget.group!.name}"?'),
        content: const Text('Pesanan lama tetap menyimpan pilihannya.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Batal')),
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Hapus', style: TextStyle(color: BK.crit)),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _saving = true);
    try {
      await widget.repo.deleteOptionGroup(widget.group!.id);
      if (!mounted) return;
      BkToast.success(context, 'Grup opsi dihapus');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menghapus');
    }
  }

  @override
  Widget build(BuildContext context) {
    final allCats = {...widget.categories, ..._cats}.toList();
    final direct = _itemLinks.where((l) => !l.exclude).length;
    final excl = _itemLinks.where((l) => l.exclude).length;
    return BkSheetFrame(
      title: widget.group == null ? 'Grup opsi baru' : 'Ubah grup opsi',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _field(_name, 'Nama grup, mis. Wadah'),
          const SizedBox(height: 12),
          _switch('Wajib dipilih', 'Kasir & pelanggan harus memilih; default terpilih otomatis.', _required,
              (v) => setState(() => _required = v)),
          _switch('Boleh pilih lebih dari satu', _multi ? 'Kosongkan batas = bebas.' : 'Hanya satu pilihan.', _multi,
              (v) => setState(() => _multi = v)),
          if (_multi) ...[
            _field(_max, 'Maksimal pilihan (opsional)', number: true),
            const SizedBox(height: 4),
          ],
          _switch('Aktif', null, _active, (v) => setState(() => _active = v)),
          const SizedBox(height: 12),
          Text('Pilihan', style: BKText.bodyStrong),
          const SizedBox(height: 6),
          for (var i = 0; i < _choices.length; i++) _choiceRow(i),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => setState(() => _choices.add(_DraftChoice())),
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('Tambah pilihan'),
            ),
          ),
          const SizedBox(height: 8),
          Text('Pasang ke kategori', style: BKText.bodyStrong),
          Text('Semua menu di kategori ini otomatis punya opsi ini, termasuk menu baru.', style: BKText.captionN),
          const SizedBox(height: 8),
          if (allCats.isEmpty)
            Text('Belum ada kategori menu.', style: BKText.captionN)
          else
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final c in allCats) _catChip(c),
            ]),
          if (_itemLinks.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              '+ $direct menu dipasang langsung${excl > 0 ? ', $excl menu dikecualikan' : ''} (atur dari form menu).',
              style: BKText.captionN,
            ),
          ],
          const SizedBox(height: 18),
          Row(children: [
            if (widget.group != null)
              TextButton(
                onPressed: _saving ? null : _delete,
                child: const Text('Hapus', style: TextStyle(color: BK.crit)),
              ),
            const Spacer(),
            SizedBox(
              height: 46,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                ),
                onPressed: _saving ? null : _save,
                child: const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
          ]),
        ],
      ),
    );
  }

  Widget _choiceRow(int i) {
    final c = _choices[i];
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _choiceMain(i, c),
        if (_ingredients != null) _stockEditor(c),
      ]),
    );
  }

  Widget _stockEditor(_DraftChoice c) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, top: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (final st in c.stock)
          Row(children: [
            Expanded(child: Text('Potong stok · ${st.name}', style: BKText.captionN)),
            SizedBox(
              width: 64,
              child: TextField(
                controller: st.qty,
                textAlign: TextAlign.right,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9,]'))],
                style: BKText.bodySmN.copyWith(color: BK.ink),
                decoration: InputDecoration(
                  isDense: true,
                  filled: true,
                  fillColor: BK.card2,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r8), borderSide: BorderSide.none),
                ),
              ),
            ),
            const SizedBox(width: 6),
            SizedBox(width: 30, child: Text(st.unit, style: BKText.captionN)),
            IconButton(
              tooltip: 'Hapus efek stok',
              visualDensity: VisualDensity.compact,
              onPressed: () => setState(() {
                st.qty.dispose();
                c.stock.remove(st);
              }),
              icon: const Icon(Icons.close_rounded, size: 16, color: BK.ink3),
            ),
          ]),
        TextButton(
          style: TextButton.styleFrom(padding: EdgeInsets.zero, visualDensity: VisualDensity.compact),
          onPressed: () => _addStock(c),
          child: Text('+ Potong stok', style: BKText.captionN.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
        ),
      ]),
    );
  }

  Widget _choiceMain(int i, _DraftChoice c) {
    return Row(children: [
        Expanded(child: _field(c.name, i == 0 ? 'mis. Gelas' : 'mis. Cup')),
        const SizedBox(width: 8),
        SizedBox(width: 104, child: _field(c.price, '+Rp 0', number: true, rupiahFormat: true)),
        const SizedBox(width: 6),
        GestureDetector(
          onTap: () => setState(() {
            final next = !c.isDefault;
            if (next && !_multi) {
              for (final o in _choices) {
                o.isDefault = false;
              }
            }
            c.isDefault = next;
          }),
          child: Container(
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: c.isDefault ? BK.accentSoft : null,
              border: Border.all(color: c.isDefault ? BK.accent : BK.line),
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Text('Default',
                style: BKText.micro.copyWith(color: c.isDefault ? BK.accent : BK.ink3)),
          ),
        ),
        IconButton(
          tooltip: 'Hapus pilihan',
          visualDensity: VisualDensity.compact,
          onPressed: () => setState(() => _choices.removeAt(i)),
          icon: const Icon(Icons.delete_outline_rounded, size: 20, color: BK.ink3),
        ),
      ]);
  }

  Widget _catChip(String cat) {
    final on = _cats.any((c) => c.toLowerCase() == cat.toLowerCase());
    return GestureDetector(
      onTap: () => setState(() {
        if (on) {
          _cats.removeWhere((c) => c.toLowerCase() == cat.toLowerCase());
        } else {
          _cats.add(cat);
        }
      }),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          border: Border.all(color: on ? BK.accent : BK.line),
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Text(cat, style: BKText.bodySm.copyWith(color: on ? Colors.white : BK.ink2)),
      ),
    );
  }

  Widget _switch(String label, String? hint, bool value, ValueChanged<bool> onChanged) {
    return Row(children: [
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: BKText.bodyN.copyWith(color: BK.ink)),
          if (hint != null) Text(hint, style: BKText.captionN),
        ]),
      ),
      Switch(value: value, activeThumbColor: BK.accent, onChanged: onChanged),
    ]);
  }

  Widget _field(TextEditingController c, String hint, {bool number = false, bool rupiahFormat = false}) {
    return TextField(
      controller: c,
      keyboardType: number ? TextInputType.number : TextInputType.text,
      textAlign: rupiahFormat ? TextAlign.right : TextAlign.start,
      inputFormatters: number ? [FilteringTextInputFormatter.digitsOnly, if (rupiahFormat) _RupiahFormatter()] : null,
      style: BKText.bodyLgN.copyWith(color: BK.ink),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: BKText.bodyLgN.copyWith(color: BK.ink3),
        isDense: true,
        filled: true,
        fillColor: BK.card2,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: BorderSide.none),
      ),
    );
  }
}

/// Format angka ribuan "2.750" saat mengetik tambahan harga.
class _RupiahFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return const TextEditingValue();
    final text = rupiah(int.parse(digits));
    return TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
  }
}
