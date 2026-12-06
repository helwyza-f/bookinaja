"use client";

// Setelan Nota / Struk - mirror mobile `receipt_settings_screen.dart`.
// Satu layar berkartu per-seksi: Tampilan struk (preview), Cetak otomatis,
// Logo, Branding (field + toggle tampil/sembunyi), Tata letak (ukuran kertas +
// perataan), Yang ditampilkan (toggle baris), dan Printer Bluetooth (Web
// Bluetooth; cetak tes nyata lewat lib/receipt). Web menggerakkan printer BLE
// yang sama dengan POS web.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AxiosError } from "axios";
import Link from "next/link";
import { Bluetooth, Info, Lock, Printer, ReceiptText, Store, Unplug } from "lucide-react";
import api from "@/lib/api";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import { cn } from "@/lib/utils";
import { printReceiptBluetooth, RECEIPT_WORDMARK, type ReceiptBooking } from "@/lib/receipt";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { toast } from "sonner";

type Align = "left" | "center" | "right";

type ReceiptSettings = {
  receipt_title?: string;
  receipt_subtitle?: string;
  receipt_footer?: string;
  receipt_whatsapp_text?: string;
  receipt_address?: string;
  receipt_template?: string;
  receipt_channel?: string;
  receipt_logo_url?: string;
  receipt_paper_size?: string; // "58" | "80"
  receipt_header_align?: string;
  receipt_footer_align?: string;
  receipt_show_title?: boolean;
  receipt_show_subtitle?: boolean;
  receipt_show_address?: boolean;
  receipt_show_footer?: boolean;
  receipt_show_addons?: boolean;
  receipt_show_tenant_name?: boolean;
  receipt_hide_wordmark?: boolean;
  receipt_show_wordmark?: boolean;
  printer_enabled?: boolean;
  printer_name?: string;
  printer_mode?: string;
  printer_endpoint?: string;
  printer_auto_print?: boolean;
  printer_status?: string;
  whatsapp_number?: string;
  name?: string;
  plan?: string;
  subscription_status?: string;
  plan_features?: string[];
};

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice: (options: { acceptAllDevices: boolean; optionalServices?: string[] }) => Promise<{
      id: string;
      name?: string | null;
      gatt?: { connect: () => Promise<unknown>; disconnect?: () => void } | null;
    }>;
  };
};

const DIVIDER = "--------------------------------";

// Template efektif dirakit dari toggle baris (satu sumber tata letak, sama
// seperti mobile buildTemplate) - dikirim ke backend sebagai receipt_template.
function composeTemplate(opts: { cashier: boolean; deposit: boolean; payment: boolean }) {
  return [
    "{tenant_name}",
    "{receipt_title}",
    "{receipt_subtitle}",
    DIVIDER,
    "No. Booking : {booking_id}",
    "Tanggal     : {booking_time}",
    "Pelanggan   : {customer_name}",
    "Unit        : {resource_name}",
    ...(opts.cashier ? ["Kasir       : {cashier_name}"] : []),
    "",
    "{line_items}",
    DIVIDER,
    "Total      : {grand_total}",
    ...(opts.deposit ? ["DP         : {deposit_amount}", "Dibayar    : {paid_amount}", "Sisa       : {balance_due}"] : []),
    ...(opts.payment ? ["Metode     : {payment_method}", "Status     : {payment_status}"] : []),
    "",
    DIVIDER,
    "{receipt_footer}",
  ].join("\n");
}

const defaultTemplate = composeTemplate({ cashier: true, deposit: true, payment: true });

const normAlign = (v?: string): Align => (v === "left" || v === "right" ? v : "center");

// Turunkan toggle baris dari template tersimpan (kompat data lama tanpa flag).
function rowsFromTemplate(tmpl?: string) {
  const t = tmpl || "";
  const has = (token: string) => t.length === 0 || t.includes(token);
  return {
    cashier: has("{cashier_name}"),
    deposit: has("{deposit_amount}"),
    payment: has("{payment_method}"),
  };
}

