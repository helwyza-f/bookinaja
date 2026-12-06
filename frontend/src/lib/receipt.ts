import { hasTenantFeature } from "@/lib/plan-access";
import { splitOptionLabels } from "@/lib/menu-options";

export type ReceiptSettings = {
  name?: string;
  plan?: string;
  subscription_status?: string;
  plan_features?: string[];
  receipt_title?: string;
  receipt_subtitle?: string;
  receipt_footer?: string;
  receipt_whatsapp_text?: string;
  receipt_template?: string;
  receipt_channel?: string;
  printer_enabled?: boolean;
  printer_auto_print?: boolean;
  // Tata letak & branding terstruktur (parity mobile) - dipakai saat cetak BLE
  // agar hasil cetak = preview: logo, alamat, ukuran kertas, perataan, toggle.
  receipt_address?: string;
  receipt_logo_url?: string;
  receipt_paper_size?: string; // "58" | "80" (mm)
  receipt_header_align?: string; // left | center | right
  receipt_footer_align?: string;
  receipt_show_title?: boolean;
  receipt_show_subtitle?: boolean;
  receipt_show_address?: boolean;
  receipt_show_footer?: boolean;
  receipt_show_addons?: boolean;
  // Nama tenant (dari profil, field `name`, read-only) di baris pertama header.
  receipt_show_tenant_name?: boolean;
  // Wordmark Bookinaja di bawah nota. receipt_show_wordmark = nilai EFEKTIF dari
  // server (false hanya bila hide && paket Pro); hide = pilihan tenant.
  receipt_show_wordmark?: boolean;
  receipt_hide_wordmark?: boolean;
};

/** Baris "powered by" di bawah nota (disembunyikan hanya untuk paket Pro). */
export const RECEIPT_WORDMARK = "powered by Bookinaja";

/** Wordmark tampil? Default tampil bila server belum mengirim nilai efektif. */
export const receiptShowsWordmark = (settings?: ReceiptSettings | null) =>
  settings?.receipt_show_wordmark !== false;

export type ReceiptAlign = "left" | "center" | "right";
const normReceiptAlign = (v?: string): ReceiptAlign => (v === "left" || v === "right" ? v : "center");

// Logo CDN lintas-origin menodai canvas (CDN tak selalu kirim CORS). Muat lewat
// proxy same-origin agar canvas (cetak ESC/POS & gambar WA) bisa dibaca.
export function receiptLogoSrc(url: string): string {
  if (!url.trim() || typeof window === "undefined") return url;
  try {
    const u = new URL(url, window.location.origin);
    if (u.origin !== window.location.origin && /^https?:$/.test(u.protocol)) {
      return `/api/receipt-logo?url=${encodeURIComponent(u.toString())}`;
    }
  } catch {
    /* URL relatif/aneh - pakai apa adanya */
  }
  return url;
}

// Dokumen nota terstruktur (dipakai teks WA & gambar WA WYSIWYG). Menghormati
// toggle tampil/sembunyi + alamat + ukuran kertas + perataan - satu sumber agar
// teks, gambar, dan cetak thermal konsisten.
export type ReceiptDoc = {
  logoUrl: string;
  headerAlign: ReceiptAlign;
  footerAlign: ReceiptAlign;
  paper: "58" | "80";
  chars: number;
  header: string[]; // judul/subjudul/alamat (sudah di-gate toggle)
  body: string; // detail transaksi + item + total
  footer: string[]; // footer (sudah di-gate)
  wordmark: string; // "" bila disembunyikan (Pro)
};

export function buildReceiptDoc(
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
): ReceiptDoc {
  const paper: "58" | "80" = settings?.receipt_paper_size === "80" ? "80" : "58";
  const chars = charsForPaper(paper);
  const showTitle = settings?.receipt_show_title ?? true;
  const showSubtitle = settings?.receipt_show_subtitle ?? true;
  const showAddress = settings?.receipt_show_address ?? true;
  const showFooter = settings?.receipt_show_footer ?? true;
  const showTenantName = settings?.receipt_show_tenant_name ?? true;
  const tenantName = (settings?.name || "").trim();
  const title = (settings?.receipt_title || "").trim();
  const subtitle = (settings?.receipt_subtitle || "").trim();
  const address = (settings?.receipt_address || "").trim();
  const footerText = (settings?.receipt_footer || "").trim();

  const header: string[] = [];
  if (showTenantName && tenantName) header.push(tenantName);
  if (showTitle && title) header.push(title);
  if (showSubtitle && subtitle) header.push(subtitle);
  if (showAddress && address) header.push(...address.split("\n"));

  return {
    logoUrl: (settings?.receipt_logo_url || "").trim(),
    headerAlign: normReceiptAlign(settings?.receipt_header_align),
    footerAlign: normReceiptAlign(settings?.receipt_footer_align),
    paper,
    chars,
    header,
    body: buildReceiptBody(settings, booking, chars),
    footer: showFooter && footerText ? footerText.split("\n") : [],
    wordmark: receiptShowsWordmark(settings) ? RECEIPT_WORDMARK : "",
  };
}
// Lebar karakter Font A: 58mm ≈ 32, 80mm ≈ 48 kolom.
const charsForPaper = (paper?: string) => (paper === "80" ? 48 : 32);
// Lebar titik cetak (dots) untuk raster logo.
const dotsForPaper = (paper?: string) => (paper === "80" ? 576 : 384);

