import {
  BarChart3,
  Boxes,
  Calculator,
  CalendarDays,
  Home,
  Megaphone,
  MonitorSmartphone,
  PlayCircle,
  Settings,
  Store,
  Tag,
  Users,
  UsersRound,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export const LEGACY_PERMISSION_ALIASES = [
  "bookings.write",
  "pos.manage",
  "resources.manage",
  "fnb.manage",
  "expenses.manage",
] as const;

export const PERMISSION_IMPLICATIONS: Record<string, string[]> = {
  "bookings.write": [
    "bookings.read",
    "bookings.create",
    "bookings.update",
    "bookings.confirm",
    "bookings.cancel",
    "sessions.start",
    "sessions.extend",
    "sessions.complete",
    "pos.read",
    "pos.checkout",
    "pos.cash.settle",
    "receipts.send",
    "receipts.print",
  ],
  "pos.manage": [
    "pos.read",
    "pos.order.add",
    "pos.checkout",
    "pos.cash.settle",
    "sessions.extend",
    "receipts.send",
    "receipts.print",
  ],
  "resources.manage": [
    "resources.read",
    "resources.create",
    "resources.update",
    "resources.delete",
    "devices.read",
    "devices.claim",
    "devices.assign",
    "devices.control",
    "devices.manage",
  ],
  "fnb.manage": ["fnb.read", "fnb.create", "fnb.update", "fnb.delete"],
  "expenses.manage": [
    "expenses.read",
    "expenses.create",
    "expenses.update",
    "expenses.delete",
  ],
  "inventory.adjust": ["inventory.read"],
  "inventory.opname": ["inventory.read"],
  "bookings.create": ["bookings.read"],
  "bookings.update": ["bookings.read"],
  "bookings.confirm": ["bookings.read", "bookings.update"],
  "bookings.cancel": ["bookings.read", "bookings.update"],
  "bookings.delete": ["bookings.read"],
  "sessions.start": ["bookings.read", "bookings.update", "pos.read"],
  "sessions.extend": ["bookings.read", "pos.read"],
  "sessions.complete": ["bookings.read", "bookings.update", "pos.read"],
  "pos.order.add": ["pos.read", "bookings.read"],
  "pos.checkout": ["pos.read", "bookings.read"],
  "pos.cash.settle": ["pos.read", "bookings.read", "pos.checkout"],
  "resources.create": ["resources.read"],
  "resources.update": ["resources.read"],
  "resources.delete": ["resources.read"],
  "devices.claim": ["devices.read"],
  "devices.assign": ["devices.read", "resources.read"],
  "devices.control": ["devices.read"],
  "devices.manage": [
    "devices.read",
    "devices.claim",
    "devices.assign",
    "devices.control",
    "resources.read",
  ],
  "fnb.create": ["fnb.read"],
  "fnb.update": ["fnb.read"],
  "fnb.delete": ["fnb.read"],
  "expenses.create": ["expenses.read"],
  "expenses.update": ["expenses.read"],
  "expenses.delete": ["expenses.read"],
  "receipts.send": ["bookings.read", "pos.read"],
  "receipts.print": ["bookings.read", "pos.read"],
  "customers.create": ["customers.read"],
  "customers.update": ["customers.read"],
  "promos.create": ["promos.read"],
  "promos.update": ["promos.read"],
  "promos.status": ["promos.read"],
  "promos.delete": ["promos.read"],
  // Yang boleh Laporan/analitik pasti boleh Beranda (ringkasan lebih ringan).
  // Paritas backend permissions.go: reports.read = alias lama → reports.finance.
  // Laporan keuangan mencakup laporan penjualan kedua kanal + Home.
  // analytics.read TIDAK menurunkan dashboard.read (analitik ≠ omzet).
  "reports.read": ["reports.finance"],
  "reports.finance": ["dashboard.read", "reports.cashier", "reports.booking"],
};

export const PERMISSION_GROUPS = [
  {
    title: "Beranda",
    description:
      "Akses beranda dan ringkasan omzet harian, terpisah dari modul Laporan lengkap.",
    items: [
      {
        key: "dashboard.read",
        label: "Beranda - lihat ringkasan",
        help: "Membuka beranda dan ringkasan omzet/biaya tanpa membuka modul Laporan detail.",
      },
    ],
  },
  {
    title: "Frontdesk & Booking",
    description:
      "Kontrol penerimaan booking, konfirmasi jadwal, dan perubahan dasar status booking.",
    items: [
      {
        key: "bookings.read",
        label: "Booking - lihat",
        help: "Membuka daftar booking, detail booking, dan ringkasan operasional dasar.",
      },
      {
        key: "bookings.create",
        label: "Booking - buat manual",
        help: "Input booking baru dari counter atau walk-in.",
      },
      {
        key: "bookings.confirm",
        label: "Booking - konfirmasi",
        help: "Mengubah booking pending menjadi confirmed setelah DP atau verifikasi masuk.",
      },
      {
        key: "bookings.update",
        label: "Booking - ubah umum",
        help: "Cadangan untuk perubahan status non-standar yang tidak termasuk confirm/cancel.",
      },
      {
        key: "bookings.cancel",
        label: "Booking - batalkan",
        help: "Membatalkan booking yang belum selesai. Ini termasuk aksi sensitif.",
      },
      {
        key: "bookings.delete",
        label: "Booking - hapus permanen",
        help: "Menghapus entry booking dari sistem. Hanya untuk owner/admin sangat terbatas.",
      },
    ],
  },
  {
    title: "Sesi & POS",
    description:
      "Kontrol sesi berjalan, terminal POS, order tambahan, checkout, dan settlement tagihan.",
    items: [
      {
        key: "pos.read",
        label: "POS - buka terminal",
        help: "Mengakses halaman POS dan melihat sesi aktif yang perlu ditangani.",
      },
      {
        key: "sessions.start",
        label: "Sesi - mulai",
        help: "Memulai sesi saat customer hadir dan siap bermain/masuk.",
      },
      {
        key: "sessions.extend",
        label: "Sesi - extend",
        help: "Menambah durasi sesi yang sedang berjalan.",
      },
      {
        key: "sessions.complete",
        label: "Sesi - akhiri",
        help: "Mengakhiri sesi dan mengunci pemakaian agar siap checkout.",
      },
      {
        key: "pos.order.add",
        label: "POS - tambah order",
        help: "Menambahkan menu atau addon ke tagihan sesi.",
      },
      {
        key: "pos.checkout",
        label: "POS - checkout",
        help: "Membuka dan memproses checkout tagihan sesi.",
      },
      {
        key: "pos.cash.settle",
        label: "POS - lunasi cash",
        help: "Melunasi tagihan secara cash. Ini termasuk akses ke area kas.",
      },
      {
        key: "receipts.send",
        label: "Nota - kirim",
        help: "Mengirim nota ke customer melalui WhatsApp/Fonnte.",
      },
      {
        key: "receipts.print",
        label: "Nota - cetak",
        help: "Mengirim nota ke printer atau mencetak bukti transaksi.",
      },
    ],
  },
  {
    title: "Resource & Operasional Lapangan",
    description:
      "Kontrol unit/resource, item tambahan resource, dan kesiapan operasional outlet.",
    items: [
      {
        key: "resources.read",
        label: "Resource - lihat",
        help: "Melihat unit/resource, item resource, dan kapasitas outlet.",
      },
      {
        key: "resources.create",
        label: "Resource - tambah",
        help: "Menambah unit/resource atau item resource baru.",
      },
      {
        key: "resources.update",
        label: "Resource - ubah",
        help: "Mengubah status, detail, gambar, atau item resource yang sudah ada.",
      },
      {
        key: "resources.delete",
        label: "Resource - hapus",
        help: "Menghapus resource atau item resource. Ini termasuk aksi sensitif.",
      },
      {
        key: "devices.read",
        label: "Smart Device - lihat",
        help: "Melihat inventory Smart Point, status koneksi, assignment, dan histori command.",
      },
      {
        key: "devices.claim",
        label: "Smart Device - registrasi",
        help: "Mendaftarkan atau claim Smart Point baru ke tenant.",
      },
      {
        key: "devices.assign",
        label: "Smart Device - assign",
        help: "Menghubungkan Smart Point ke resource tertentu atau melepaskannya.",
      },
      {
        key: "devices.control",
        label: "Smart Device - kontrol",
        help: "Mengirim test command, enable/disable device, dan kontrol operasional lain.",
      },
      {
        key: "devices.manage",
        label: "Smart Device - manage penuh",
        help: "Delegasi tertinggi untuk inventaris dan kontrol penuh Smart Point.",
      },
    ],
  },
  {
    title: "Katalog & Customer",
    description:
      "Kontrol menu dan akses ke basis data customer untuk pelayanan harian.",
    items: [
      {
        key: "fnb.read",
        label: "Menu - lihat",
        help: "Melihat katalog menu untuk kebutuhan POS dan operasional.",
      },
      {
        key: "fnb.create",
        label: "Menu - tambah",
        help: "Menambah produk/menu baru ke katalog.",
      },
      {
        key: "fnb.update",
        label: "Menu - ubah",
        help: "Mengubah harga, stok, foto, atau detail menu.",
      },
      {
        key: "fnb.delete",
        label: "Menu - hapus",
        help: "Menghapus menu dari katalog. Ini termasuk aksi sensitif.",
      },
      {
        key: "customers.read",
        label: "Customer - lihat",
        help: "Melihat daftar customer, riwayat booking, pencarian nomor, dan poin.",
      },
      {
        key: "customers.create",
        label: "Customer - tambah",
        help: "Menambah customer manual dari counter/CRM.",
      },
      {
        key: "customers.update",
        label: "Customer - ubah",
        help: "Mengubah profil customer dan menyesuaikan poin.",
      },
    ],
  },
  {
    title: "Stok & Inventory",
    description:
      "Kelola pelacakan stok, restock/penyesuaian, dan stock opname. Membutuhkan plan yang mendukung modul stok.",
    items: [
      {
        key: "inventory.read",
        label: "Stok - lihat",
        help: "Membuka layar Stok, riwayat mutasi (kartu stok), dan status opname.",
      },
      {
        key: "inventory.adjust",
        label: "Stok - restock & penyesuaian",
        help: "Restock, catat waste, koreksi manual, aktifkan/matikan pelacakan, dan atur resep.",
      },
      {
        key: "inventory.opname",
        label: "Stok - stock opname",
        help: "Membuka, mengisi, membatalkan, dan menutup sesi stock opname.",
      },
    ],
  },
  {
    title: "Promo & Broadcast",
    description:
      "Kelola promo/voucher dan kirim broadcast pengumuman ke customer.",
    items: [
      {
        key: "promos.read",
        label: "Promo - lihat",
        help: "Melihat daftar promo/voucher dan redemption-nya.",
      },
      {
        key: "promos.create",
        label: "Promo - buat",
        help: "Membuat promo/voucher baru.",
      },
      {
        key: "promos.update",
        label: "Promo - ubah",
        help: "Mengubah detail promo yang sudah ada.",
      },
      {
        key: "promos.status",
        label: "Promo - aktif/nonaktif",
        help: "Mengaktifkan atau menonaktifkan promo.",
      },
      {
        key: "promos.delete",
        label: "Promo - hapus",
        help: "Menghapus promo. Ini termasuk aksi sensitif.",
      },
      {
        key: "broadcast.send",
        label: "Broadcast - kirim",
        help: "Mengirim broadcast/pengumuman WhatsApp ke customer.",
      },
    ],
  },
  {
    title: "Setelan & Tim",
    description:
      "Delegasi setelan operasional (pembayaran, nota, konten) dan pengelolaan tim.",
    items: [
      {
        key: "settings.payments",
        label: "Setelan pembayaran",
        help: "Metode bayar, gateway, DP/deposit, pembatalan, dan timing self-order.",
      },
      {
        key: "settings.receipts",
        label: "Setelan nota",
        help: "Branding & preferensi nota/receipt.",
      },
      {
        key: "settings.content",
        label: "Profil & konten halaman",
        help: "Profil bisnis, page builder, publish/unpublish, dan konten landing.",
      },
      {
        key: "staff.manage",
        label: "Kelola staff & peran",
        help: "Membuat/mengubah staff dan peran. Terbatas: tak bisa memberi izin melebihi milik sendiri.",
      },
    ],
  },
  {
    title: "Keuangan & Insight",
    description:
      "Kontrol pengeluaran harian dan akses insight bisnis yang lebih sensitif.",
    items: [
      {
        key: "expenses.read",
        label: "Expenses - lihat",
        help: "Melihat daftar, summary, dan detail pengeluaran outlet.",
      },
      {
        key: "expenses.create",
        label: "Expenses - tambah",
        help: "Mencatat pengeluaran baru beserta bukti transaksi.",
      },
      {
        key: "expenses.update",
        label: "Expenses - ubah",
        help: "Mengubah data pengeluaran yang sudah tercatat.",
      },
      {
        key: "expenses.delete",
        label: "Expenses - hapus",
        help: "Menghapus pengeluaran. Ini termasuk aksi sensitif.",
      },
      {
        key: "analytics.read",
        label: "Analytics - lihat",
        help: "Membuka analytics ringan untuk ringkasan operasional harian.",
      },
      {
        key: "reports.booking",
        label: "Laporan penjualan booking - lihat",
        help: "Penjualan, Transaksi, dan Uang Masuk dari booking saja. Tanpa laba rugi, biaya, piutang, atau pelanggan.",
      },
      {
        key: "reports.cashier",
        label: "Laporan penjualan kasir - lihat",
        help: "Penjualan, Transaksi, dan Uang Masuk dari kasir saja. Tanpa laba rugi, biaya, piutang, atau pelanggan.",
      },
      {
        key: "reports.finance",
        label: "Laporan keuangan & operasional - lihat",
        help: "Laba rugi, biaya, piutang, pelanggan, okupansi, pembatalan, rekap. Termasuk laporan penjualan booking & kasir.",
      },
    ],
  },
] as const;

export const RECOMMENDED_ROLE_PRESETS = [
  {
    name: "Staff Operasional",
    summary:
      "Role harian untuk staff yang menerima booking, menjalankan sesi, dan memakai POS.",
    permissions: [
      "dashboard.read",
      "bookings.read",
      "bookings.create",
      "bookings.confirm",
      "sessions.start",
      "sessions.extend",
      "sessions.complete",
      "pos.read",
      "pos.order.add",
      "pos.checkout",
      "fnb.read",
      "resources.read",
      "customers.read",
      "receipts.send",
      "receipts.print",
    ],
  },
  {
    name: "Admin Operasional",
    summary:
      "Akses luas untuk PIC atau manajer yang mengelola operasional tenant.",
    permissions: [
      "dashboard.read",
      "bookings.read",
      "bookings.create",
      "bookings.update",
      "bookings.confirm",
      "bookings.cancel",
      "sessions.start",
      "sessions.extend",
      "sessions.complete",
      "pos.read",
      "pos.order.add",
      "pos.checkout",
      "pos.cash.settle",
      "resources.read",
      "resources.create",
      "resources.update",
      "resources.delete",
      "devices.read",
      "devices.claim",
      "devices.assign",
      "devices.control",
      "devices.manage",
      "fnb.read",
      "fnb.create",
      "fnb.update",
      "fnb.delete",
      "customers.read",
      "customers.create",
      "customers.update",
      "promos.read",
      "promos.create",
      "promos.update",
      "promos.status",
      "promos.delete",
      "broadcast.send",
      "settings.receipts",
      "settings.content",
      "expenses.read",
      "expenses.create",
      "expenses.update",
      "expenses.delete",
      "receipts.send",
      "receipts.print",
      "analytics.read",
      "reports.finance",
    ],
  },
] as const;

export function expandPermissionKeys(permissionKeys?: string[] | null) {
  const queue = [...new Set(permissionKeys || [])];
  const visited = new Set<string>(queue);

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    const implied = PERMISSION_IMPLICATIONS[current] || [];
    for (const next of implied) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }

  return queue;
}

