import 'package:flutter/foundation.dart';
import '../models/admin_resource.dart';
import '../models/booking_flow.dart';
import '../models/package_twins.dart';
import '../repositories/catalog_repository.dart';
import '../repositories/resource_admin_repository.dart';
import '../repositories/settings_repository.dart';
import 'async_value.dart';

/// State daftar resource - muat, toggle aktif/nonaktif, hapus.
class ResourcesController extends ChangeNotifier {
  ResourcesController(this._repo, this._settings, this._catalog) {
    load();
    loadBookingFlow();
  }
  final ResourceAdminRepository _repo;
  final SettingsRepository _settings;
  final CatalogRepository _catalog;

  AsyncValue<List<ResourceListItem>> state = const AsyncValue.loading();
  String? error;
  final Set<String> _busy = {}; // id yang sedang diproses (toggle)
  String categoryFilter = ''; // '' = semua kategori

  List<ResourceListItem> get items => state.data ?? const [];
  bool isBusy(String id) => _busy.contains(id);

  /// Kategori unik (untuk chip filter), terurut. Digabung case-insensitive
  /// dan ditampilkan kapital agar "Badminton" & "BADMINTON" jadi satu chip.
  List<String> get categories {
    final map = <String, String>{}; // key lower → tampilan (kapital)
    for (final r in items) {
      final cat = r.category.trim();
      if (cat.isEmpty) continue;
      map.putIfAbsent(cat.toLowerCase(), () => cat.toUpperCase());
    }
    final list = map.values.toList()..sort();
    return list;
  }

  /// Daftar setelah filter kategori aktif.
  List<ResourceListItem> get filtered {
    if (categoryFilter.isEmpty) return items;
    final q = categoryFilter.toLowerCase();
    return items.where((r) => r.category.trim().toLowerCase() == q).toList();
  }

  /// Mode atur urutan (filter kategori dimatikan selama mode ini).
  bool reordering = false;
  bool savingOrder = false;

  void toggleReorder() {
    reordering = !reordering;
    categoryFilter = '';
    notifyListeners();
  }

  /// Pindahkan item hasil drag ([oldIndex] → [newIndex], index sudah
  /// disesuaikan - onReorderItem) lalu simpan; rollback bila gagal.
  Future<bool> reorder(int oldIndex, int newIndex) async {
    final list = List<ResourceListItem>.of(items);
    if (savingOrder || oldIndex < 0 || oldIndex >= list.length) return true;
    if (newIndex == oldIndex) return true;
    final prev = state;
    list.insert(newIndex, list.removeAt(oldIndex));
    state = AsyncValue.data(list);
    savingOrder = true;
    notifyListeners();
    var ok = true;
    try {
      await _repo.reorder(list.map((e) => e.id).toList());
    } catch (e) {
      state = prev;
      error = 'Gagal menyimpan urutan';
      ok = false;
    }
    savingOrder = false;
    notifyListeners();
    return ok;
  }

  /// Alur booking (Paket dulu / Ruang dulu). null = pilihannya tidak
  /// ditampilkan: tanpa izin, atau belum ada paket berkategori.
  bool? packageFirst;

  /// "Paket dulu" hanya bisa dipilih bila ada paket berkategori: tanpa itu
  /// pelanggan tidak punya jenis yang bisa dipilih.
  bool hasPackageGroups = false;

  Future<void> loadBookingFlow() async {
    try {
      final page = (await _settings.getPageBuilder())['page'];
      if (!hasCatalogSection(page)) return;
      final rooms = await _catalog.pricingCatalog();
      hasPackageGroups = rooms.any((r) => r.packages.any((p) => p.group.isNotEmpty));
      packageFirst = isPackageFirstPage(page);
      if (!_disposed) notifyListeners();
    } catch (_) {
      // Tanpa izin atur halaman: pilihan ini tidak ditampilkan.
    }
  }

