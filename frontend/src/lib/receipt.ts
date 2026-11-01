import { hasTenantFeature } from "@/lib/plan-access";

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
};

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
    // Perangkat yang sudah pernah diizinkan — untuk sambung-ulang tanpa prompt.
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
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

export const renderReceiptText = (
  settings: ReceiptSettings | null | undefined,
  booking: ReceiptBooking,
) => {
  const start = booking.start_time ? new Date(booking.start_time) : null;
  const end = booking.end_time ? new Date(booking.end_time) : null;
  const bookingTime =
    start && end
      ? `${start.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })} ${start.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        })}-${end.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        })}`
      : "-";

  const values: Record<string, string> = {
    receipt_title: settings?.receipt_title || "Struk Bookinaja",
    receipt_subtitle: settings?.receipt_subtitle || "Bukti transaksi resmi",
    receipt_footer: settings?.receipt_footer || "Terima kasih sudah berkunjung",
    tenant_name: settings?.name || "Bookinaja",
    customer_name: booking.customer_name || "Customer",
    customer_phone: booking.customer_phone || "-",
    cashier_name: booking.cashier_name || "Admin",
    booking_id: booking.id.slice(0, 8).toUpperCase(),
    resource_name: booking.resource_name || "Unit",
    booking_time: bookingTime,
    line_items: buildReceiptLineItems(booking),
    grand_total: formatReceiptIDR(booking.grand_total),
    deposit_amount: formatReceiptIDR(booking.deposit_amount),
    paid_amount: formatReceiptIDR(booking.paid_amount),
    balance_due: formatReceiptIDR(booking.balance_due),
    payment_status: booking.payment_status || "-",
    payment_method: booking.payment_method || "Tunai",
  };

  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, value),
    settings?.receipt_template || defaultReceiptTemplate,
  );
};

const buildReceiptLineItems = (booking: ReceiptBooking) => {
  const lines: string[] = [];

  const options = Array.isArray(booking.options) ? booking.options : [];
  const orders = Array.isArray(booking.orders) ? booking.orders : [];
  const primaryItems = options.filter((item) => {
    const type = String(item.item_type || "").toLowerCase();
    return type !== "add_on" && type !== "addon";
  });
  const addonItems = options.filter((item) => {
    const type = String(item.item_type || "").toLowerCase();
    return type === "add_on" || type === "addon";
  });

  if (primaryItems.length > 0) {
    lines.push("RINCIAN");
    primaryItems.forEach((item) => {
      const qty = Math.max(Number(item.quantity || 1), 1);
      const total = Number(item.price_at_booking || item.unit_price || 0);
      const unit = qty > 0 ? Math.round(total / qty) : total;
      lines.push(...formatReceiptItem(item.item_name || "Item", qty, unit, total));
    });
  }

  if (addonItems.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("ADD-ON");
    addonItems.forEach((item) => {
      const qty = Math.max(Number(item.quantity || 1), 1);
      const total = Number(item.price_at_booking || item.unit_price || 0);
      const unit = qty > 0 ? Math.round(total / qty) : total;
      lines.push(...formatReceiptItem(item.item_name || "Add-on", qty, unit, total));
    });
  }

  if (orders.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(booking.receipt_kind === "pos" ? "ITEM TERJUAL" : "MENU / TAMBAHAN");
    orders.forEach((item) => {
      const qty = Math.max(Number(item.quantity || 1), 1);
      const total = Number(item.subtotal || 0);
      const unit = Number(item.price_at_purchase || (qty > 0 ? Math.round(total / qty) : total));
      lines.push(...formatReceiptItem(item.item_name || "Menu", qty, unit, total));
    });
  }

  if (lines.length === 0) {
    lines.push("RINCIAN");
    lines.push(...formatReceiptItem(booking.resource_name || "Transaksi", 1, Number(booking.grand_total || 0), Number(booking.grand_total || 0)));
  }

  // Penyesuaian harga & potongan → Subtotal + baris penyesuaian, supaya jumlah
  // baris item SINKRON dengan Total (bukan lompat item → Total).
  const rule = Number(booking.rule_adjust || 0);
  const discount = Number(booking.discount_amount || 0);
  if ((rule !== 0 || discount > 0) && Number(booking.items_subtotal || 0) > 0) {
    lines.push("--------------------------------");
    lines.push(formatReceiptRow("Subtotal", formatReceiptIDR(booking.items_subtotal), 32));
    if (rule !== 0) {
      const sign = rule < 0 ? "-" : "+";
      lines.push(
        formatReceiptRow(booking.rule_label || "Aturan harga", `${sign} ${formatReceiptIDR(Math.abs(rule))}`, 32),
      );
    }
    if (discount > 0) {
      lines.push(formatReceiptRow(booking.discount_label || "Diskon", `- ${formatReceiptIDR(discount)}`, 32));
    }
  }

  return lines.join("\n");
};

const formatReceiptItem = (
  name: string,
  qty: number,
  unitPrice: number,
  total: number,
) => {
  const safeName = String(name || "Item").trim();
  const header = formatReceiptRow(safeName, formatReceiptIDR(total), 32);
  const detail = `${qty} x ${formatReceiptIDR(unitPrice)}`;
  return [header, `  ${detail}`];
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

// id perangkat yang terakhir dipakai — disimpan agar bisa sambung-ulang senyap
// via getDevices() tanpa memunculkan popup pemilih tiap cetak.
const DEVICE_ID_KEY = "receipt_printer_device_id";

const rememberDeviceId = (id?: string) => {
  if (!id) return;
  try {
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  } catch {
    // localStorage bisa diblokir (mode privat) — abaikan, cukup cache sesi.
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
      // getDevices tak didukung/ditolak — lanjut ke prompt.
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

  const text = renderReceiptText(settings, booking);
  const payload = buildEscPosPayload(text);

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

const buildEscPosPayload = (text: string) => {
  const encoder = new TextEncoder();
  const normalized = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\n\r]/g, "");
  const body = encoder.encode(`${normalized}\n\n\n`);
  const init = new Uint8Array([0x1b, 0x40]);
  const cut = new Uint8Array([0x1d, 0x56, 0x42, 0x00]);
  const payload = new Uint8Array(init.length + body.length + cut.length);
  payload.set(init, 0);
  payload.set(body, init.length);
  payload.set(cut, init.length + body.length);
  return payload;
};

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