// ── Katalog editor peran (paritas mobile models/staff.dart kPermissionCatalog) ──
// Label & urutan identik dgn mobile; scope menyaring grup per app_mode.
export type RolePermissionScope = "booking" | "kasir" | "always";
export type RolePermissionGroup = {
  title: string;
  icon: LucideIcon;
  scope: RolePermissionScope;
  perms: { key: string; label: string; scope?: RolePermissionScope }[];
};

const p = (key: string, label: string, scope?: RolePermissionScope) => ({ key, label, scope });

export const ROLE_PERMISSION_CATALOG: RolePermissionGroup[] = [
  { title: "Beranda", icon: Home, scope: "always", perms: [p("dashboard.read", "Lihat beranda & ringkasan")] },
  {
    title: "Booking",
    icon: CalendarDays,
    scope: "booking",
    perms: [
      p("bookings.read", "Lihat booking"),
      p("bookings.create", "Buat booking"),
      p("bookings.update", "Ubah booking"),
      p("bookings.confirm", "Konfirmasi booking"),
      p("bookings.cancel", "Batalkan booking"),
      p("bookings.delete", "Hapus booking"),
    ],
  },
  {
    title: "Sesi",
    icon: PlayCircle,
    scope: "booking",
    perms: [p("sessions.start", "Mulai sesi"), p("sessions.extend", "Perpanjang sesi"), p("sessions.complete", "Selesaikan sesi")],
  },
  {
    title: "Kasir / POS",
    icon: Calculator,
    scope: "kasir",
    perms: [
      p("pos.read", "Lihat kasir"),
      p("pos.order.add", "Tambah item order"),
      p("pos.checkout", "Checkout / bayar"),
      p("pos.cash.settle", "Setor kas"),
      p("pos.cash.drawer", "Buka laci kas"),
      p("orders.edit", "Ubah item order"),
      p("orders.cancel", "Batalkan order"),
      p("orders.delete", "Hapus order (permanen)"),
    ],
  },
  {
    title: "Resource",
    icon: Store,
    scope: "booking",
    perms: [
      p("resources.read", "Lihat resource"),
      p("resources.create", "Tambah resource"),
      p("resources.update", "Ubah resource"),
      p("resources.delete", "Hapus resource"),
    ],
  },
  {
    title: "Menu",
    icon: UtensilsCrossed,
    scope: "kasir",
    perms: [p("fnb.read", "Lihat menu"), p("fnb.create", "Tambah menu"), p("fnb.update", "Ubah menu"), p("fnb.delete", "Hapus menu")],
  },
  {
    title: "Stok & Inventory",
    icon: Boxes,
    scope: "always",
    perms: [p("inventory.read", "Lihat stok"), p("inventory.adjust", "Terima/sesuaikan stok"), p("inventory.opname", "Stock opname")],
  },
  {
    title: "Perangkat pintar",
    icon: MonitorSmartphone,
    scope: "booking",
    perms: [
      p("devices.read", "Lihat perangkat"),
      p("devices.claim", "Klaim perangkat"),
      p("devices.assign", "Tautkan ke resource"),
      p("devices.control", "Kontrol perangkat"),
      p("devices.manage", "Kelola perangkat"),
    ],
  },
  {
    title: "Pelanggan",
    icon: Users,
    scope: "always",
    perms: [p("customers.read", "Lihat pelanggan"), p("customers.create", "Tambah pelanggan"), p("customers.update", "Ubah pelanggan")],
  },
  {
    title: "Promo",
    icon: Tag,
    scope: "always",
    perms: [
      p("promos.read", "Lihat promo"),
      p("promos.create", "Buat promo"),
      p("promos.update", "Ubah promo"),
      p("promos.status", "Aktif/nonaktif promo"),
      p("promos.delete", "Hapus promo"),
    ],
  },
  { title: "Broadcast", icon: Megaphone, scope: "always", perms: [p("broadcast.send", "Kirim broadcast/pengumuman")] },
  {
    title: "Biaya operasional",
    icon: Wallet,
    scope: "always",
    perms: [p("expenses.read", "Lihat biaya"), p("expenses.create", "Catat biaya"), p("expenses.update", "Ubah biaya"), p("expenses.delete", "Hapus biaya")],
  },
  {
    title: "Laporan & nota",
    icon: BarChart3,
    scope: "always",
    perms: [
      p("analytics.read", "Lihat analitik"),
      p("reports.booking", "Lihat laporan penjualan booking", "booking"),
      p("reports.cashier", "Lihat laporan penjualan kasir", "kasir"),
      p("reports.finance", "Lihat laporan keuangan & operasional"),
      p("receipts.print", "Cetak nota"),
      p("receipts.send", "Kirim nota"),
    ],
  },
  {
    title: "Setelan",
    icon: Settings,
    scope: "always",
    perms: [p("settings.payments", "Setelan pembayaran"), p("settings.receipts", "Setelan nota"), p("settings.content", "Profil & konten halaman")],
  },
  { title: "Kelola tim", icon: UsersRound, scope: "always", perms: [p("staff.manage", "Kelola staff & peran")] },
];