function normalizeSettings(data: ReceiptSettings): ReceiptSettings {
  return {
    ...data,
    receipt_title: data.receipt_title || "Struk Bookinaja",
    receipt_subtitle: data.receipt_subtitle || "Bukti transaksi resmi",
    receipt_footer: data.receipt_footer || "Terima kasih sudah berkunjung",
    receipt_whatsapp_text: data.receipt_whatsapp_text || "Berikut struk transaksi Anda dari Bookinaja.",
    receipt_template: data.receipt_template || defaultTemplate,
    receipt_channel: data.receipt_channel || "whatsapp",
    receipt_paper_size: data.receipt_paper_size === "80" ? "80" : "58",
    receipt_header_align: normAlign(data.receipt_header_align),
    receipt_footer_align: normAlign(data.receipt_footer_align),
    receipt_show_title: data.receipt_show_title ?? true,
    receipt_show_subtitle: data.receipt_show_subtitle ?? true,
    receipt_show_address: data.receipt_show_address ?? true,
    receipt_show_footer: data.receipt_show_footer ?? true,
    receipt_show_addons: data.receipt_show_addons ?? true,
    receipt_show_tenant_name: data.receipt_show_tenant_name ?? true,
    receipt_hide_wordmark: data.receipt_hide_wordmark ?? false,
    printer_mode: "bluetooth",
    printer_endpoint: "",
    printer_status: data.printer_status || "disconnected",
  };
}

// Booking contoh untuk cetak tes (dipakai printReceiptBluetooth).
const sampleBooking: ReceiptBooking = {
  id: "BK-1024",
  customer_name: "Helwiza",
  resource_name: "Lapangan Futsal",
  cashier_name: "Admin",
  start_time: "2026-05-15T19:00:00",
  end_time: "2026-05-15T20:00:00",
  grand_total: 150000,
  deposit_amount: 50000,
  paid_amount: 150000,
  balance_due: 0,
  payment_status: "Lunas",
  payment_method: "QRIS",
  options: [{ item_name: "Sewa Bola", item_type: "addon", quantity: 1, unit_price: 30000 }],
};

