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

const _keepUpper = {'ID', 'WI', 'VIP', 'VVIP', 'PS4', 'PS5', 'HD', 'AC'};

/// "PET & OWNER" → "Pet & Owner". Nama yang sudah campuran huruf dibiarkan.
/// Paritas web: frontend/src/lib/package-offers.ts.
String readableName(String name) {
  final text = name.trim();
  if (text != text.toUpperCase()) return text;
  return text.replaceAllMapped(RegExp('[A-Z][A-Z0-9]*'), (m) {
    final word = m[0]!;
    return _keepUpper.contains(word) ? word : word[0] + word.substring(1).toLowerCase();
  });
}

/// "SIGNATURE (20 MENIT)" → nama "Signature", keterangan "20 menit".
({String name, String detail}) splitPackageDetail(String name) {
  final match = RegExp(r'^(.+?)\s*\(([^()]+)\)$').firstMatch(name.trim());
  if (match == null) return (name: readableName(name), detail: '');
  final detail = match[2]!.trim();
  return (
    name: readableName(match[1]!),
    detail: detail == detail.toUpperCase() ? detail.toLowerCase() : detail,
  );
}

/// Isi paket seperti yang ditulis pemilik (metadata.points).
List<String> packagePointsFromMetadata(dynamic metadata) {
  final raw = metadata is Map ? metadata['points'] : null;
  return raw is List ? raw.whereType<String>().where((p) => p.trim().isNotEmpty).toList() : const [];
}

/// Teks bebas "satu isi per baris" → daftar isi, tanpa tanda daftar di depan.
List<String> parsePackagePoints(String text) => text
    .split('\n')
    .map((line) => line.replaceFirst(RegExp(r'^\s*[-•*✓✔]\s*'), '').trim())
    .where((line) => line.isNotEmpty)
    .toList();
