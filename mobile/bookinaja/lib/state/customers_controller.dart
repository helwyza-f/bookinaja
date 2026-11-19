import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/customer.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/customers_repository.dart';
import 'async_value.dart';

class CustomersController extends ChangeNotifier {
  CustomersController(this._repo) {
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }
  final CustomersRepository _repo;

  AsyncValue<List<Customer>> _state = const AsyncValue.loading();
  AsyncValue<List<Customer>> get state => _state;

  String query = '';
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  void _onRealtimeEvent(RealtimeEvent event) {
    // Booking/pembayaran/order baru bisa menambah customer atau mengubah
    // histori & total belanjanya → segarkan daftar (senyap). Hanya bila sudah
    // pernah dimuat (layar aktif).
    if (!_state.hasData) return;
    final type = event.type.toLowerCase();
    if (!(type.startsWith('booking.') || type.startsWith('payment.') || type.startsWith('order.'))) return;
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 500), () => load(silent: true));
  }

  // Halaman per 50 dari server (cari di server); [loadMore] saat scroll dekat
  // akhir daftar. [total] = jumlah hasil (atau semua pelanggan bila tanpa cari).
  static const _pageSize = 50;
  int _total = 0;
  bool _loadingMore = false;
  int _seq = 0;
  Timer? _searchDebounce;

  List<Customer> get filtered => _state.data ?? const [];
  int get total => _total;
  bool get hasMore => (_state.data?.length ?? 0) < _total;
  bool get loadingMore => _loadingMore;

  void search(String q) {
    query = q;
    notifyListeners();
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 250), () => load(silent: true));
  }

  /// [silent] = refresh di latar tanpa mengedipkan daftar ke skeleton (dipakai
  /// reload dari event realtime), pertahankan data lama bila gagal.
  Future<void> load({bool silent = false}) async {
    final seq = ++_seq;
    if (!silent || !_state.hasData) {
      _state = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      final page = await _repo.page(q: query, limit: _pageSize);
      if (seq != _seq) return;
      _total = page.total;
      _state = AsyncValue.data(page.items);
    } catch (e) {
      if (seq != _seq) return;
      if (!silent || !_state.hasData) _state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  Future<void> loadMore() async {
    if (_loadingMore || !hasMore) return;
    final current = _state.data ?? const <Customer>[];
    final seq = _seq;
    _loadingMore = true;
    notifyListeners();
    try {
      final page = await _repo.page(q: query, limit: _pageSize, offset: current.length);
      if (seq == _seq) {
        _total = page.total;
        _state = AsyncValue.data([...current, ...page.items]);
      }
    } catch (_) {
      // biarkan; pengguna bisa scroll lagi untuk mencoba
    } finally {
      _loadingMore = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
