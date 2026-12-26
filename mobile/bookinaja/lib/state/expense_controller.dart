import 'package:flutter/foundation.dart';
import '../models/expense.dart';
import '../repositories/expense_repository.dart';
import 'async_value.dart';
import '../utils/biz_time.dart';

/// State layar Biaya Operasional - muat daftar + ringkasan dengan filter
/// (kategori & rentang tanggal), pencarian lokal, plus tambah/edit/hapus.
class ExpenseController extends ChangeNotifier {
  ExpenseController(this._repo) {
    final now = bizNow();
    from = DateTime(now.year, now.month, 1);
    to = DateTime(now.year, now.month, now.day);
    load();
  }
  final ExpenseRepository _repo;

  AsyncValue<List<Expense>> state = const AsyncValue.loading();
  String query = '';
  String category = 'all';
  /// Urutan daftar: newest | oldest | largest.
  String sort = 'newest';
  late DateTime from;
  late DateTime to;
  String? error;

  List<Expense> get items => state.data ?? const [];

  /// Kategori yang benar-benar dipakai dalam rentang termuat (untuk chip filter
  /// dinamis) - bukan daftar tetap. Urut alfabet.
  List<String> get usedCategories {
    final set = items
        .map((e) => e.category.trim())
        .where((c) => c.isNotEmpty)
        .toSet()
        .toList()
      ..sort();
    return set;
  }

  /// Filter kategori + pencarian (judul/kategori/vendor/catatan) - keduanya
  /// LOKAL agar chip stabil (tak ikut menyusut saat satu kategori dipilih) &
  /// ganti kategori instan tanpa round-trip. Urut tanggal terbaru dulu.
  List<Expense> get filtered {
    final q = query.trim().toLowerCase();
    final list = items.where((e) {
      if (category != 'all' && e.category.trim() != category) return false;
      if (q.isEmpty) return true;
      final hay = [e.title, e.category, e.vendor, e.notes].join(' ').toLowerCase();
      return hay.contains(q);
    }).toList();
    switch (sort) {
      case 'largest':
        list.sort((a, b) => b.amount.compareTo(a.amount));
      case 'oldest':
        list.sort((a, b) => (a.expenseDate ?? DateTime(0)).compareTo(b.expenseDate ?? DateTime(0)));
      default:
        list.sort((a, b) => (b.expenseDate ?? DateTime(0)).compareTo(a.expenseDate ?? DateTime(0)));
    }
    return list;
  }

  /// Total pengeluaran untuk hasil terfilter saat ini (lokal - sadar kategori).
  int get totalAmount => filtered.fold(0, (a, e) => a + e.amount);

  bool get isFilterActive =>
      query.trim().isNotEmpty || category != 'all' || !_isDefaultRange;

  bool get _isDefaultRange {
    final now = bizNow();
    final first = DateTime(now.year, now.month, 1);
    return from.year == first.year &&
        from.month == first.month &&
        from.day == first.day &&
        to.year == now.year &&
        to.month == now.month &&
        to.day == now.day;
  }

  void search(String q) {
    query = q;
    notifyListeners();
  }

  /// Total per kategori (hasil filter pencarian, abaikan filter kategori) -
  /// untuk ringkasan "Per kategori". Urut nominal terbesar.
  List<(String, int, int)> get byCategory {
    final m = <String, (int, int)>{};
    for (final e in filtered) {
      final k = e.category.trim().isEmpty ? 'Lainnya' : e.category.trim();
      final v = m[k] ?? (0, 0);
      m[k] = (v.$1 + e.amount, v.$2 + 1);
    }
    final out = [for (final en in m.entries) (en.key, en.value.$1, en.value.$2)]
      ..sort((a, b) => b.$2.compareTo(a.$2));
    return out;
  }

  void setSort(String s) {
    if (s == sort) return;
    sort = s;
    notifyListeners();
  }

  void setCategory(String c) {
    if (c == category) return;
    category = c;
    notifyListeners(); // filter lokal - tak perlu muat ulang dari server.
  }

  void setRange(DateTime f, DateTime t) {
    from = f;
    to = t;
    load();
  }

  void resetFilters() {
    final now = bizNow();
    query = '';
    category = 'all';
    sort = 'newest';
    from = DateTime(now.year, now.month, 1);
    to = DateTime(now.year, now.month, now.day);
    load();
  }

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      // Selalu muat SEMUA kategori dalam rentang; kategori difilter lokal agar
      // chip stabil & total sadar-kategori dihitung di klien.
      final list = await _repo.list(category: 'all', from: from, to: to);
      state = AsyncValue.data(list);
    } catch (e) {
      state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  Future<bool> save(Expense e) async {
    error = null;
    try {
      if (e.id.isEmpty) {
        await _repo.create(e);
      } else {
        await _repo.update(e.id, e);
      }
      await load();
      return true;
    } catch (err) {
      error = err.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> remove(Expense e) async {
    error = null;
    try {
      await _repo.delete(e.id);
      await load();
      return true;
    } catch (err) {
      error = err.toString();
      notifyListeners();
      return false;
    }
  }

  Future<String> uploadReceipt(String filePath) => _repo.uploadReceipt(filePath);
}
