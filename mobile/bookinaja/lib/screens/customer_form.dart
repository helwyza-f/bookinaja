import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../models/customer.dart';
import '../repositories/customers_repository.dart';
import '../ui/toast.dart';

/// Sheet tambah/edit customer (CRM owner). [existing] null = tambah baru.
/// Mengembalikan [Customer] tersimpan (dari server) atau null bila batal.
Future<Customer?> showCustomerForm(BuildContext context, {Customer? existing}) {
  return showModalBottomSheet<Customer>(
    context: context,
    isScrollControlled: true,
    // Jangan menimpa status bar / notch saat sheet memanjang penuh.
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _CustomerFormSheet(existing: existing),
  );
}

const _tiers = ['NEW', 'REGULAR', 'GOLD', 'VIP'];
const _tierLabel = {'NEW': 'Baru', 'REGULAR': 'Reguler', 'GOLD': 'Gold', 'VIP': 'VIP'};

class _CustomerFormSheet extends StatefulWidget {
  final Customer? existing;
  const _CustomerFormSheet({this.existing});
  @override
  State<_CustomerFormSheet> createState() => _CustomerFormSheetState();
}

class _CustomerFormSheetState extends State<_CustomerFormSheet> {
  late final TextEditingController _name;
  late final TextEditingController _phone;
  late final TextEditingController _email;
  late final TextEditingController _city;
  late final TextEditingController _notes;
  late String _tier;
  late String _gender; // '', 'male', 'female'
  DateTime? _birth;
  late bool _marketing;
  bool _saving = false;

