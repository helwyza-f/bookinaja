package tenant

import "github.com/lib/pq"

const (
	PermissionBookingsRead    = "bookings.read"
	PermissionBookingsCreate  = "bookings.create"
	PermissionBookingsUpdate  = "bookings.update"
	PermissionBookingsConfirm = "bookings.confirm"
	PermissionBookingsCancel  = "bookings.cancel"
	PermissionBookingsDelete  = "bookings.delete"

	PermissionSessionsStart    = "sessions.start"
	PermissionSessionsExtend   = "sessions.extend"
	PermissionSessionsComplete = "sessions.complete"

	PermissionPosRead       = "pos.read"
	PermissionPosOrderAdd   = "pos.order.add"
	PermissionPosCheckout   = "pos.checkout"
	PermissionPosCashSettle = "pos.cash.settle"
	PermissionPosCashDrawer = "pos.cash.drawer" // buka laci kas manual

	// Aksi transaksi order (POS) yang sensitif - granular & terpisah dari
	// checkout/order.add. Default MATI di semua preset (owner-only).
	PermissionOrdersEdit   = "orders.edit"   // ubah item order setelah dibuat
	PermissionOrdersCancel = "orders.cancel" // batalkan order
	PermissionOrdersDelete = "orders.delete" // hapus/void order (termasuk selesai)

	PermissionResourcesRead   = "resources.read"
	PermissionResourcesCreate = "resources.create"
	PermissionResourcesUpdate = "resources.update"
	PermissionResourcesDelete = "resources.delete"
	PermissionDevicesRead     = "devices.read"
	PermissionDevicesClaim    = "devices.claim"
	PermissionDevicesAssign   = "devices.assign"
	PermissionDevicesControl  = "devices.control"
	PermissionDevicesManage   = "devices.manage"

	PermissionFnbRead   = "fnb.read"
	PermissionFnbCreate = "fnb.create"
	PermissionFnbUpdate = "fnb.update"
	PermissionFnbDelete = "fnb.delete"

	PermissionCustomersRead   = "customers.read"
	PermissionCustomersCreate = "customers.create"
	PermissionCustomersUpdate = "customers.update"

	PermissionPromosRead   = "promos.read"
	PermissionPromosCreate = "promos.create"
	PermissionPromosUpdate = "promos.update"
	PermissionPromosStatus = "promos.status"
	PermissionPromosDelete = "promos.delete"

	PermissionBroadcastSend = "broadcast.send"

	PermissionDashboardRead = "dashboard.read"

	PermissionSettingsPayments = "settings.payments"
	PermissionSettingsReceipts = "settings.receipts"
	PermissionSettingsContent  = "settings.content"

	PermissionStaffManage = "staff.manage"

	PermissionExpensesRead   = "expenses.read"
	PermissionExpensesCreate = "expenses.create"
	PermissionExpensesUpdate = "expenses.update"
	PermissionExpensesDelete = "expenses.delete"

	PermissionAnalyticsRead = "analytics.read"
	PermissionReportsRead   = "reports.read"
	// Laporan kasir saja: Penjualan, Transaksi, Uang Masuk (tanpa laba/biaya/piutang/pelanggan).
	PermissionReportsCashier = "reports.cashier"
	// Laporan booking saja: Penjualan, Transaksi, Uang Masuk kanal booking.
	PermissionReportsBooking = "reports.booking"
	// Laporan keuangan & operasional: laba rugi, biaya, piutang, pelanggan,
	// okupansi, pembatalan, rekap. Mencakup laporan penjualan kedua kanal.
	PermissionReportsFinance = "reports.finance"

	// Inventory (stok). Read boleh diberikan luas; adjust (restock/waste/manual)
	// & opname sensitif → owner-only default, bisa didelegasikan.
	PermissionInventoryRead   = "inventory.read"
	PermissionInventoryAdjust = "inventory.adjust"
	PermissionInventoryOpname = "inventory.opname"
	PermissionReceiptsSend    = "receipts.send"
	PermissionReceiptsPrint   = "receipts.print"

	PermissionLegacyBookingsWrite   = "bookings.write"
	PermissionLegacyPosManage       = "pos.manage"
	PermissionLegacyResourcesManage = "resources.manage"
	PermissionLegacyFnbManage       = "fnb.manage"
	PermissionLegacyExpensesManage  = "expenses.manage"
)