type BluetoothRemoteGATTCharacteristicLike = {
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
};

type BluetoothRemoteGATTServiceLike = {
  getCharacteristics: () => Promise<BluetoothRemoteGATTCharacteristicLike[]>;
};

type BluetoothRemoteGATTServerLike = {
  connected?: boolean;
  connect: () => Promise<BluetoothRemoteGATTServerLike>;
  getPrimaryService: (service: string) => Promise<BluetoothRemoteGATTServiceLike>;
};

type BluetoothDeviceLike = {
  id?: string;
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
};

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices: boolean;
      optionalServices: string[];
    }) => Promise<BluetoothDeviceLike>;
    // Perangkat yang sudah pernah diizinkan - untuk sambung-ulang tanpa prompt.
    getDevices?: () => Promise<BluetoothDeviceLike[]>;
  };
};

export type ReceiptBooking = {
  id: string;
  customer_name?: string;
  customer_phone?: string;
  resource_name?: string;
  cashier_name?: string;
  receipt_kind?: "booking" | "pos";
  // Kasir (POS): nomor order (SO-…), waktu transaksi & uang tunai diterima -
  // format nota disamakan dgn mobile (posReceiptBody).
  order_number?: string;
  created_at?: string;
  cash_received?: number | null;
  start_time?: string;
  end_time?: string;
  grand_total?: number;
  deposit_amount?: number;
  paid_amount?: number;
  balance_due?: number;
  payment_status?: string;
  payment_method?: string;
  // Rincian harga agar nota sinkron dengan Total: subtotal item + penyesuaian
  // aturan harga − potongan (promo/poin) = grand_total.
  items_subtotal?: number;
  rule_adjust?: number; // negatif = turun (happy hour)
  rule_label?: string;
  discount_amount?: number; // positif = nilai potongan
  discount_label?: string; // mis. "Promo DISKON 10%"
  options?: Array<{
    item_name?: string;
    item_type?: string;
    quantity?: number;
    unit_price?: number;
    price_at_booking?: number;
  }>;
  orders?: Array<{
    item_name?: string;
    // Pilihan opsi menu (mis. "Cup") - dicetak "  + Cup" di bawah item.
    options?: string[];
    quantity?: number;
    subtotal?: number;
    price_at_purchase?: number;
  }>;
};

export const defaultReceiptTemplate = [
  "{tenant_name}",
  "{receipt_title}",
  "{receipt_subtitle}",
  "--------------------------------",
  "No. Booking : {booking_id}",
  "Tanggal     : {booking_time}",
  "Pelanggan   : {customer_name}",
  "Unit        : {resource_name}",
  "Kasir       : {cashier_name}",
  "",
  "{line_items}",
  "--------------------------------",
  "Total      : {grand_total}",
  "DP         : {deposit_amount}",
  "Dibayar    : {paid_amount}",
  "Sisa       : {balance_due}",
  "Metode     : {payment_method}",
  "Status     : {payment_status}",
  "",
  "--------------------------------",
  "{receipt_footer}",
].join("\n");

export const isReceiptProEnabled = (settings?: ReceiptSettings | null) => {
  return hasTenantFeature(settings || {}, "advanced_receipt_branding");
};