  bool get _isEdit => widget.existing != null;
  // Pelanggan punya akun / dipakai bisnis lain → hanya nama panggilan.
  bool get _alias => widget.existing?.nameScope == 'tenant';

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?.name ?? '');
    _phone = TextEditingController(text: e != null && e.phone != '-' ? e.phone : '');
    _email = TextEditingController(text: e?.email ?? '');
    _city = TextEditingController(text: e?.city ?? '');
    _notes = TextEditingController(text: e?.notes ?? '');
    _tier = (e != null && _tiers.contains(e.tier.toUpperCase())) ? e.tier.toUpperCase() : 'NEW';
    _gender = e?.gender ?? '';
    _birth = e?.birthDate;
    _marketing = e?.marketingOptIn ?? false;
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _email.dispose();
    _city.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _pickBirth() async {
    final now = DateTime.now();
    final res = await showDatePicker(
      context: context,
      initialDate: _birth ?? DateTime(now.year - 25),
      firstDate: DateTime(1920),
      lastDate: now,
      builder: (ctx, child) => Theme(
        data: Theme.of(ctx).copyWith(colorScheme: const ColorScheme.light(primary: BK.accent, onPrimary: Colors.white)),
        child: child!,
      ),
    );
    if (res != null) setState(() => _birth = res);
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final phone = _phone.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama wajib diisi');
      return;
    }
    if (phone.isEmpty) {
      BkToast.warning(context, 'Nomor telepon wajib diisi');
      return;
    }
    setState(() => _saving = true);
    final base = widget.existing ?? const Customer(id: '', name: '', phone: '', tier: 'NEW', sessions: 0, spend: 0);
    final draft = base.copyWith(
      name: name,
      phone: phone,
      email: _email.text.trim(),
      tier: _tier,
      city: _city.text.trim(),
      gender: _gender,
      birthDate: _birth,
      marketingOptIn: _marketing,
      notes: _notes.text.trim(),
    );
    try {
      final repo = context.read<CustomersRepository>();
      final saved = _isEdit ? await repo.update(base.id, draft) : await repo.create(draft);
      if (!mounted) return;
      Navigator.of(context).pop(saved);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e'.replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Container(
        decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 10),
            Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2))),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 12, 8, 8),
              child: Row(children: [
                Expanded(child: Text(_isEdit ? 'Edit customer' : 'Tambah customer', style: BKText.t17)),
                IconButton(onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.close_rounded, color: BK.ink3)),
              ]),
            ),
            const Divider(height: 1, color: BK.line),
            Flexible(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
                children: [
                  if (_alias) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                      child: Text(
                        'Pelanggan ini punya akun Bookinaja atau juga pelanggan bisnis lain. Nama & catatan yang kamu ubah hanya berlaku di bisnismu'
                        '${widget.existing!.globalName.isNotEmpty ? ' — nama di akunnya tetap ${widget.existing!.globalName}' : ''}. No. WhatsApp tidak bisa diubah.',
                        style: BKText.captionN.copyWith(color: BK.ink),
                      ),
                    ),
                    const SizedBox(height: 14),
                  ],
                  _field(_alias ? 'Nama panggilan di bisnismu' : 'Nama', _name, hint: 'Nama pelanggan', cap: TextCapitalization.words),
                  const SizedBox(height: 14),
                  _field('Telepon', _phone, hint: '08xx', keyboard: TextInputType.phone, enabled: !_alias),
                  if (!_alias) ...[
                  const SizedBox(height: 14),
                  _field('Email (opsional)', _email, hint: 'nama@email.com', keyboard: TextInputType.emailAddress),
                  const SizedBox(height: 14),
                  _label('Tier'),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, runSpacing: 8, children: [for (final t in _tiers) _chip(_tierLabel[t]!, _tier == t, () => setState(() => _tier = t))]),
                  const SizedBox(height: 14),
                  _field('Kota (opsional)', _city, hint: 'mis. Bandung'),
                  const SizedBox(height: 14),
                  _label('Gender (opsional)'),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, children: [
                    _chip('Laki-laki', _gender == 'male', () => setState(() => _gender = _gender == 'male' ? '' : 'male')),
                    _chip('Perempuan', _gender == 'female', () => setState(() => _gender = _gender == 'female' ? '' : 'female')),
                  ]),
                  const SizedBox(height: 14),
                  _label('Ulang tahun (opsional)'),
                  const SizedBox(height: 6),
                  InkWell(
                    borderRadius: BorderRadius.circular(11),
                    onTap: _pickBirth,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
                      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(11), border: Border.all(color: BK.line)),
                      child: Row(children: [
                        const Icon(Icons.cake_outlined, size: 17, color: BK.accent),
                        const SizedBox(width: 10),
                        Text(_birth == null ? 'Pilih tanggal' : '${_birth!.day}/${_birth!.month}/${_birth!.year}',
                            style: BKText.bodyMd.copyWith(color: _birth == null ? BK.ink3 : BK.ink)),
                        const Spacer(),
                        if (_birth != null)
                          GestureDetector(onTap: () => setState(() => _birth = null), child: const Icon(Icons.close, size: 16, color: BK.ink3)),
                      ]),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.fromLTRB(14, 4, 6, 4),
                    decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
                    child: Row(children: [
                      Expanded(child: Text('Terima promo (marketing)', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w600))),
                      Switch.adaptive(value: _marketing, activeThumbColor: BK.accent, onChanged: (v) => setState(() => _marketing = v)),
                    ]),
                  ),
                  ],
                  const SizedBox(height: 14),
                  _field(_alias ? 'Catatan di bisnismu (opsional)' : 'Catatan (opsional)', _notes,
                      hint: 'Preferensi, alergi, riwayat, dll.', maxLines: 3),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.fromLTRB(18, 10, 18, 12),
              decoration: const BoxDecoration(color: BK.bg, border: Border(top: BorderSide(color: BK.line))),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15)),
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text(_isEdit ? 'Simpan perubahan' : 'Tambah customer', style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _label(String s) => Text(s, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2));

  Widget _field(String label, TextEditingController c,
      {String? hint,
      int maxLines = 1,
      TextInputType? keyboard,
      TextCapitalization cap = TextCapitalization.none,
      bool enabled = true}) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _label(label),
      const SizedBox(height: 5),
      TextField(
        controller: c,
        enabled: enabled,
        maxLines: maxLines,
        keyboardType: keyboard,
        textCapitalization: cap,
        style: BKText.bodyN.copyWith(color: BK.ink),
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
          isDense: true,
          filled: true,
          fillColor: BK.card,
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: BK.accent)),
        ),
      ),
    ]);
  }

  Widget _chip(String label, bool sel, VoidCallback onTap) => GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          decoration: BoxDecoration(
            color: sel ? BK.accent : BK.card,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: sel ? BK.accent : BK.line),
          ),
          child: Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: sel ? Colors.white : BK.ink2)),
        ),
      );
}