var AllowedPermissionKeys = map[string]struct{}{
	PermissionBookingsRead:    {},
	PermissionBookingsCreate:  {},
	PermissionBookingsUpdate:  {},
	PermissionBookingsConfirm: {},
	PermissionBookingsCancel:  {},
	PermissionBookingsDelete:  {},

	PermissionSessionsStart:    {},
	PermissionSessionsExtend:   {},
	PermissionSessionsComplete: {},

	PermissionPosRead:       {},
	PermissionPosOrderAdd:   {},
	PermissionPosCheckout:   {},
	PermissionPosCashSettle: {},
	PermissionPosCashDrawer: {},
	PermissionOrdersEdit:    {},
	PermissionOrdersCancel:  {},
	PermissionOrdersDelete:  {},

	PermissionResourcesRead:   {},
	PermissionResourcesCreate: {},
	PermissionResourcesUpdate: {},
	PermissionResourcesDelete: {},
	PermissionDevicesRead:     {},
	PermissionDevicesClaim:    {},
	PermissionDevicesAssign:   {},
	PermissionDevicesControl:  {},
	PermissionDevicesManage:   {},

	PermissionFnbRead:   {},
	PermissionFnbCreate: {},
	PermissionFnbUpdate: {},
	PermissionFnbDelete: {},

	PermissionCustomersRead:   {},
	PermissionCustomersCreate: {},
	PermissionCustomersUpdate: {},

	PermissionPromosRead:   {},
	PermissionPromosCreate: {},
	PermissionPromosUpdate: {},
	PermissionPromosStatus: {},
	PermissionPromosDelete: {},

	PermissionBroadcastSend: {},

	PermissionDashboardRead: {},

	PermissionSettingsPayments: {},
	PermissionSettingsReceipts: {},
	PermissionSettingsContent:  {},

	PermissionStaffManage: {},

	PermissionExpensesRead:   {},
	PermissionExpensesCreate: {},
	PermissionExpensesUpdate: {},
	PermissionExpensesDelete: {},

	PermissionAnalyticsRead:  {},
	PermissionReportsRead:    {},
	PermissionReportsCashier: {},
	PermissionReportsBooking: {},
	PermissionReportsFinance: {},
	PermissionReceiptsSend:   {},
	PermissionReceiptsPrint:  {},

	PermissionInventoryRead:   {},
	PermissionInventoryAdjust: {},
	PermissionInventoryOpname: {},

	PermissionLegacyBookingsWrite:   {},
	PermissionLegacyPosManage:       {},
	PermissionLegacyResourcesManage: {},
	PermissionLegacyFnbManage:       {},
	PermissionLegacyExpensesManage:  {},
}