export default function ReceiptSettingsPage() {
  const { user, appMode } = useAdminSession();
  const posOnly = appMode === "pos_only";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [draft, setDraft] = useState<ReceiptSettings>(() => normalizeSettings({}));
  const [rows, setRows] = useState({ cashier: true, deposit: true, payment: true });
  const sessionRef = useRef<{ disconnect: () => void } | null>(null);

  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { feature: "advanced_receipt_branding" }),
    [user],
  );
  // Setelan nota gratis untuk semua paket; hanya "sembunyikan wordmark" yang Pro.
  const wordmarkLocked = planGate.state !== "available";
  const showWordmark = !(draft.receipt_hide_wordmark && !wordmarkLocked);

  const bluetoothAvailable = useMemo(
    () => typeof navigator !== "undefined" && typeof window !== "undefined" && window.isSecureContext && "bluetooth" in navigator,
    [],
  );
  const connected = !!draft.printer_enabled && draft.printer_status === "connected";

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/admin/receipt-settings");
        if (!alive) return;
        const next = normalizeSettings(res.data || {});
        setDraft(next);
        setRows(rowsFromTemplate(next.receipt_template));
      } catch {
        if (alive) toast.error("Gagal memuat setelan nota");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Simpan seluruh draft (template dirakit dari toggle baris). nextRows/override
  // memungkinkan auto-save segera dengan nilai terbaru tanpa menunggu re-render.
  const persist = useCallback(
    async (override?: Partial<ReceiptSettings>, nextRows?: typeof rows, note?: string) => {
      const base = { ...draft, ...override };
      const r = nextRows || rows;
      const payload = normalizeSettings({
        ...base,
        receipt_template: composeTemplate(r),
        receipt_channel: base.printer_enabled ? "printer" : "whatsapp",
      });
      setSaving(true);
      try {
        const res = await api.put("/admin/receipt-settings", payload);
        const updated = normalizeSettings(res.data?.data || payload);
        setDraft(updated);
        if (note) toast.success(note);
      } catch (error) {
        const err = error as AxiosError<{ error?: string }>;
        toast.error(err.response?.data?.error || "Gagal menyimpan setelan");
      } finally {
        setSaving(false);
      }
    },
    [draft, rows],
  );

  const set = (patch: Partial<ReceiptSettings>) => setDraft((c) => ({ ...c, ...patch }));

  // Toggle/pilihan yang langsung tersimpan (mirror auto-save mobile).
  const persistPatch = (patch: Partial<ReceiptSettings>) => {
    set(patch);
    void persist(patch);
  };
  const persistRows = (next: typeof rows) => {
    setRows(next);
    void persist(undefined, next);
  };

  const connectPrinter = async () => {
    if (!bluetoothAvailable) {
      toast.error("Bluetooth hanya di Chrome/Edge via HTTPS/localhost");
      return;
    }
    setConnecting(true);
    try {
      const nav = navigator as BluetoothNavigator;
      const device = await nav.bluetooth!.requestDevice({ acceptAllDevices: true });
      const ok = await device.gatt?.connect();
      const name = device.name || "Bluetooth Printer";
      sessionRef.current = { disconnect: () => device.gatt?.disconnect?.() };
      // Ingat device id supaya lib/receipt bisa sambung-ulang senyap saat cetak.
      try {
        window.localStorage.setItem("receipt_printer_device_id", device.id);
      } catch {
        /* localStorage diblokir - abaikan */
      }
      await persist({ printer_enabled: true, printer_name: name, printer_status: ok ? "connected" : "selected" }, undefined, "Printer terhubung");
    } catch (error) {
      const err = error as Error;
      if (err.name !== "NotFoundError" && err.name !== "AbortError") toast.error("Gagal menghubungkan printer");
    } finally {
      setConnecting(false);
    }
  };

  const disconnectPrinter = async () => {
    sessionRef.current?.disconnect();
    sessionRef.current = null;
    try {
      window.localStorage.removeItem("receipt_printer_device_id");
    } catch {
      /* abaikan */
    }
    await persist({ printer_enabled: false, printer_status: "disconnected" }, undefined, "Printer diputus");
  };

  const printTest = async () => {
    setPrinting(true);
    try {
      await printReceiptBluetooth({ ...draft, receipt_template: composeTemplate(rows) }, sampleBooking);
      toast.success("Struk tes terkirim ke printer");
    } catch (error) {
      toast.error((error as Error).message || "Gagal mencetak tes");
    } finally {
      setPrinting(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">Memuat setelan nota...</div>;
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-5 sm:px-6">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Nota / Struk</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Atur branding, tata letak, dan printer dalam satu halaman. Buka laci & cetak bekerja dari printer Bluetooth yang sama dengan POS.
        </p>
      </div>


      {/* TAMPILAN STRUK */}
      <Section label="Tampilan struk">
        <ReceiptPreview draft={draft} rows={rows} posOnly={posOnly} showWordmark={showWordmark} />
      </Section>

      {/* CETAK OTOMATIS */}
      <Section label="Cetak otomatis">
        <Card className="rounded-2xl p-4">
          <ToggleRow
            icon={<Printer className="h-5 w-5" />}
            title="Auto-print saat lunas"
            subtitle="Cetak struk otomatis setelah pembayaran lunas."
            checked={!!draft.printer_auto_print}
            onCheckedChange={(v) => persistPatch({ printer_auto_print: v })}
          />
          {draft.printer_auto_print && !connected && (
            <p className="mt-2 flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
              <Info className="h-3.5 w-3.5" /> Aktif setelah printer terhubung (atur di bawah).
            </p>
          )}
        </Card>
      </Section>

      {/* LOGO NOTA */}
      <Section label="Logo nota">
        <Card className="rounded-2xl p-4">
          <div className="grid gap-4 sm:grid-cols-[132px_minmax(0,1fr)]">
            <SingleImageUpload
              value={draft.receipt_logo_url || ""}
              onChange={(url) => persistPatch({ receipt_logo_url: url })}
              label=""
              aspect="square"
              uploadPreset="logo"
              emptyTitle="Unggah logo"
              emptyHint="PNG/JPG • maks 5MB"
            />
            <div className="text-sm text-slate-500 dark:text-slate-400">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Logo di struk</div>
              <p className="mt-1 leading-6">Tampil di bagian atas struk. Di printer thermal dicetak hitam-putih agar tajam.</p>
            </div>
          </div>
        </Card>
      </Section>

      {/* BRANDING */}
      <Section label="Branding">
        <Card className="space-y-4 rounded-2xl p-4">
          <FieldRow
            label="Nama tenant"
            show={draft.receipt_show_tenant_name}
            onToggle={(v) => set({ receipt_show_tenant_name: v })}
          >
            <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <Store className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="flex-1 truncate">{draft.name?.trim() || "Nama bisnis dari profil"}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Diambil dari profil bisnis - ubah di Profil, di sini cukup tampil/sembunyi.
            </p>
          </FieldRow>
          {/* Wordmark Bookinaja - menyembunyikan = fitur Pro. */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 px-3 py-3 dark:border-white/10">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                Sembunyikan wordmark Bookinaja
                <span className="rounded-md bg-[var(--bookinaja-50)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white">
                  PRO
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Baris &quot;{RECEIPT_WORDMARK}&quot; di bawah nota.
                {wordmarkLocked ? (
                  <>
                    {" "}
                    <Link href="/admin/settings/billing/subscribe" className="font-semibold text-[var(--bookinaja-600)] hover:underline">
                      Upgrade ke Pro
                    </Link>{" "}
                    untuk menghapusnya.
                  </>
                ) : null}
              </p>
            </div>
            {wordmarkLocked ? (
              <Lock className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <Switch
                checked={!!draft.receipt_hide_wordmark}
                onCheckedChange={(v) => persistPatch({ receipt_hide_wordmark: v })}
              />
            )}
          </div>
          <FieldRow label="Judul nota" show={draft.receipt_show_title} onToggle={(v) => set({ receipt_show_title: v })}>
            <Input value={draft.receipt_title || ""} onChange={(e) => set({ receipt_title: e.target.value })} placeholder="Struk Bookinaja" />
          </FieldRow>
          <FieldRow label="Subjudul" show={draft.receipt_show_subtitle} onToggle={(v) => set({ receipt_show_subtitle: v })}>
            <Input value={draft.receipt_subtitle || ""} onChange={(e) => set({ receipt_subtitle: e.target.value })} placeholder="Bukti transaksi resmi" />
          </FieldRow>
          <FieldRow label="Alamat" show={draft.receipt_show_address} onToggle={(v) => set({ receipt_show_address: v })}>
            <Textarea value={draft.receipt_address || ""} onChange={(e) => set({ receipt_address: e.target.value })} placeholder="Alamat yang tampil di struk" className="min-h-16" />
          </FieldRow>
          <FieldRow label="Footer" show={draft.receipt_show_footer} onToggle={(v) => set({ receipt_show_footer: v })}>
            <Textarea value={draft.receipt_footer || ""} onChange={(e) => set({ receipt_footer: e.target.value })} placeholder="Terima kasih sudah berkunjung" className="min-h-16" />
          </FieldRow>
          <FieldRow label="Teks WhatsApp">
            <Textarea value={draft.receipt_whatsapp_text || ""} onChange={(e) => set({ receipt_whatsapp_text: e.target.value })} placeholder="Pesan pengiring saat struk dikirim via WhatsApp" className="min-h-16" />
          </FieldRow>
        </Card>
      </Section>

      {/* TATA LETAK */}
      <Section label="Tata letak">
        <Card className="space-y-4 rounded-2xl p-4">
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Ukuran kertas</div>
            <Segment
              className="mt-2"
              value={draft.receipt_paper_size === "80" ? "80" : "58"}
              options={[["58", "58 mm"], ["80", "80 mm"]]}
              onChange={(v) => persistPatch({ receipt_paper_size: v })}
            />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Perataan header</div>
            <p className="text-xs text-slate-500">Logo, judul, subjudul & alamat.</p>
            <Segment
              className="mt-2"
              value={normAlign(draft.receipt_header_align)}
              options={[["left", "Kiri"], ["center", "Tengah"], ["right", "Kanan"]]}
              onChange={(v) => persistPatch({ receipt_header_align: v })}
            />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Perataan footer</div>
            <Segment
              className="mt-2"
              value={normAlign(draft.receipt_footer_align)}
              options={[["left", "Kiri"], ["center", "Tengah"], ["right", "Kanan"]]}
              onChange={(v) => persistPatch({ receipt_footer_align: v })}
            />
            <p className="mt-2 text-xs text-slate-500">Rincian transaksi selalu rata kiri agar kolom angka rapi.</p>
          </div>
        </Card>
      </Section>

      {/* YANG DITAMPILKAN */}
      <Section label="Yang ditampilkan" hint="otomatis tersimpan">
        <Card className="divide-y divide-slate-100 rounded-2xl p-0 dark:divide-white/10">
          <div className="p-4">
            <ToggleRow title="Nama kasir" subtitle="Tampilkan siapa yang melayani transaksi." checked={rows.cashier} onCheckedChange={(v) => persistRows({ ...rows, cashier: v })} />
          </div>
          {!posOnly && (
            <div className="p-4">
              <ToggleRow title="Rincian DP & sisa" subtitle="Baris DP, sudah dibayar, dan sisa tagihan." checked={rows.deposit} onCheckedChange={(v) => persistRows({ ...rows, deposit: v })} />
            </div>
          )}
          {!posOnly && (
            <div className="p-4">
              <ToggleRow title="Detail add-on" subtitle="Rincian item tambahan (mis. sewa bola)." checked={!!draft.receipt_show_addons} onCheckedChange={(v) => persistPatch({ receipt_show_addons: v })} />
            </div>
          )}
          <div className="p-4">
            <ToggleRow title="Metode & status bayar" subtitle="Baris metode pembayaran dan status lunas." checked={rows.payment} onCheckedChange={(v) => persistRows({ ...rows, payment: v })} />
          </div>
        </Card>
      </Section>

      {/* PRINTER */}
      <Section label="Printer">
        <Card className="space-y-3 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <div className={cn("flex h-11 w-11 items-center justify-center rounded-xl", connected ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15" : "bg-slate-100 text-slate-400 dark:bg-white/5")}>
              <Printer className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-950 dark:text-white">{connected ? "Printer terhubung" : "Printer thermal"}</div>
              <div className="truncate text-xs text-slate-500">
                {connected ? draft.printer_name || "Siap mencetak" : "Hubungkan printer Bluetooth untuk cetak struk."}
              </div>
            </div>
            <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", connected ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-white/5")}>
              {connected ? "Aktif" : "Nonaktif"}
            </span>
          </div>

          {!bluetoothAvailable && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              Web Bluetooth hanya aktif di Chrome/Edge lewat HTTPS atau localhost (tak tersedia di Safari/iOS).
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={connectPrinter} disabled={connecting || !bluetoothAvailable}>
              <Bluetooth className="mr-2 h-4 w-4" />
              {connecting ? "Menghubungkan..." : connected ? "Ganti" : "Hubungkan"}
            </Button>
            <Button type="button" className="h-10 rounded-xl" onClick={printTest} disabled={printing || !bluetoothAvailable}>
              <ReceiptText className="mr-2 h-4 w-4" />
              {printing ? "Mencetak..." : "Cetak tes"}
            </Button>
          </div>
          {connected && (
            <Button type="button" variant="ghost" className="h-9 rounded-xl text-rose-600 hover:text-rose-700" onClick={disconnectPrinter}>
              <Unplug className="mr-2 h-4 w-4" /> Putuskan printer
            </Button>
          )}
        </Card>
      </Section>

      {/* Simpan branding (field teks + toggle tampil/sembunyi) */}
      <div className="sticky bottom-3 z-10">
        <Button
          type="button"
          className="h-12 w-full rounded-2xl text-base font-bold shadow-lg"
          onClick={() => persist(undefined, undefined, "Setelan nota disimpan")}
          disabled={saving}
        >
          {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>
    </div>
  );
}

// ---- Sub-komponen ----

function Section({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 pl-1">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</span>
        {hint && <span className="text-[11px] font-medium text-slate-400">· {hint}</span>}
      </div>
      {children}
    </section>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  checked,
  onCheckedChange,
}: {
  icon?: React.ReactNode;
  title: string;
  subtitle: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      {icon && (
        <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", checked ? "bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15" : "bg-slate-100 text-slate-400 dark:bg-white/5")}>
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
        <div className="text-xs text-slate-500">{subtitle}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function FieldRow({
  label,
  show,
  onToggle,
  children,
}: {
  label: string;
  show?: boolean;
  onToggle?: (v: boolean) => void;
  children: React.ReactNode;
}) {
  const hidden = show === false;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</span>
        {onToggle && (
          <div className="flex items-center gap-1.5">
            <span className={cn("text-[11px] font-medium", hidden ? "text-slate-400" : "text-emerald-600 dark:text-emerald-400")}>
              {hidden ? "Disembunyikan" : "Tampil"}
            </span>
            <Switch checked={!!show} onCheckedChange={onToggle} className="scale-90" />
          </div>
        )}
      </div>
      <div className={cn(hidden && "opacity-50")}>{children}</div>
    </div>
  );
}

function Segment<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5", className)}>
      {options.map(([val, labelText]) => {
        const active = value === val;
        return (
          <button
            key={val}
            type="button"
            onClick={() => onChange(val)}
            className={cn(
              "flex-1 rounded-lg py-2 text-sm font-semibold transition",
              active ? "bg-[var(--bookinaja-600)] text-white shadow-sm" : "text-slate-600 hover:text-slate-900 dark:text-slate-300",
            )}
          >
            {labelText}
          </button>
        );
      })}
    </div>
  );
}

// Preview WYSIWYG struktural (mirror mobile _preview): header mengikuti perataan,
// logo grayscale, body monospace rata kiri, footer dgn perataan sendiri.
function ReceiptPreview({
  draft,
  rows,
  posOnly,
  showWordmark,
}: {
  draft: ReceiptSettings;
  rows: { cashier: boolean; deposit: boolean; payment: boolean };
  posOnly: boolean;
  showWordmark: boolean;
}) {
  const width = draft.receipt_paper_size === "80" ? 300 : 220;
  const headerAlign = normAlign(draft.receipt_header_align);
  const footerAlign = normAlign(draft.receipt_footer_align);
  const alignItems = headerAlign === "left" ? "items-start" : headerAlign === "right" ? "items-end" : "items-center";
  const textAlign = headerAlign === "left" ? "text-left" : headerAlign === "right" ? "text-right" : "text-center";
  const footerText = footerAlign === "left" ? "text-left" : footerAlign === "right" ? "text-right" : "text-center";

  const body: string[] = [];
  if (!posOnly) {
    body.push("No. Booking : BK-1024", "Tanggal     : 15 Mei 2026 19:00-20:00", "Pelanggan   : Helwiza", "Unit        : Lapangan Futsal");
  } else {
    body.push("No. Order   : POS-1024", "Pelanggan   : Helwiza");
  }
  if (rows.cashier) body.push("Kasir       : Admin");
  body.push("", "RINCIAN", "Lapangan Futsal        Rp 120.000", "  1 x Rp 120.000");
  if (!posOnly && draft.receipt_show_addons) body.push("", "ADD-ON", "Sewa Bola               Rp 30.000");
  body.push(DIVIDER, "Total      : Rp 150.000");
  if (!posOnly && rows.deposit) body.push("DP         : Rp 50.000", "Dibayar    : Rp 150.000", "Sisa       : Rp 0");
  if (rows.payment) body.push("Metode     : QRIS", "Status     : Lunas");

  return (
    <div className="flex justify-center">
      <div
        className="rounded-md border border-slate-200 bg-white px-4 py-5 shadow-sm dark:border-white/10"
        style={{ width }}
      >
        <div className={cn("flex flex-col gap-1", alignItems)}>
          {draft.receipt_logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={draft.receipt_logo_url} alt="Logo" className="mb-1 h-16 object-contain [filter:grayscale(1)_contrast(1.05)]" />
          ) : null}
          {draft.receipt_show_tenant_name && draft.name?.trim() ? (
            <div className={cn("text-sm font-black text-[#1a1a1a]", textAlign)}>{draft.name.trim()}</div>
          ) : null}
          {draft.receipt_show_title && draft.receipt_title ? (
            <div className={cn("text-sm font-black text-[#1a1a1a]", textAlign)}>{draft.receipt_title}</div>
          ) : null}
          {draft.receipt_show_subtitle && draft.receipt_subtitle ? (
            <div className={cn("text-[10px] text-[#1a1a1a]", textAlign)}>{draft.receipt_subtitle}</div>
          ) : null}
          {draft.receipt_show_address && draft.receipt_address ? (
            <div className={cn("whitespace-pre-line text-[9.5px] leading-snug text-[#1a1a1a]", textAlign)}>{draft.receipt_address}</div>
          ) : null}
        </div>
        <div className="my-2 text-[9px] text-[#9aa0a6]">{DIVIDER}</div>
        <pre className="whitespace-pre-wrap font-mono text-[9.5px] leading-[1.5] text-[#1a1a1a]">{body.join("\n")}</pre>
        {draft.receipt_show_footer && draft.receipt_footer ? (
          <>
            <div className="my-2 text-[9px] text-[#9aa0a6]">{DIVIDER}</div>
            <div className={cn("text-[10px] font-bold leading-snug text-[#1a1a1a]", footerText)}>{draft.receipt_footer}</div>
          </>
        ) : null}
        {showWordmark ? <div className="mt-3 text-center text-[8.5px] text-[#9aa0a6]">{RECEIPT_WORDMARK}</div> : null}
      </div>
    </div>
  );
}
