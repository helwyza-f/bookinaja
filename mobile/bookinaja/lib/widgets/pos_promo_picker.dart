import 'package:flutter/material.dart';

import 'package:provider/provider.dart';

import '../models/permissions.dart';
import '../models/pos_promo_option.dart';
import '../screens/promo_form_screen.dart';
import '../state/auth_controller.dart';
import '../theme.dart';

/// Isi sheet "Pilih promo" di kasir: kasir cukup MEMILIH promo yang tersedia
/// (sudah disaring syarat min. belanja, hari/jam, kuota), tanpa ketik kode.
/// Input kode manual jadi opsi terakhir di bawah.
///
/// [onApply] menerima kode promo & mengembalikan pesan error (null = sukses).
/// [blockedReason] bila terisi (mis. reward/poin sedang dipakai) → daftar
/// dinonaktifkan karena promo XOR reward/poin.
class PosPromoPicker extends StatefulWidget {
  const PosPromoPicker({
    super.key,
    required this.load,
    required this.onApply,
    this.blockedReason,
    this.dialog = false,
  });

  final Future<List<PosPromoOption>> Function() load;
  final Future<String?> Function(String code) onApply;
  final String? blockedReason;
  final bool dialog;

  @override
  State<PosPromoPicker> createState() => _PosPromoPickerState();
}

class _PosPromoPickerState extends State<PosPromoPicker> {
  List<PosPromoOption> _items = const [];
  bool _loading = true;
  String? _loadError;
  String? _applyingCode; // kode yang sedang diterapkan
  String? _error;
  bool _manual = false;
  String _query = ''; // filter cari (muncul saat promo banyak)
  final _codeCtrl = TextEditingController();

  /// Promo yang tampil setelah difilter kotak cari (nama/kode).
  List<PosPromoOption> get _visible {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return _items;
    return _items
        .where(
          (o) =>
              o.name.toLowerCase().contains(q) ||
              o.code.toLowerCase().contains(q),
        )
        .toList();
  }

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  @override
  void dispose() {
    _codeCtrl.dispose();
    super.dispose();
  }

  /// Buka form buat promo (tanpa meninggalkan kasir), lalu muat ulang daftar.
  Future<void> _createPromo() async {
    await Navigator.of(
      context,
    ).push(MaterialPageRoute(builder: (_) => const PromoFormScreen()));
    if (!mounted) return;
    setState(() {
      _loading = true;
      _loadError = null;
    });
    await _fetch();
  }

