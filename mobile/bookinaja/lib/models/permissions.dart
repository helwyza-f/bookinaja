/// Kunci izin kanonik — cermin backend (internal/tenant/permissions.go).
/// Dipakai untuk gating UI sadar-izin via AuthController.can()/canAny().
class Perm {
  Perm._();

  // Booking
  static const bookingsRead = 'bookings.read';
  static const bookingsCreate = 'bookings.create';
  static const bookingsUpdate = 'bookings.update';
  static const bookingsConfirm = 'bookings.confirm';
  static const bookingsCancel = 'bookings.cancel';
  static const bookingsDelete = 'bookings.delete';

  // Sesi
  static const sessionsStart = 'sessions.start';
  static const sessionsExtend = 'sessions.extend';
  static const sessionsComplete = 'sessions.complete';

  // Kasir / POS
  static const posRead = 'pos.read';
  static const posOrderAdd = 'pos.order.add';
  static const posCheckout = 'pos.checkout';
  static const posCashSettle = 'pos.cash.settle';
  static const posCashDrawer = 'pos.cash.drawer';
  static const ordersEdit = 'orders.edit';
  static const ordersCancel = 'orders.cancel';
  static const ordersDelete = 'orders.delete';

  // Beranda / ringkasan (terpisah dari Laporan)
  static const dashboardRead = 'dashboard.read';

  // Resource
  static const resourcesRead = 'resources.read';
  static const resourcesCreate = 'resources.create';
  static const resourcesUpdate = 'resources.update';
  static const resourcesDelete = 'resources.delete';

  // Perangkat pintar
  static const devicesRead = 'devices.read';
  static const devicesClaim = 'devices.claim';
  static const devicesAssign = 'devices.assign';
  static const devicesControl = 'devices.control';
  static const devicesManage = 'devices.manage';

  // Menu F&B
  static const fnbRead = 'fnb.read';
  static const fnbCreate = 'fnb.create';
  static const fnbUpdate = 'fnb.update';
  static const fnbDelete = 'fnb.delete';

  // Inventory (stok)
  static const inventoryRead = 'inventory.read';
  static const inventoryAdjust = 'inventory.adjust';
  static const inventoryOpname = 'inventory.opname';

  // Pelanggan
  static const customersRead = 'customers.read';
  static const customersCreate = 'customers.create';
  static const customersUpdate = 'customers.update';

  // Promo
  static const promosRead = 'promos.read';
  static const promosCreate = 'promos.create';
  static const promosUpdate = 'promos.update';
  static const promosStatus = 'promos.status';
  static const promosDelete = 'promos.delete';

  // Broadcast
  static const broadcastSend = 'broadcast.send';

  // Setelan operasional
  static const settingsPayments = 'settings.payments';
  static const settingsReceipts = 'settings.receipts';
  static const settingsContent = 'settings.content';

  // Kelola tim
  static const staffManage = 'staff.manage';

  // Biaya
  static const expensesRead = 'expenses.read';
  static const expensesCreate = 'expenses.create';
  static const expensesUpdate = 'expenses.update';
  static const expensesDelete = 'expenses.delete';

  // Laporan & nota
  static const analyticsRead = 'analytics.read';
  static const reportsRead = 'reports.read';
  /// Laporan kasir saja: Penjualan, Transaksi, Uang Masuk.
  static const reportsCashier = 'reports.cashier';
  /// Laporan booking saja: Penjualan, Transaksi, Uang Masuk kanal booking.
  static const reportsBooking = 'reports.booking';
  /// Laporan keuangan & operasional (laba rugi, biaya, piutang, dst.) —
  /// mencakup laporan penjualan booking & kasir. reports.read = alias lama.
  static const reportsFinance = 'reports.finance';

  /// Implikasi izin (paritas backend permissions.go). Diterapkan saat izin
  /// bootstrap disimpan agar can() konsisten dgn backend.
  static const implied = <String, List<String>>{
    reportsRead: [reportsFinance],
    reportsFinance: [dashboardRead, reportsCashier, reportsBooking],
  };

  static Set<String> expand(Iterable<String> keys) {
    final out = <String>{...keys};
    final queue = [...out];
    while (queue.isNotEmpty) {
      for (final k in implied[queue.removeLast()] ?? const <String>[]) {
        if (out.add(k)) queue.add(k);
      }
    }
    return out;
  }
  static const receiptsPrint = 'receipts.print';
  static const receiptsSend = 'receipts.send';
}
