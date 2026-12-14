import 'package:flutter/foundation.dart';
import '../models/cancellation_policy.dart';
import '../models/payment_gateway.dart';
import '../models/payment_method.dart';
import '../repositories/settings_repository.dart';
import 'async_value.dart';

/// State layar Metode Pembayaran - muat daftar, edit lokal, simpan sekaligus.
class PaymentMethodsController extends ChangeNotifier {
  PaymentMethodsController(this._repo) {
    load();
  }
  final SettingsRepository _repo;

  AsyncValue<List<PaymentMethod>> state = const AsyncValue.loading();
  bool saving = false;
  String? error;

  /// Konfigurasi gateway tenant (BYO). Dimuat bareng daftar metode; menentukan
  /// apakah metode berbasis gateway bisa diaktifkan.
  PaymentGateway gateway = const PaymentGateway();

  List<PaymentMethod> get items => state.data ?? const [];

  /// Payment gateway tenant sudah di-setup (kredensial lengkap) → metode
  /// berbasis gateway boleh diaktifkan.
  bool get gatewayReady => gateway.configured;

  /// QRIS otomatis Bookinaja Pay aktif (terverifikasi & masuk program).
  bool bpayActive = false;

  /// Program dibuka utk tenant ini (pilot) → tampilkan pintu masuk.
  bool bpayOpen = false;

  Future<void> _loadBpay() async {
    try {
      final ov = await _repo.bpayOverview();
      bpayActive = ov.active;
      bpayOpen = ov.programEnabled || ov.active;
    } catch (_) {
      bpayActive = false;
      bpayOpen = false;
    }
  }

  /// Upload gambar (QR QRIS) → URL publik.
  Future<String> uploadImage(String filePath) => _repo.uploadImage(filePath);

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      // Ambil metode & status gateway bersamaan; gateway opsional (jangan
      // gagalkan layar bila endpoint gateway error).
      final methods = await _repo.getPaymentMethods();
      try {
        gateway = await _repo.getPaymentGateway();
      } catch (_) {
        gateway = const PaymentGateway();
      }
      await _loadBpay();
      state = AsyncValue.data(_gated(methods));
    } catch (e) {
      state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Muat ulang hanya status gateway (mis. setelah kembali dari layar setup /
  /// menghapus konfigurasi), lalu terapkan ulang gating ke daftar metode.
  Future<void> refreshGateway() async {
    try {
      gateway = await _repo.getPaymentGateway();
    } catch (_) {
      gateway = const PaymentGateway();
    }
    await _loadBpay();
    if (state.hasData) state = AsyncValue.data(_gated(items));
    notifyListeners();
  }

  /// Korelasi gateway ⇄ pembayaran online: metode berbasis gateway TIDAK boleh
  /// aktif bila gateway belum di-setup. Backend menyimpan is_active apa adanya,
  /// jadi gating ditegakkan di sini - dipaksa nonaktif saat gateway tak siap,
  /// baik untuk tampilan maupun payload simpan.
  List<PaymentMethod> _gated(List<PaymentMethod> list) {
    if (gatewayReady) return list;
    return [
      for (final m in list) (m.isGateway && m.isActive) ? m.copyWith(isActive: false) : m,
    ];
  }

  /// Ganti satu metode di daftar lokal (tanpa simpan).
  void editAt(int index, PaymentMethod method) {
    final list = [...items];
    if (index < 0 || index >= list.length) return;
    list[index] = method;
    state = AsyncValue.data(list);
    notifyListeners();
  }

  /// Tambah metode manual baru (rekening/e-wallet/QRIS ke-N) dengan code unik.
  /// Subtipe di-encode pada code agar [PaymentMethod.manualKind] menampilkan form
  /// yang benar. Belum tersimpan sampai [save]. Return index kartu baru.
  int addManual(PaymentManualKind kind) {
    if (!state.hasData) return -1;
    final suffix = DateTime.now().millisecondsSinceEpoch.toRadixString(36);
    final (String code, String name, String provider) = switch (kind) {
      PaymentManualKind.qris => ('qris_$suffix', 'QRIS', 'qris_static'),
      PaymentManualKind.ewallet => ('ewallet_$suffix', 'E-wallet', 'ewallet'),
      PaymentManualKind.transfer => ('transfer_$suffix', 'Transfer Bank', 'bank_transfer'),
      PaymentManualKind.custom => ('custom_$suffix', 'Metode Lainnya', 'custom'),
    };
    // Metode custom (mis. QRIS/Debit EDC di counter) default OFFLINE - dibayar
    // langsung di lokasi. Transfer/QRIS static/e-wallet default ONLINE.
    final defaultChannel = kind == PaymentManualKind.custom ? 'offline' : 'online';
    final list = [
      ...items,
      PaymentMethod(
        id: '',
        code: code,
        displayName: name,
        category: 'manual',
        verificationType: 'manual',
        channel: defaultChannel,
        provider: provider,
        instructions: '',
        isActive: true,
        sortOrder: items.length + 1,
        meta: const PaymentMethodMeta(),
      ),
    ];
    state = AsyncValue.data(list);
    notifyListeners();
    return list.length - 1;
  }

  /// Hapus metode di daftar lokal (belum tersimpan sampai [save]).
  void removeAt(int index) {
    final list = [...items];
    if (index < 0 || index >= list.length) return;
    list.removeAt(index);
    state = AsyncValue.data(list);
    notifyListeners();
  }

  Future<bool> save() async {
    if (!state.hasData) return false;
    saving = true;
    error = null;
    notifyListeners();
    try {
      // Tegakkan gating sebelum kirim: metode online tak pernah tersimpan aktif
      // tanpa gateway siap.
      state = AsyncValue.data(_gated(await _repo.savePaymentMethods(_gated(items))));
      saving = false;
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      saving = false;
      notifyListeners();
      return false;
    }
  }
}

class CancellationSettingsController extends ChangeNotifier {
  CancellationSettingsController(this._repo) {
    load();
  }
  final SettingsRepository _repo;

  AsyncValue<CancellationPolicy> state = const AsyncValue.loading();
  bool saving = false;
  String? error;

  CancellationPolicy? get policy => state.data;

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      state = AsyncValue.data(await _repo.getCancellation());
    } catch (e) {
      state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Ubah field lokal tanpa simpan (biar UI responsif).
  void edit(CancellationPolicy p) {
    state = AsyncValue.data(p);
    notifyListeners();
  }

  Future<bool> save() async {
    final p = state.data;
    if (p == null) return false;
    saving = true;
    error = null;
    notifyListeners();
    try {
      state = AsyncValue.data(await _repo.saveCancellation(p));
      saving = false;
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      saving = false;
      notifyListeners();
      return false;
    }
  }
}