  Future<void> _fetch() async {
    try {
      final items = await widget.load();
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
        // Ada promo → input kode manual disembunyikan di balik tautan.
        _manual = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadError = '$e'.replaceFirst('Exception: ', '');
        _manual = true;
      });
    }
  }

  Future<void> _apply(String code) async {
    code = code.trim();
    if (code.isEmpty || _applyingCode != null) return;
    setState(() {
      _applyingCode = code;
      _error = null;
    });
    final err = await widget.onApply(code);
    if (!mounted) return;
    if (err == null) {
      Navigator.of(context).pop(true);
    } else {
      setState(() {
        _applyingCode = null;
        _error = err;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final blocked = widget.blockedReason;
    final maxH = MediaQuery.of(context).size.height * 0.78;
    return Container(
      constraints: BoxConstraints(maxHeight: maxH),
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
          const Text('Pilih promo', style: BKText.title),
          const SizedBox(height: 4),
          Text(
            'Ketuk promo untuk memotong total order.',
            style: BKText.captionN,
          ),
          const SizedBox(height: 12),
          if (blocked != null)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Text(blocked, style: BKText.captionN),
            ),
          Flexible(
            child: _loading
                ? _skeleton()
                : ListView(
                    shrinkWrap: true,
                    children: [
                      if (_items.isEmpty && _loadError == null) _emptyState(),
                      if (_loadError != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(
                            'Gagal memuat promo: $_loadError',
                            style: BKText.captionN.copyWith(color: BK.crit),
                          ),
                        ),
                      // Kotak cari hanya saat promonya banyak - biar nggak perlu
                      // scroll panjang mencari satu kode.
                      if (_items.length > 6) ...[
                        _searchField(),
                        const SizedBox(height: 10),
                      ],
                      if (_items.isNotEmpty && _visible.isEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(
                            'Tidak ada promo cocok "${_query.trim()}".',
                            style: BKText.bodySmN,
                          ),
                        ),
                      for (final o in _visible) _tile(o, blocked != null),
                      if (_error != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4, bottom: 4),
                          child: Text(
                            _error!,
                            style: BKText.captionN.copyWith(color: BK.crit),
                          ),
                        ),
                      const SizedBox(height: 4),
                      _manualEntry(blocked != null),
                      if (_items.isNotEmpty && _canCreate)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            onPressed: _createPromo,
                            icon: const Icon(Icons.add_rounded, size: 16),
                            label: const Text('Buat promo baru'),
                          ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  bool get _canCreate => context.read<AuthController>().can(Perm.promosCreate);

  /// Belum ada promo → kartu ajakan "Buat promo" (bila berizin).
  Widget _emptyState() {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(BK.s4),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: const Icon(Icons.local_offer_outlined, color: BK.accent),
          ),
          const SizedBox(height: BK.s2),
          const Text('Belum ada promo aktif', style: BKText.bodyMd),
          const SizedBox(height: 2),
          Text(
            _canCreate
                ? 'Buat promo (diskon % atau nominal), langsung bisa dipakai di order ini.'
                : 'Belum ada promo yang berlaku untuk transaksi ini.',
            textAlign: TextAlign.center,
            style: BKText.hintN,
          ),
          if (_canCreate) ...[
            const SizedBox(height: BK.s3),
            FilledButton.icon(
              onPressed: _createPromo,
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text(
                'Buat promo',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Placeholder saat memuat - sebentuk dgn baris promo (badge + 2 garis +
  /// nominal) supaya sheet buka langsung seukuran kontennya & tak "loncat"
  /// mengecil setelah data datang.
  Widget _skeleton() {
    Widget bar(double w, double h) => Container(
      width: w,
      height: h,
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.r4),
      ),
    );
    Widget tile() => Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          bar(48, 36),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [bar(120, 12), const SizedBox(height: 7), bar(80, 10)],
            ),
          ),
          const SizedBox(width: 12),
          bar(56, 12),
        ],
      ),
    );
    return Column(mainAxisSize: MainAxisSize.min, children: [tile(), tile()]);
  }

  Widget _tile(PosPromoOption o, bool blocked) {
    final usable = o.eligible && !blocked;
    final enabled = usable && _applyingCode == null;
    final busy = _applyingCode == o.code;
    final accent = usable ? BK.accent : BK.ink3;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Opacity(
        opacity: usable ? 1 : 0.55,
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: enabled ? () => _apply(o.code) : null,
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: BK.line),
            ),
            child: Row(
              children: [
                Container(
                  constraints: const BoxConstraints(minWidth: 56),
                  padding: const EdgeInsets.symmetric(
                    vertical: 8,
                    horizontal: 8,
                  ),
                  decoration: BoxDecoration(
                    color: usable ? BK.accentSoft : BK.card2,
                    borderRadius: BorderRadius.circular(BK.r10),
                  ),
                  child: Text(
                    o.badge,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: accent,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(o.name, style: BKText.bodyStrong),
                      const SizedBox(height: 2),
                      Text(
                        o.eligible
                            ? 'Kode ${o.code}'
                            : (o.reason.isEmpty
                                  ? 'Belum memenuhi syarat'
                                  : o.reason),
                        style: BKText.smallN,
                      ),
                    ],
                  ),
                ),
                if (busy)
                  const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                else if (o.eligible && o.discountAmount > 0)
                  Text(
                    '− Rp${rupiah(o.discountAmount)}',
                    style: BKText.bodyMd.copyWith(
                      color: BK.live,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _searchField() {
    return TextField(
      onChanged: (v) => setState(() => _query = v),
      textInputAction: TextInputAction.search,
      decoration: InputDecoration(
        hintText: 'Cari promo (nama / kode)',
        hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
        isDense: true,
        filled: true,
        fillColor: BK.card2,
        prefixIcon: const Icon(Icons.search_rounded, size: 18, color: BK.ink3),
        contentPadding: const EdgeInsets.symmetric(
          vertical: 11,
          horizontal: 12,
        ),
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
    );
  }

  Widget _manualEntry(bool blocked) {
    if (!_manual) {
      return Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: blocked ? null : () => setState(() => _manual = true),
          icon: const Icon(Icons.keyboard_alt_outlined, size: 16),
          label: const Text('Punya kode? Ketik manual'),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 4),
        Text('Atau ketik kode promo', style: BKText.captionN),
        const SizedBox(height: 8),
        TextField(
          controller: _codeCtrl,
          enabled: !blocked,
          autofocus: _items.isEmpty,
          textCapitalization: TextCapitalization.characters,
          textInputAction: TextInputAction.done,
          onSubmitted: (v) => _apply(v),
          decoration: InputDecoration(
            hintText: 'mis. HEMAT10',
            hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
            isDense: true,
            filled: true,
            fillColor: BK.card2,
            prefixIcon: const Icon(
              Icons.local_offer_outlined,
              size: 18,
              color: BK.ink3,
            ),
            contentPadding: const EdgeInsets.symmetric(
              vertical: 13,
              horizontal: 12,
            ),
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
        const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              padding: const EdgeInsets.symmetric(vertical: 13),
            ),
            onPressed: (blocked || _applyingCode != null)
                ? null
                : () => _apply(_codeCtrl.text),
            child: const Text(
              'Terapkan kode',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ),
      ],
    );
  }
}