export const formatReceiptIDR = (value?: number) =>
  `Rp${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

// Teks nota (untuk WA teks). Dirakit dari ReceiptDoc → menghormati toggle
// tampil/sembunyi judul/subjudul/alamat/footer + alamat + lebar kertas, sama
// seperti cetak thermal & preview (bukan lagi substitusi template datar). Logo
// & perataan tak relevan di teks; identitas ikut setelan (judul/logo di gambar).
export const renderReceiptText = (
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
) => {
  const doc = buildReceiptDoc(settings, booking);
  const out: string[] = [...doc.header];
  if (doc.header.length) out.push("-".repeat(doc.chars));
  out.push(doc.body);
  if (doc.footer.length) {
    out.push("-".repeat(doc.chars));
    out.push(...doc.footer);
  }
  if (doc.wordmark) out.push("", doc.wordmark);
  return out.join("\n");
};

const buildReceiptLineItems = (booking: ReceiptBooking, chars = 32, showAddons = true) => {
  const lines: string[] = [];

  // Baris sama (mis. tambah durasi beberapa kali) digabung - sama seperti Rincian di detail.
  const mergeBy = <T extends { item_name?: string; quantity?: number }>(
    rows: T[],
    keyOf: (r: T) => string,
    sum: (a: T, b: T) => T,
  ) => {
    const map = new Map<string, T>();
    rows.forEach((r) => {
      const k = keyOf(r);
      const prev = map.get(k);
      map.set(k, prev ? sum(prev, r) : { ...r });
    });
    return Array.from(map.values());
  };
  const options = mergeBy(
    Array.isArray(booking.options) ? booking.options : [],
    (r) => `${String(r.item_type || "").toLowerCase()}::${r.item_name || ""}`,
    (a, b) => ({
      ...a,
      quantity: Math.max(Number(a.quantity || 1), 1) + Math.max(Number(b.quantity || 1), 1),
      price_at_booking:
        Number(a.price_at_booking || a.unit_price || 0) + Number(b.price_at_booking || b.unit_price || 0),
    }),
  );
  const orders = mergeBy(
    Array.isArray(booking.orders) ? booking.orders : [],
    (r) => `${r.item_name || ""}::${(r.options || []).join(",")}::${Number(r.price_at_purchase || 0)}`,
    (a, b) => ({
      ...a,
      quantity: Math.max(Number(a.quantity || 1), 1) + Math.max(Number(b.quantity || 1), 1),
      subtotal: Number(a.subtotal || 0) + Number(b.subtotal || 0),
    }),
  );
  const primaryItems = options.filter((item) => {
    const type = String(item.item_type || "").toLowerCase();
    return type !== "add_on" && type !== "addon";
  });
  const addonItems = showAddons
    ? options.filter((item) => {
        const type = String(item.item_type || "").toLowerCase();
        return type === "add_on" || type === "addon";
      })
    : [];

  // Satu daftar seperti struk (paritas nota mobile): paket → add-on → F&B →
  // biaya lain → tambahan setelah sesi.
  type Opt = (typeof options)[number];
  const optType = (o: Opt) => String(o.item_type || "").toLowerCase();
  const isMain = (o: Opt) => ["main_option", "console_option", "main"].includes(optType(o));
  const isAddon = (o: Opt) => optType(o) === "add_on" || optType(o) === "addon";
  const post = (o: Opt) => Boolean((o as { post_session?: boolean }).post_session);
  const pushOpt = (item: Opt) => {
    const qty = Math.max(Number(item.quantity || 1), 1);
    const total = Number(item.price_at_booking || item.unit_price || 0);
    const unit = qty > 0 ? Math.round(total / qty) : total;
    lines.push(...formatReceiptItem(item.item_name || "Item", qty, unit, total, chars));
  };
  const pushOrder = (item: (typeof orders)[number]) => {
    const qty = Math.max(Number(item.quantity || 1), 1);
    const total = Number(item.subtotal || 0);
    const unit = Number(item.price_at_purchase || (qty > 0 ? Math.round(total / qty) : total));
    lines.push(...formatReceiptOptionItem(item.item_name || "Menu", qty, unit, total, item.options || [], chars));
  };
  const pre = [...primaryItems, ...addonItems].filter((o) => !post(o));
  if (primaryItems.length + addonItems.length + orders.length > 0) {
    lines.push(booking.receipt_kind === "pos" ? "ITEM TERJUAL" : "RINCIAN");
    pre.filter(isMain).forEach(pushOpt);
    pre.filter(isAddon).forEach(pushOpt);
    orders.forEach(pushOrder);
    pre.filter((o) => !isMain(o) && !isAddon(o)).forEach(pushOpt);
    [...primaryItems, ...addonItems].filter(post).forEach(pushOpt);
  }

  if (lines.length === 0) {
    lines.push("RINCIAN");
    lines.push(...formatReceiptItem(booking.resource_name || "Transaksi", 1, Number(booking.grand_total || 0), Number(booking.grand_total || 0), chars));
  }

  // Penyesuaian harga & potongan → Subtotal + baris penyesuaian, supaya jumlah
  // baris item SINKRON dengan Total (bukan lompat item → Total).
  const rule = Number(booking.rule_adjust || 0);
  const discount = Number(booking.discount_amount || 0);
  if ((rule !== 0 || discount > 0) && Number(booking.items_subtotal || 0) > 0) {
    lines.push("-".repeat(chars));
    lines.push(formatReceiptRow("Subtotal", formatReceiptIDR(booking.items_subtotal), chars));
    if (rule !== 0) {
      const sign = rule < 0 ? "-" : "+";
      lines.push(
        formatReceiptRow(booking.rule_label || "Aturan harga", `${sign} ${formatReceiptIDR(Math.abs(rule))}`, chars),
      );
    }
    if (discount > 0) {
      lines.push(formatReceiptRow(booking.discount_label || "Diskon", `- ${formatReceiptIDR(discount)}`, chars));
    }
  }

  return lines.join("\n");
};

// Item ber-opsi (paritas receiptItemRows mobile):
//   Black peach 250ml
//     1 x Rp32.000          Rp32.000
//     + Whipped Cream        Rp5.000
//     Panas, Gelas
// Tanpa opsi berbayar → format biasa + baris pilihan gratis.
const formatReceiptOptionItem = (
  name: string,
  qty: number,
  unitPrice: number,
  total: number,
  options: string[],
  chars = 32,
) => {
  const { free, paid } = splitOptionLabels(options);
  const clip = (v: string) => (v.length <= chars ? v : `${v.slice(0, chars - 1)}…`);
  const freeLine = free.length ? [clip(`  ${free.join(", ")}`)] : [];
  if (!paid.length) {
    const rows = formatReceiptItem(name, qty, unitPrice, total, chars);
    return [rows[0], ...freeLine, ...rows.slice(1)];
  }
  const q = Math.max(qty, 1);
  const extra = paid.reduce((a, p) => a + p.delta, 0);
  const base = Math.round(total / q) - extra;
  return [
    clip(String(name || "Item").trim()),
    formatReceiptRow(`  ${q} x ${formatReceiptIDR(base)}`, formatReceiptIDR(base * q), chars),
    ...paid.map((p) => formatReceiptRow(clip(`  + ${p.name}`).slice(0, chars - 12), formatReceiptIDR(p.delta * q), chars)),
    ...freeLine,
  ];
};

const formatReceiptItem = (
  name: string,
  qty: number,
  unitPrice: number,
  total: number,
  chars = 32,
) => {
  const safeName = String(name || "Item").trim();
  const header = formatReceiptRow(safeName, formatReceiptIDR(total), chars);
  if (qty <= 1) return [header];
  return [header, `  ${qty} x ${formatReceiptIDR(unitPrice)}`];
};

// Tubuh struk terstruktur (tanpa header/footer) untuk cetak ESC/POS: detail
// transaksi + rincian item + total, menghormati toggle (diturunkan dari
// template) & lebar kertas. Header (logo/judul/alamat) & footer dirender
// terpisah dengan perataan sendiri.
const buildReceiptBody = (
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
  chars: number,
) => {
  const tmpl = settings?.receipt_template || "";
  const has = (token: string) => tmpl.length === 0 || tmpl.includes(token);
  const showCashier = has("{cashier_name}");
  const showPayment = has("{payment_method}");
  const showAddons = settings?.receipt_show_addons ?? true;
  const isPos = booking.receipt_kind === "pos";

  const start = booking.start_time ? new Date(booking.start_time) : null;
  const end = booking.end_time ? new Date(booking.end_time) : null;

  if (isPos) return buildPosReceiptBody(settings, booking, chars, showCashier, showPayment);

  // PARITAS mobile bookingReceiptBody (booking_receipt.dart): nomor #6 akhir,
  // Tanggal = waktu cetak, Layanan + Jadwal, Dibayar/Sisa, Status Lunas/Belum lunas.
  const two = (n: number) => String(n).padStart(2, "0");
  const now = new Date();
  const total = Number(booking.grand_total || 0);
  const paid = Number(booking.paid_amount || 0);
  const outstanding = Math.min(Math.max(total - paid, 0), Math.max(total, 0));
  const ps = String(booking.payment_status || "").toLowerCase();
  const settled = ps === "settled" || ps === "paid" || (total > 0 && outstanding <= 0);
  const clip = (v: string, max: number) => (v.length <= max ? v : `${v.slice(0, Math.max(max - 1, 1))}.`);
  const shortCode = (() => {
    const c = booking.id.replace(/-/g, "");
    return (c.length <= 6 ? c : c.slice(-6)).toUpperCase();
  })();
  const DOW = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const hm = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
  const validStart = start && !Number.isNaN(start.getTime()) ? start : null;
  const validEnd = end && !Number.isNaN(end.getTime()) ? end : null;
  const customer = String(booking.customer_name || "").trim();
  const resource = String(booking.resource_name || "").trim();
  const cashier = String(booking.cashier_name || "").trim();

  const lines: string[] = [];
  lines.push(`No. Booking : #${shortCode}`);
  lines.push(`Tanggal     : ${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()} ${hm(now)}`);
  if (customer) lines.push(`Pelanggan   : ${clip(customer, chars - 14)}`);
  if (resource) lines.push(`Layanan     : ${clip(resource, chars - 14)}`);
  if (validStart) {
    lines.push(`Jadwal      : ${DOW[validStart.getDay()]}, ${validStart.getDate()} ${MON[validStart.getMonth()]} ${validStart.getFullYear()}`);
    lines.push(`              ${hm(validStart)}${validEnd ? ` – ${hm(validEnd)}` : ""}`);
  }
  if (showCashier && cashier) lines.push(`Kasir       : ${cashier}`);
  lines.push("");
  const items = buildReceiptLineItems(booking, chars, showAddons);
  lines.push(items);
  // Garis pemisah sekali saja (blok Subtotal sudah membawa garisnya sendiri).
  if (!/\nSubtotal/.test(items)) lines.push("-".repeat(chars));
  lines.push(formatReceiptRow("Total", formatReceiptIDR(total), chars));
  lines.push(formatReceiptRow("Dibayar", formatReceiptIDR(paid), chars));
  if (!settled) lines.push(formatReceiptRow("Sisa", formatReceiptIDR(outstanding), chars));
  if (showPayment) lines.push(`Status     : ${settled ? "Lunas" : "Belum lunas"}`);
  return lines.join("\n");
};

