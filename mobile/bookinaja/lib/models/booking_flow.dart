/// Setelan "Alur booking" (Paket dulu / Ruang dulu). Disimpan sebagai gaya
/// katalog di halaman depan, sama dengan web (resource-actions-menu.tsx).
Map<String, dynamic>? _catalogOf(dynamic page) {
  final sections = page is Map ? page['sections'] : null;
  if (sections is! List) return null;
  for (final s in sections.whereType<Map>()) {
    if (s['id'] == 'catalog') return Map<String, dynamic>.from(s);
  }
  return null;
}

bool hasCatalogSection(dynamic page) => _catalogOf(page) != null;

bool isPackageFirstPage(dynamic page) => _catalogOf(page)?['variant'] == 'packages';

/// Salinan [page] dengan alur baru. Gaya sebelumnya diingat di props supaya
/// bisa kembali persis; bagian lain tidak disentuh.
Map<String, dynamic> withPackageFirst(Map<String, dynamic> page, bool packageFirst) => {
      ...page,
      'sections': [
        for (final s in page['sections'] as List)
          if (s is Map && s['id'] == 'catalog')
            if (packageFirst)
              {
                ...s,
                'variant': 'packages',
                'props': {...?(s['props'] as Map?), 'room_variant': s['variant']},
              }
            else
              {...s, 'variant': _roomVariant(s)}
          else
            s,
      ],
    };

String _roomVariant(Map section) {
  final saved = (section['props'] as Map?)?['room_variant'];
  return saved is String && saved.isNotEmpty ? saved : 'cards';
}