// Preset cepat (paritas mobile _presets). Kasir sengaja TANPA laporan keuangan.
export const ROLE_PRESETS: { label: string; keys: readonly string[] }[] = [
  {
    label: "Kasir",
    keys: ["pos.read", "pos.order.add", "pos.checkout", "pos.cash.settle", "fnb.read", "customers.read", "receipts.print"],
  },
  {
    label: "Manajer",
    keys: [
      "bookings.read", "bookings.create", "bookings.update", "bookings.confirm", "bookings.cancel",
      "sessions.start", "sessions.extend", "sessions.complete",
      "pos.read", "pos.order.add", "pos.checkout", "pos.cash.settle",
      "resources.read", "fnb.read", "fnb.create", "fnb.update", "customers.read",
      "expenses.read", "expenses.create", "analytics.read", "reports.finance",
      "receipts.print", "receipts.send",
    ],
  },
  {
    label: "Staf Booking",
    keys: [
      "bookings.read", "bookings.create", "bookings.update", "bookings.confirm", "bookings.cancel",
      "sessions.start", "sessions.extend", "sessions.complete",
      "resources.read", "customers.read", "analytics.read",
    ],
  },
];


/** Izin yang otomatis ikut menyala (dan dikunci di editor peran) karena izin
 *  lain yang dipilih - mis. laporan keuangan ⇒ laporan penjualan booking &
 *  kasir. Hanya implikasi yang ditampilkan sbg toggle di katalog peran. */
export const ROLE_TOGGLE_IMPLIED_BY: Record<string, string> = {
  "reports.booking": "reports.finance",
  "reports.cashier": "reports.finance",
};

/** Normalisasi izin peran saat dibuka di editor: alias lama → key katalog. */
export function normalizeRolePermissionKeys(keys: string[]): string[] {
  const out = new Set(keys);
  if (out.has("reports.read")) {
    out.delete("reports.read");
    out.add("reports.finance");
  }
  return [...out];
}