// Nota kasir - MIRROR mobile `posReceiptBody` (pos_receipt.dart) agar nota WA/
// cetak dari web & mobile identik: No. Order SO-…, Tanggal, Kasir, RINCIAN,
// nominal "Rp125.000", Tunai/Kembalian, "Metode : …" / "Status : …".
const posIDR = (value?: number) => `Rp${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const posFmtDate = (value?: string) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

const posClip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, Math.max(max - 1, 1))}…`);

const buildPosReceiptBody = (
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
  width: number,
  showCashier: boolean,
  showPayment: boolean,
) => {
  void settings;
  const amountRow = (label: string, value: number) => {
    const right = posIDR(value);
    return `${label}${" ".repeat(Math.max(width - label.length - right.length, 1))}${right}`;
  };
  const signedRow = (label: string, value: number) => {
    const right = `${value < 0 ? "-" : "+"} ${posIDR(Math.abs(value))}`;
    return `${label}${" ".repeat(Math.max(width - label.length - right.length, 1))}${right}`;
  };

  const orderNo = (booking.order_number || "").trim() || booking.id.slice(0, 8).toUpperCase();
  const date = posFmtDate(booking.created_at);
  const cashier = (booking.cashier_name || "").trim();
  const items = Array.isArray(booking.orders) ? booking.orders : [];
  const rule = Number(booking.rule_adjust || 0);
  const discount = Number(booking.discount_amount || 0);
  const hasRule = rule !== 0;
  const hasPromo = discount > 0;
  const total = Number(booking.grand_total || 0);
  const cash = booking.cash_received != null && booking.cash_received > 0 ? Number(booking.cash_received) : null;

  const lines: string[] = [`No. Order   : ${orderNo}`];
  if (date) lines.push(`Tanggal     : ${date}`);
  if (showCashier && cashier) lines.push(`Kasir       : ${cashier}`);
  lines.push("", "RINCIAN");
  for (const it of items) {
    const qty = Math.max(Number(it.quantity || 1), 1);
    const sub = Number(it.subtotal || 0);
    const unit = Number(it.price_at_purchase || (qty > 0 ? Math.round(sub / qty) : sub));
    const name = String(it.item_name || "Item").trim();
    const { free, paid } = splitOptionLabels(it.options || []);
    if (paid.length) {
      // Item ber-opsi berbayar: harga dasar + tiap tambahan terpisah (paritas mobile).
      const extra = paid.reduce((a, p) => a + p.delta, 0);
      const base = Math.round(sub / qty) - extra;
      lines.push(posClip(name, width));
      lines.push(amountRow(`  ${qty} x ${posIDR(base)}`, base * qty));
      for (const p of paid) lines.push(amountRow(posClip(`  + ${p.name}`, width - 12), p.delta * qty));
      if (free.length) lines.push(posClip(`  ${free.join(", ")}`, width));
      continue;
    }
    lines.push(amountRow(posClip(name, width - 12), sub));
    if (free.length) lines.push(posClip(`  ${free.join(", ")}`, width));
    lines.push(`  ${qty} x ${posIDR(unit)}`);
  }
  lines.push("-".repeat(width));
  if (hasRule || hasPromo) {
    lines.push(amountRow("Subtotal", Number(booking.items_subtotal || 0)));
    if (hasRule) lines.push(signedRow(posClip(booking.rule_label || "Aturan harga", width - 14), rule));
    if (hasPromo) lines.push(signedRow(posClip(booking.discount_label || "Diskon", width - 14), -discount));
  }
  lines.push(amountRow("Total", total));
  if (cash != null) {
    lines.push(amountRow("Tunai", cash));
    lines.push(amountRow("Kembalian", Math.max(cash - total, 0)));
  }
  // Tagihan belum lunas (bon terbuka): Dibayar & Sisa, Metode disembunyikan
  // bila belum ada pembayaran - paritas mobile.
  const status = booking.payment_status || "Lunas";
  const unpaid = status !== "Lunas";
  const paid = Number(booking.paid_amount || 0);
  const due = Number(booking.balance_due || 0);
  if (unpaid && paid > 0) lines.push(amountRow("Dibayar", paid));
  if (unpaid && due > 0) lines.push(amountRow("Sisa", due));
  if (showPayment && (booking.payment_method || "").trim() && !(unpaid && paid === 0)) {
    lines.push(`Metode     : ${booking.payment_method}`);
  }
  if (showPayment || unpaid) lines.push(`Status     : ${status}`);
  return lines.join("\n");
};