var permissionImplications = map[string][]string{
	PermissionLegacyBookingsWrite: {
		PermissionBookingsRead,
		PermissionBookingsCreate,
		PermissionBookingsUpdate,
		PermissionBookingsConfirm,
		PermissionBookingsCancel,
		PermissionSessionsStart,
		PermissionSessionsExtend,
		PermissionSessionsComplete,
		PermissionPosRead,
		PermissionPosCheckout,
		PermissionPosCashSettle,
		PermissionReceiptsSend,
		PermissionReceiptsPrint,
	},
	PermissionLegacyPosManage: {
		PermissionPosRead,
		PermissionPosOrderAdd,
		PermissionPosCheckout,
		PermissionPosCashSettle,
		PermissionSessionsExtend,
		PermissionReceiptsSend,
		PermissionReceiptsPrint,
	},
	PermissionLegacyResourcesManage: {
		PermissionResourcesRead,
		PermissionResourcesCreate,
		PermissionResourcesUpdate,
		PermissionResourcesDelete,
		PermissionDevicesRead,
		PermissionDevicesClaim,
		PermissionDevicesAssign,
		PermissionDevicesControl,
		PermissionDevicesManage,
	},
	PermissionLegacyFnbManage: {
		PermissionFnbRead,
		PermissionFnbCreate,
		PermissionFnbUpdate,
		PermissionFnbDelete,
	},
	PermissionLegacyExpensesManage: {
		PermissionExpensesRead,
		PermissionExpensesCreate,
		PermissionExpensesUpdate,
		PermissionExpensesDelete,
	},
	PermissionBookingsCreate:  {PermissionBookingsRead},
	PermissionBookingsUpdate:  {PermissionBookingsRead},
	PermissionBookingsConfirm: {PermissionBookingsRead, PermissionBookingsUpdate},
	PermissionBookingsCancel:  {PermissionBookingsRead, PermissionBookingsUpdate},
	PermissionBookingsDelete:  {PermissionBookingsRead},
	PermissionSessionsStart:   {PermissionBookingsRead, PermissionBookingsUpdate, PermissionPosRead},
	PermissionSessionsExtend:  {PermissionBookingsRead, PermissionPosRead},
	PermissionSessionsComplete: {
		PermissionBookingsRead,
		PermissionBookingsUpdate,
		PermissionPosRead,
	},
	PermissionPosOrderAdd:     {PermissionPosRead, PermissionBookingsRead},
	PermissionPosCheckout:     {PermissionPosRead, PermissionBookingsRead},
	PermissionPosCashSettle:   {PermissionPosRead, PermissionBookingsRead, PermissionPosCheckout},
	PermissionResourcesCreate: {PermissionResourcesRead},
	PermissionResourcesUpdate: {PermissionResourcesRead},
	PermissionResourcesDelete: {PermissionResourcesRead},
	PermissionDevicesClaim:    {PermissionDevicesRead},
	PermissionDevicesAssign:   {PermissionDevicesRead, PermissionResourcesRead},
	PermissionDevicesControl:  {PermissionDevicesRead},
	PermissionDevicesManage: {
		PermissionDevicesRead,
		PermissionDevicesClaim,
		PermissionDevicesAssign,
		PermissionDevicesControl,
		PermissionResourcesRead,
	},
	PermissionFnbCreate:      {PermissionFnbRead},
	PermissionFnbUpdate:      {PermissionFnbRead},
	PermissionFnbDelete:      {PermissionFnbRead},
	PermissionExpensesCreate: {PermissionExpensesRead},
	PermissionExpensesUpdate: {PermissionExpensesRead},
	PermissionExpensesDelete: {PermissionExpensesRead},
	PermissionReceiptsSend:   {PermissionBookingsRead, PermissionPosRead},
	PermissionReceiptsPrint:  {PermissionBookingsRead, PermissionPosRead},

	PermissionCustomersCreate: {PermissionCustomersRead},
	PermissionCustomersUpdate: {PermissionCustomersRead},

	PermissionPromosCreate: {PermissionPromosRead},
	PermissionPromosUpdate: {PermissionPromosRead},
	PermissionPromosStatus: {PermissionPromosRead},
	PermissionPromosDelete: {PermissionPromosRead},

	// reports.read = alias lama "laporan lengkap" = ketiga izin laporan + Home.
	// Laporan keuangan (laba, biaya seluruh bisnis) pasti boleh Home.
	// analytics.read TIDAK lagi menurunkan dashboard.read: analitik ≠ omzet
	// (migrasi 000182 memberi dashboard.read eksplisit ke peran lama).
	// Laporan keuangan mencakup omzet seluruh bisnis (laba, piutang) → otomatis
	// boleh laporan penjualan kedua kanal; kombinasi "kasir saja + keuangan"
	// tak koheren, jadi tak didukung.
	PermissionReportsRead:    {PermissionReportsFinance},
	PermissionReportsFinance: {PermissionDashboardRead, PermissionReportsCashier, PermissionReportsBooking},

	// Adjust/opname mengandaikan bisa melihat stok.
	PermissionInventoryAdjust: {PermissionInventoryRead},
	PermissionInventoryOpname: {PermissionInventoryRead},
}

