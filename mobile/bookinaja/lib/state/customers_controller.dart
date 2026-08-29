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

  List<Customer> get filtered {
    final all = _state.data ?? const [];
    if (query.trim().isEmpty) return all;
    final q = query.toLowerCase();
    return all.where((c) => c.name.toLowerCase().contains(q) || c.phone.contains(q)).toList();
  }

  int get total => (_state.data ?? const []).length;

  void search(String q) {
    query = q;
    notifyListeners();
  }

  /// [silent] = refresh di latar tanpa mengedipkan daftar ke skeleton (dipakai
  /// reload dari event realtime), pertahankan data lama bila gagal.
  Future<void> load({bool silent = false}) async {
    if (!silent || !_state.hasData) {
      _state = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      _state = AsyncValue.data(await _repo.list());
    } catch (e) {
      if (!silent || !_state.hasData) _state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