const formatReceiptRow = (left: string, right: string, width: number) => {
  const leftClean = left.trim();
  const rightClean = right.trim();
  const maxLeft = Math.max(width - rightClean.length - 1, 8);
  const clippedLeft =
    leftClean.length > maxLeft ? `${leftClean.slice(0, Math.max(maxLeft - 1, 1))}…` : leftClean;
  const spaces = Math.max(width - clippedLeft.length - rightClean.length, 1);
  return `${clippedLeft}${" ".repeat(spaces)}${rightClean}`;
};

const PRINTER_SERVICE_IDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];

// id perangkat yang terakhir dipakai - disimpan agar bisa sambung-ulang senyap
// via getDevices() tanpa memunculkan popup pemilih tiap cetak.
const DEVICE_ID_KEY = "receipt_printer_device_id";

const rememberDeviceId = (id?: string) => {
  if (!id) return;
  try {
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  } catch {
    // localStorage bisa diblokir (mode privat) - abaikan, cukup cache sesi.
  }
};

const savedDeviceId = () => {
  try {
    return window.localStorage.getItem(DEVICE_ID_KEY);
  } catch {
    return null;
  }
};

// Cache koneksi selama sesi tab agar cetak berikutnya tak perlu scan ulang.
let sessionDevice: BluetoothDeviceLike | null = null;
let sessionCharacteristic: BluetoothRemoteGATTCharacteristicLike | null = null;