func ExpandPermissionKeys(keys []string) []string {
	visited := map[string]struct{}{}
	queue := make([]string, 0, len(keys))

	for _, key := range keys {
		if _, exists := AllowedPermissionKeys[key]; !exists {
			continue
		}
		if _, exists := visited[key]; exists {
			continue
		}
		visited[key] = struct{}{}
		queue = append(queue, key)
	}

	for index := 0; index < len(queue); index++ {
		current := queue[index]
		for _, implied := range permissionImplications[current] {
			if _, exists := AllowedPermissionKeys[implied]; !exists {
				continue
			}
			if _, exists := visited[implied]; exists {
				continue
			}
			visited[implied] = struct{}{}
			queue = append(queue, implied)
		}
	}

	return queue
}

func defaultStaffRoles() []StaffRole {
	return []StaffRole{
		{
			Name:        "Staff Operasional",
			Description: "Akses harian untuk menerima booking, menjalankan sesi, pakai POS, dan melayani customer.",
			PermissionKeys: pq.StringArray{
				PermissionDashboardRead,
				PermissionBookingsRead,
				PermissionBookingsCreate,
				PermissionBookingsConfirm,
				PermissionSessionsStart,
				PermissionSessionsExtend,
				PermissionSessionsComplete,
				PermissionPosRead,
				PermissionPosOrderAdd,
				PermissionPosCheckout,
				PermissionOrdersEdit,
				PermissionOrdersCancel,
				PermissionPosCashDrawer,
				PermissionFnbRead,
				PermissionResourcesRead,
				PermissionCustomersRead,
				PermissionReceiptsSend,
				PermissionReceiptsPrint,
				PermissionInventoryRead,
			},
			IsDefault: true,
		},
		{
			Name:        "Admin Operasional",
			Description: "Level delegasi tertinggi untuk pengelola operasional yang perlu akses hampir penuh ke modul bisnis, katalog, dan analytics.",
			PermissionKeys: pq.StringArray{
				PermissionDashboardRead,
				PermissionBookingsRead,
				PermissionBookingsCreate,
				PermissionBookingsUpdate,
				PermissionBookingsConfirm,
				PermissionBookingsCancel,
				PermissionSessionsStart,
				PermissionSessionsExtend,
				PermissionSessionsComplete,
				PermissionPosRead,
				PermissionPosOrderAdd,
				PermissionPosCheckout,
				PermissionPosCashSettle,
				PermissionPosCashDrawer,
				PermissionOrdersEdit,
				PermissionOrdersCancel,
				PermissionResourcesRead,
				PermissionResourcesCreate,
				PermissionResourcesUpdate,
				PermissionResourcesDelete,
				PermissionDevicesRead,
				PermissionDevicesClaim,
				PermissionDevicesAssign,
				PermissionDevicesControl,
				PermissionDevicesManage,
				PermissionFnbRead,
				PermissionFnbCreate,
				PermissionFnbUpdate,
				PermissionFnbDelete,
				PermissionCustomersRead,
				PermissionCustomersCreate,
				PermissionCustomersUpdate,
				PermissionPromosRead,
				PermissionPromosCreate,
				PermissionPromosUpdate,
				PermissionPromosStatus,
				PermissionPromosDelete,
				PermissionBroadcastSend,
				PermissionSettingsReceipts,
				PermissionSettingsContent,
				PermissionExpensesRead,
				PermissionExpensesCreate,
				PermissionExpensesUpdate,
				PermissionExpensesDelete,
				PermissionReceiptsSend,
				PermissionReceiptsPrint,
				PermissionAnalyticsRead,
				PermissionReportsBooking,
				PermissionReportsCashier,
				PermissionReportsFinance,
				PermissionInventoryRead,
				PermissionInventoryAdjust,
				PermissionInventoryOpname,
			},
			IsDefault: false,
		},
	}
}
