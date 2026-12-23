/// Kategori paket (opsional), disimpan di resource_items.metadata.group.
/// Paritas web: frontend/src/lib/package-groups.ts. Resource dengan kurang dari
/// dua kategori tetap tampil sebagai daftar datar.
const kUngroupedLabel = 'LAINNYA';

String packageGroupFromMetadata(dynamic metadata) {
  final group = metadata is Map ? metadata['group'] : null;
  return group is String ? group.trim().toUpperCase() : '';
}

/// Nama kategori sesuai urutan paket; paket tanpa kategori masuk "LAINNYA" di
/// akhir. Kosong bila kategorinya kurang dari dua.
List<String> packageGroupNames(Iterable<String> groups) {
  final names = groups.where((g) => g.isNotEmpty).toSet();
  if (names.length < 2) return const [];
  if (groups.any((g) => g.isEmpty)) {
    names
      ..remove(kUngroupedLabel)
      ..add(kUngroupedLabel);
  }
  return names.toList();
}

/// Nama tanpa awalan kategori ("COUPLE - ESSENTIAL" → "ESSENTIAL"), hanya untuk
/// tampilan di dalam kategorinya. Ringkasan & struk tetap memakai nama lengkap.
String shortPackageName(String name, String group) {
  final full = name.trim();
  if (group.isEmpty || !full.toUpperCase().startsWith(group)) return full;
  final rest = RegExp(r'^\s*[-–:|]\s*(.+)$').firstMatch(full.substring(group.length));
  return rest?.group(1) ?? full;
}