const connectAndFind = async (device: BluetoothDeviceLike) => {
  if (!device.gatt) return null;
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const characteristic = await findWritablePrinterCharacteristic(server);
  if (characteristic) {
    sessionDevice = device;
    sessionCharacteristic = characteristic;
    rememberDeviceId(device.id);
  }
  return characteristic;
};

// Dapatkan channel tulis printer. Urutan: koneksi sesi yang masih hidup →
// sambung-ulang senyap ke perangkat tersimpan (getDevices) → terakhir baru
// munculkan popup requestDevice (butuh gestur pengguna; dipanggil dari klik).
const acquirePrinterCharacteristic = async (
  nav: BluetoothNavigator,
  { allowPrompt }: { allowPrompt: boolean },
): Promise<BluetoothRemoteGATTCharacteristicLike> => {
  // 1. Koneksi sesi masih tersambung.
  if (sessionDevice?.gatt?.connected && sessionCharacteristic) {
    return sessionCharacteristic;
  }
  // 2. Perangkat sesi tersimpan tapi gatt putus → coba konek ulang.
  if (sessionDevice) {
    const reused = await connectAndFind(sessionDevice).catch(() => null);
    if (reused) return reused;
  }
  // 3. Sambung-ulang senyap ke perangkat yang pernah diizinkan.
  const wantId = savedDeviceId();
  if (wantId && nav.bluetooth?.getDevices) {
    try {
      const devices = await nav.bluetooth.getDevices();
      const match = devices.find((d) => d.id === wantId);
      if (match) {
        const silent = await connectAndFind(match).catch(() => null);
        if (silent) return silent;
      }
    } catch {
      // getDevices tak didukung/ditolak - lanjut ke prompt.
    }
  }
  // 4. Terakhir: minta pengguna memilih printer (hanya saat diizinkan).
  if (!allowPrompt || !nav.bluetooth) {
    throw new Error("Printer belum terhubung. Pilih printer lalu coba lagi.");
  }
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: PRINTER_SERVICE_IDS,
  });
  if (!device.gatt) {
    throw new Error("Printer tidak menyediakan koneksi GATT.");
  }
  const characteristic = await connectAndFind(device);
  if (!characteristic) {
    throw new Error("Printer Bluetooth tidak expose channel tulis yang didukung.");
  }
  return characteristic;
};