  Future<bool> setPackageFirst(bool next) async {
    try {
      // Ambil yang terbaru supaya perubahan lain di halaman depan tidak tertimpa.
      final data = await _settings.getPageBuilder();
      await _settings.savePageBuilder(
        page: withPackageFirst(Map<String, dynamic>.from(data['page'] as Map), next),
        theme: data['theme'],
        bookingForm: data['booking_form'],
      );
      packageFirst = next;
      if (!_disposed) notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  bool _disposed = false;

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void setCategory(String category) {
    categoryFilter = category;
    notifyListeners();
  }

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      state = AsyncValue.data(await _repo.list());
    } catch (e) {
      state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Toggle Aktif/Nonaktif. Fetch detail dulu agar PUT tak menghapus field lain
  /// (backend Update menimpa kolom yang dikirim).
  Future<bool> toggleStatus(ResourceListItem item) async {
    if (_busy.contains(item.id)) return false;
    _busy.add(item.id);
    error = null;
    notifyListeners();
    try {
      final detail = await _repo.detail(item.id);
      final next = detail.isActive ? kStatusInactive : kStatusActive;
      await _repo.setStatus(detail, next);
      _replaceLocal(ResourceListItem(
        id: item.id,
        name: item.name,
        category: item.category,
        status: next,
        imageUrl: item.imageUrl,
        description: item.description,
        mainOptionCount: item.mainOptionCount,
        addonCount: item.addonCount,
      ));
      return true;
    } catch (e) {
      error = e.toString();
      return false;
    } finally {
      _busy.remove(item.id);
      notifyListeners();
    }
  }

  Future<bool> remove(String id) async {
    error = null;
    try {
      await _repo.delete(id);
      state = AsyncValue.data(items.where((e) => e.id != id).toList());
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  void _replaceLocal(ResourceListItem item) {
    if (!state.hasData) return;
    state = AsyncValue.data([
      for (final e in items) if (e.id == item.id) item else e,
    ]);
  }
}

/// State layar detail/edit satu resource - data utama + items (opsi & addon).
class ResourceDetailController extends ChangeNotifier {
  ResourceDetailController(this._repo, this._id) {
    load();
  }
  final ResourceAdminRepository _repo;
  final String _id;

  AsyncValue<AdminResource> state = const AsyncValue.loading();
  bool saving = false;
  String? error;

  AdminResource? get resource => state.data;

  /// Kategori yang sudah dipakai resource lain (utk chip pilih kategori).
  Future<List<String>> existingCategories() async {
    try {
      final list = await _repo.list();
      final set = <String>{
        for (final r in list)
          if (r.category.trim().isNotEmpty) r.category.trim().toUpperCase()
      };
      return set.toList()..sort();
    } catch (_) {
      return const [];
    }
  }

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      state = AsyncValue.data(await _repo.detail(_id));
    } catch (e) {
      state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Mode atur urutan paket (opsi harga) - pola sama dgn layar Resource:
  /// tahan & seret, urutan disimpan otomatis saat dilepas.
  List<ResourceItem>? orderMain;
  bool savingOrder = false;
  bool get reorderingItems => orderMain != null;

  void toggleItemReorder() {
    if (orderMain != null) {
      orderMain = null;
      notifyListeners();
      load();
      return;
    }
    orderMain = List<ResourceItem>.of(resource?.mainOptions ?? const []);
    notifyListeners();
  }

  /// Pindahkan paket ([oldIndex] → [newIndex], index sudah disesuaikan -
  /// onReorderItem) lalu simpan; rollback bila gagal.
  Future<bool> reorderItem(int oldIndex, int newIndex) async {
    final list = orderMain;
    if (list == null || savingOrder || oldIndex < 0 || oldIndex >= list.length) return true;
    if (newIndex == oldIndex) return true;
    final prev = List<ResourceItem>.of(list);
    list.insert(newIndex, list.removeAt(oldIndex));
    savingOrder = true;
    notifyListeners();
    var ok = true;
    try {
      await _repo.reorderItems(_id, list.map((e) => e.id).toList());
    } catch (e) {
      orderMain = prev;
      error = 'Gagal menyimpan urutan';
      ok = false;
    }
    savingOrder = false;
    notifyListeners();
    return ok;
  }

  /// Update resource state locally (untuk UI real-time).
  void editResource(AdminResource next) {
    state = AsyncValue.data(next);
    notifyListeners();
  }

  /// Simpan perubahan data utama (nama, kategori, deskripsi, status, DP override, dsb.).
  Future<bool> saveBasics(AdminResource next) async {
    saving = true;
    error = null;
    notifyListeners();
    try {
      await _repo.update(next);
      state = AsyncValue.data(next);
      return true;
    } catch (e) {
      error = e.toString();
      return false;
    } finally {
      saving = false;
      notifyListeners();
    }
  }

  Future<bool> toggleActive() async {
    final r = resource;
    if (r == null) return false;
    return saveBasics(r.copyWith(status: r.isActive ? kStatusInactive : kStatusActive));
  }

  /// Tambah atau update item (opsi harga / addon).
  Future<bool> saveItem(ResourceItem item) async {
    final r = resource;
    if (r == null) return false;
    error = null;
    try {
      ResourceItem saved;
      if (item.id.isEmpty) {
        saved = await _repo.addItem(r.id, item);
      } else {
        await _repo.updateItem(item);
        saved = item;
      }
      // Bila item ini di-set default, item lain di tipe yang sama tidak lagi default.
      final list = <ResourceItem>[];
      var replaced = false;
      for (final e in r.items) {
        if (e.id == saved.id) {
          list.add(saved);
          replaced = true;
        } else if (saved.isDefault && e.isMain == saved.isMain) {
          list.add(e.copyWith(isDefault: false));
        } else {
          list.add(e);
        }
      }
      if (!replaced) list.add(saved);
      state = AsyncValue.data(r.copyWith(items: list));
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> deleteItem(String itemId) async {
    final r = resource;
    if (r == null) return false;
    error = null;
    try {
      await _repo.deleteItem(itemId);
      state = AsyncValue.data(r.copyWith(items: r.items.where((e) => e.id != itemId).toList()));
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  /// Terapkan perubahan ke paket kembar di ruang lain. Mengembalikan nama ruang
  /// yang gagal.
  Future<List<String>> saveTwins(List<PackageTwin> twins) async {
    final failed = <String>[];
    for (final t in twins) {
      try {
        await _repo.updateItem(t.item);
      } catch (_) {
        failed.add(t.roomName);
      }
    }
    return failed;
  }

  /// Ruang lain yang punya kategori paket yang sama.
  Future<List<AdminResource>> otherRoomsWithGroup(String group) async {
    try {
      return roomsWithGroup(await _repo.otherRooms(_id), group);
    } catch (_) {
      return const [];
    }
  }

  Future<bool> setGroupImageIn(List<AdminResource> rooms, String group, String url) async {
    try {
      for (final r in rooms) {
        await _repo.setGroupImage(r.id, group, url);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<String> uploadCover(String filePath) => _repo.uploadCover(filePath);

  /// Pasang/hapus foto kategori paket ([url] kosong = hapus).
  Future<bool> setGroupImage(String group, String url) async {
    saving = true;
    error = null;
    notifyListeners();
    try {
      state = AsyncValue.data(await _repo.setGroupImage(_id, group, url));
      return true;
    } catch (e) {
      error = e.toString();
      return false;
    } finally {
      saving = false;
      notifyListeners();
    }
  }

  /// Upload foto galeri lalu simpan (append ke `gallery`).
  Future<bool> addGalleryImages(List<String> paths) async {
    final r = resource;
    if (r == null || paths.isEmpty) return false;
    saving = true;
    error = null;
    notifyListeners();
    try {
      final urls = await _repo.uploadGallery(paths);
      final next = r.copyWith(gallery: [...r.gallery, ...urls]);
      await _repo.update(next);
      state = AsyncValue.data(next);
      return true;
    } catch (e) {
      error = e.toString();
      return false;
    } finally {
      saving = false;
      notifyListeners();
    }
  }

  /// Hapus satu foto dari galeri lalu simpan.
  Future<bool> removeGalleryImage(String url) async {
    final r = resource;
    if (r == null) return false;
    return saveBasics(r.copyWith(gallery: r.gallery.where((u) => u != url).toList()));
  }
}
