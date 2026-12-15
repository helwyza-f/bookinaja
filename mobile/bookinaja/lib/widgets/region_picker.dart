import 'package:flutter/material.dart';

import '../data/id_regions.dart';
import '../theme.dart';

/// Pemilih Provinsi → Kota/Kabupaten → Kecamatan (bertingkat). Provinsi lengkap
/// (34); kota/kecamatan bisa ratusan → dibuka lewat sheet dgn pencarian. Ganti
/// provinsi mereset kota+kecamatan; ganti kota mereset kecamatan. Dataset dari
/// [IdRegions] (aset lokal).
class RegionPicker extends StatelessWidget {
  const RegionPicker({
    super.key,
    required this.province,
    required this.city,
    required this.district,
    required this.onChanged,
    this.enabled = true,
  });

  final String province;
  final String city;
  final String district;

  /// Dipanggil dengan (provinsi, kota, kecamatan). Ganti provinsi → kota &
  /// kecamatan dikosongkan; ganti kota → kecamatan dikosongkan.
  final void Function(String province, String city, String district) onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final cityEnabled = enabled && province.isNotEmpty;
    final districtEnabled = cityEnabled && city.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _field(
          context,
          label: 'PROVINSI',
          value: province,
          hint: 'Pilih provinsi',
          onTap: !enabled
              ? null
              : () async {
                  final sel = await _pickSheet(
                    context,
                    'Pilih Provinsi',
                    IdRegions.provinces,
                    province,
                  );
                  if (sel != null)
                    onChanged(sel, '', ''); // reset kota + kecamatan
                },
        ),
        const SizedBox(height: 12),
        _field(
          context,
          label: 'KOTA / KABUPATEN',
          value: city,
          hint: province.isEmpty
              ? 'Pilih provinsi dulu'
              : 'Pilih kota / kabupaten',
          onTap: !cityEnabled
              ? null
              : () async {
                  final sel = await _pickSheet(
                    context,
                    'Pilih Kota / Kabupaten',
                    IdRegions.citiesOf(province),
                    city,
                  );
                  if (sel != null)
                    onChanged(province, sel, ''); // reset kecamatan
                },
        ),
        const SizedBox(height: 12),
        _field(
          context,
          label: 'KECAMATAN',
          value: district,
          hint: city.isEmpty ? 'Pilih kota dulu' : 'Pilih kecamatan',
          onTap: !districtEnabled
              ? null
              : () async {
                  final sel = await _pickSheet(
                    context,
                    'Pilih Kecamatan',
                    IdRegions.districtsOf(province, city),
                    district,
                  );
                  if (sel != null) onChanged(province, city, sel);
                },
        ),
      ],
    );
  }

  Widget _field(
    BuildContext context, {
    required String label,
    required String value,
    required String hint,
    VoidCallback? onTap,
  }) {
    final hasValue = value.trim().isNotEmpty;
    final dim = onTap == null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: BKText.small.copyWith(
            fontWeight: FontWeight.w800,
            color: BK.ink3,
            letterSpacing: 1.1,
          ),
        ),
        const SizedBox(height: 8),
        InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(BK.r14),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
            decoration: BoxDecoration(
              color: dim ? BK.card2 : BK.card,
              borderRadius: BorderRadius.circular(BK.r14),
              border: Border.all(color: BK.line),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    hasValue ? value : hint,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyN.copyWith(
                      color: hasValue ? BK.ink : BK.ink3,
                      fontWeight: hasValue ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ),
                Icon(
                  Icons.keyboard_arrow_down_rounded,
                  size: 20,
                  color: dim ? BK.line : BK.ink3,
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// Sheet pencarian: daftar besar (kota) tetap enak dicari.
  Future<String?> _pickSheet(
    BuildContext context,
    String title,
    List<String> items,
    String selected,
  ) {
    return showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.bg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (ctx) =>
          _SearchList(title: title, items: items, selected: selected),
    );
  }
}

class _SearchList extends StatefulWidget {
  const _SearchList({
    required this.title,
    required this.items,
    required this.selected,
  });
  final String title;
  final List<String> items;
  final String selected;

  @override
  State<_SearchList> createState() => _SearchListState();
}

class _SearchListState extends State<_SearchList> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final q = _q.trim().toLowerCase();
    final list = q.isEmpty
        ? widget.items
        : widget.items.where((e) => e.toLowerCase().contains(q)).toList();
    final maxH = MediaQuery.of(context).size.height * 0.75;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(context).viewInsets.bottom,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 10),
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: BK.line,
                    borderRadius: BorderRadius.circular(BK.rPill),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 10),
                child: Row(
                  children: [
                    Expanded(child: Text(widget.title, style: BKText.title)),
                    IconButton(
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(Icons.close_rounded, color: BK.ink3),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
                child: TextField(
                  autofocus: true,
                  onChanged: (v) => setState(() => _q = v),
                  style: BKText.bodyN,
                  decoration: InputDecoration(
                    hintText: 'Cari…',
                    hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
                    prefixIcon: const Icon(
                      Icons.search_rounded,
                      size: 20,
                      color: BK.ink3,
                    ),
                    isDense: true,
                    filled: true,
                    fillColor: BK.card,
                    contentPadding: const EdgeInsets.symmetric(vertical: 12),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(BK.rPill),
                      borderSide: const BorderSide(color: BK.line),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(BK.rPill),
                      borderSide: const BorderSide(color: BK.line),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(BK.rPill),
                      borderSide: const BorderSide(color: BK.accent),
                    ),
                  ),
                ),
              ),
              Flexible(
                child: list.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(28),
                        child: Text(
                          'Tidak ketemu.',
                          style: BKText.bodyN.copyWith(color: BK.ink3),
                        ),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
                        itemCount: list.length,
                        separatorBuilder: (_, _) => const Divider(
                          height: 1,
                          color: BK.line,
                          indent: 16,
                          endIndent: 16,
                        ),
                        itemBuilder: (_, i) {
                          final item = list[i];
                          final on = item == widget.selected;
                          return ListTile(
                            title: Text(
                              item,
                              style: BKText.bodyLg.copyWith(
                                fontWeight: on
                                    ? FontWeight.w800
                                    : FontWeight.w500,
                                color: on ? BK.accent : BK.ink,
                              ),
                            ),
                            trailing: on
                                ? const Icon(
                                    Icons.check_rounded,
                                    color: BK.accent,
                                    size: 20,
                                  )
                                : null,
                            onTap: () => Navigator.of(context).pop(item),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