export const printReceiptBluetooth = async (
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
) => {
  const nav = navigator as BluetoothNavigator;
  if (!window.isSecureContext || !nav.bluetooth) {
    throw new Error("Bluetooth printer hanya tersedia di Chrome/Edge lewat HTTPS atau localhost.");
  }

  // Rakit ESC/POS terstruktur: header (logo/judul/subjudul/alamat) dgn perataan,
  // body rata kiri (lebar mengikuti kertas), footer dgn perataan sendiri.
  const payload = await buildEscPosReceipt(settings, booking);

  const characteristic = await acquirePrinterCharacteristic(nav, { allowPrompt: true });
  try {
    await writeInChunks(characteristic, payload);
  } catch {
    // Socket basi (sering di BLE thermal) → buang cache & sambung-ulang senyap
    // sekali lagi tanpa prompt, lalu kirim ulang.
    sessionCharacteristic = null;
    const retry = await acquirePrinterCharacteristic(nav, { allowPrompt: false });
    await writeInChunks(retry, payload);
  }
};

const findWritablePrinterCharacteristic = async (server: BluetoothRemoteGATTServerLike) => {
  for (const serviceId of PRINTER_SERVICE_IDS) {
    try {
      const service = await server.getPrimaryService(serviceId);
      const characteristics = await service.getCharacteristics();
      const writable = characteristics.find(
        (item) => item.properties?.write || item.properties?.writeWithoutResponse,
      );
      if (writable) return writable;
    } catch {
      // Coba service berikutnya. Printer thermal BLE tidak punya UUID yang benar-benar seragam.
    }
  }
  return null;
};

// ---- ESC/POS builder terstruktur (align + logo raster + lebar kertas) ----

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;
const _enc = new TextEncoder();
// Hanya ASCII dapat dicetak andal di printer BT murah (default CP437).
const _ascii = (s: string) =>
  _enc.encode(s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, ""));
const _alignByte = (a: ReceiptAlign) => (a === "left" ? 0x00 : a === "right" ? 0x02 : 0x01);

function _concat(parts: Uint8Array[]) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// Baris teks ASCII + LF, opsional perataan/tebal/ukuran-ganda (judul).
function _textLine(s: string, opts?: { align?: ReceiptAlign; bold?: boolean; big?: boolean }) {
  const parts: Uint8Array[] = [];
  if (opts?.align) parts.push(Uint8Array.from([ESC, 0x61, _alignByte(opts.align)]));
  if (opts?.big) parts.push(Uint8Array.from([GS, 0x21, 0x11])); // double w+h
  if (opts?.bold) parts.push(Uint8Array.from([ESC, 0x45, 0x01]));
  parts.push(_ascii(s), Uint8Array.from([LF]));
  if (opts?.bold) parts.push(Uint8Array.from([ESC, 0x45, 0x00]));
  if (opts?.big) parts.push(Uint8Array.from([GS, 0x21, 0x00]));
  return _concat(parts);
}

// Konversi logo URL \u2192 perintah raster ESC/POS (GS v 0), hitam-putih, lebar
// dibatasi dots kertas. Gagal muat / canvas ternoda CORS \u2192 null (dilewati).
async function rasterizeLogoBytes(url: string, maxDots: number): Promise<Uint8Array | null> {
  if (!url.trim() || typeof document === "undefined") return null;
  const src = receiptLogoSrc(url);
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  if (!image || !image.width || !image.height) return null;
  try {
    // Lebar kelipatan 8 (syarat raster), skala jaga rasio, tinggi dibatasi.
    let w = Math.min(maxDots, image.width);
    w = Math.max(8, w - (w % 8));
    let h = Math.round((w / image.width) * image.height);
    h = Math.min(h, 480);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(image, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data; // dapat throw bila canvas ternoda
    const bytesPerRow = w / 8;
    const raster = new Uint8Array(bytesPerRow * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const alpha = data[i + 3];
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        // Gelap & cukup opak \u2192 titik hitam (bit 1).
        if (alpha > 80 && lum < 128) raster[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    const header = Uint8Array.from([
      GS, 0x76, 0x30, 0x00,
      bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff,
      h & 0xff, (h >> 8) & 0xff,
    ]);
    return _concat([header, raster, Uint8Array.from([LF])]);
  } catch {
    return null; // canvas ternoda CORS atau error lain \u2192 cetak tanpa logo
  }
}

async function buildEscPosReceipt(
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
): Promise<Uint8Array> {
  const paper = settings?.receipt_paper_size === "80" ? "80" : "58";
  const chars = charsForPaper(paper);
  const hAlign = normReceiptAlign(settings?.receipt_header_align);
  const fAlign = normReceiptAlign(settings?.receipt_footer_align);
  const showTitle = settings?.receipt_show_title ?? true;
  const showSubtitle = settings?.receipt_show_subtitle ?? true;
  const showAddress = settings?.receipt_show_address ?? true;
  const showFooter = settings?.receipt_show_footer ?? true;
  const showTenantName = settings?.receipt_show_tenant_name ?? true;

  const tenantName = (settings?.name || "").trim();
  const title = (settings?.receipt_title || "").trim();
  const subtitle = (settings?.receipt_subtitle || "").trim();
  const address = (settings?.receipt_address || "").trim();
  const footer = (settings?.receipt_footer || "").trim();

  const parts: Uint8Array[] = [Uint8Array.from([ESC, 0x40])]; // ESC @ init

  // Header = logo + nama tenant (bila toggle on) + judul + subjudul + alamat
  // (sama persis preview & mobile). Nama tenant dari profil, hanya tampil saat
  // receipt_show_tenant_name aktif - berguna bila tak ada logo (teks WA).
  const logo = await rasterizeLogoBytes(settings?.receipt_logo_url || "", dotsForPaper(paper));
  let hasHeader = false;
  if (logo) {
    parts.push(Uint8Array.from([ESC, 0x61, _alignByte(hAlign)]), logo);
    hasHeader = true;
  }
  if (showTenantName && tenantName) {
    parts.push(_textLine(tenantName, { align: hAlign, bold: true, big: true }));
    hasHeader = true;
  }
  if (showTitle && title) {
    parts.push(_textLine(title, { align: hAlign, bold: true, big: true }));
    hasHeader = true;
  }
  if (showSubtitle && subtitle) {
    parts.push(_textLine(subtitle, { align: hAlign }));
    hasHeader = true;
  }
  if (showAddress && address) {
    for (const line of address.split("\n")) parts.push(_textLine(line, { align: hAlign }));
    hasHeader = true;
  }
  // Reset ke kiri untuk body.
  parts.push(Uint8Array.from([ESC, 0x61, 0x00]));
  if (hasHeader) parts.push(_textLine("-".repeat(chars)));

  for (const line of buildReceiptBody(settings, booking, chars).split("\n")) {
    parts.push(_textLine(line));
  }

  if (showFooter && footer) {
    parts.push(_textLine("-".repeat(chars)));
    for (const line of footer.split("\n")) parts.push(_textLine(line, { align: fAlign, bold: true }));
  }
  if (receiptShowsWordmark(settings)) {
    // Wordmark: tengah, teks biasa (polos - bukan gambar, aman lebar kertas 58/80).
    parts.push(_textLine(""));
    parts.push(_textLine(RECEIPT_WORDMARK.slice(0, chars), { align: "center" }));
  }

  // Feed pendek agar baris terakhir lewat garis sobek \u2014 tanpa cut (printer BT
  // 58mm murah tak punya cutter; cut malah dorong kertas banyak).
  parts.push(Uint8Array.from([ESC, 0x61, 0x00, LF, LF, LF]));
  return _concat(parts);
}

const writeInChunks = async (
  characteristic: BluetoothRemoteGATTCharacteristicLike,
  payload: Uint8Array,
) => {
  const chunkSize = 180;
  for (let offset = 0; offset < payload.length; offset += chunkSize) {
    const chunk = payload.slice(offset, offset + chunkSize);
    if (characteristic.writeValueWithoutResponse && characteristic.properties?.writeWithoutResponse) {
      await characteristic.writeValueWithoutResponse(chunk);
    } else {
      await characteristic.writeValue(chunk);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
