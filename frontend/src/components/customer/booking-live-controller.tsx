"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Coffee,
  Minus,
  Plus,
  PlusCircle,
  ReceiptText,
  Search,
  Timer,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ExtendPackagePanel, type ExtendPackageRule } from "@/components/pos/extend-package-panel";
import { OptionPickerDialog, type OptionPickerTarget } from "@/components/pos/option-picker-dialog";
import { cartKey, describeChoices, parseOptionGroups, parseVariants, sellableVariants } from "@/lib/menu-options";

type CatalogItem = {
  id: string;
  name: string;
  category?: string;
  price?: number;
  unit_price?: number;
  quantity?: number;
  // Opsi menu & varian (mentah dari API katalog) → pemilih saat ditambah.
  option_groups?: unknown;
  variants?: unknown;
  // Baris keranjang ber-opsi: pilihan + label + menu asal (utk hitungan badge).
  choice_ids?: string[];
  option_labels?: string[];
  parent_id?: string;
};

type BookingLite = {
  unit_duration?: number;
  unit_price?: number;
  // Utk panel paket: jam selesai sekarang di zona waktu tenant.
  end_time?: string;
  timezone?: string;
};

// Paket utama resource yg bisa dipakai utk perpanjang (admin).
export type ExtendPackage = ExtendPackageRule;

function fmtMinutes(m: number) {
  if (m % 60 === 0) return `${m / 60} jam`;
  if (m > 60) return `${Math.floor(m / 60)} jam ${m % 60} mnt`;
  return `${m} mnt`;
}

type ApiError = {
  response?: { data?: { error?: string } };
  message?: string;
};

type ControllerProps = {
  active: boolean;
  booking: BookingLite;
  menuItems: CatalogItem[];
  addonItems: CatalogItem[];
  enableFnb: boolean;
  enableAddons: boolean;
  canExtend?: boolean;
  canOrderFnb?: boolean;
  canOrderAddon?: boolean;
  canComplete?: boolean;
  // itemId terisi = perpanjang dgn paket lain (lihat extendPackages).
  onExtend: (count: number, itemId?: string) => Promise<void>;
  // Opsional (admin): daftar paket utama resource. Kosong = hanya paket saat ini.
  extendPackages?: ExtendPackage[];
  // Paket utama booking (ditandai & diurutkan pertama).
  currentPackageId?: string | null;
  onOrderFnb: (cart: CatalogItem[]) => Promise<void>;
  onOrderAddon: (cart: CatalogItem[]) => Promise<void>;
  onComplete?: () => void;
  // Label tombol akhiri (mis. "Akhiri & Lunasi" bila masih ada sisa tagihan).
  completeLabel?: string;
  // false → sembunyikan tombol "Akhiri Sesi" di dalam kartu (dipindah ke
  // sticky action bar halaman, paritas action bar app). Default true.
  completeInline?: boolean;
  // false → sembunyikan tile "Tambah Durasi"; perpanjang dipicu dari luar via
  // ref.openExtend() (paritas: Perpanjang ada di action bar app). Default true.
  extendInline?: boolean;
};

// Handle imperatif agar halaman bisa membuka sheet perpanjang dari action bar.
export type BookingLiveHandle = { openExtend: () => void };

type ConfirmState =
  | {
      kind: "extend" | "fnb" | "addon" | "complete";
      title: string;
      description: string;
      confirmLabel: string;
      tone: "blue" | "orange" | "emerald" | "slate";
      action: () => Promise<void> | void;
    }
  | null;

function MobileSheet({
  open,
  onClose,
  title,
  eyebrow,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-2xl dark:bg-[#0b1020] sm:max-w-lg sm:rounded-[2rem]">
        <div className="flex justify-center pt-3 sm:hidden">
          <div className="h-1.5 w-12 rounded-full bg-slate-200 dark:bg-white/20" />
        </div>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 dark:border-white/10">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
              {eyebrow}
            </p>
            <h3 className="mt-1 text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
              {title}
            </h3>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-2xl bg-slate-100 dark:bg-white/10"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export const BookingLiveController = forwardRef<BookingLiveHandle, ControllerProps>(function BookingLiveController({
  active,
  booking,
  menuItems,
  addonItems,
  enableFnb,
  enableAddons,
  canExtend = true,
  canOrderFnb = true,
  canOrderAddon = true,
  canComplete = true,
  onExtend,
  extendPackages = [],
  currentPackageId = null,
  onOrderFnb,
  onOrderAddon,
  onComplete,
  completeLabel = "Akhiri sesi",
  completeInline = true,
  extendInline = true,
}: ControllerProps, ref) {
  const [extendOpen, setExtendOpen] = useState(false);
  const [fnbOpen, setFnbOpen] = useState(false);
  const [addonOpen, setAddonOpen] = useState(false);
  const [extendError, setExtendError] = useState<string | null>(null);
  const [menuSearch, setMenuSearch] = useState("");
  const [addonSearch, setAddonSearch] = useState("");
  const [menuCart, setMenuCart] = useState<Record<string, CatalogItem & { quantity: number }>>({});
  const [addonCart, setAddonCart] = useState<Record<string, CatalogItem & { quantity: number }>>({});

  useImperativeHandle(ref, () => ({ openExtend: () => setExtendOpen(true) }), []);
  const [selectedExtend, setSelectedExtend] = useState<number>(1);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!extendError) return;
    toast.error(extendError, {
      description:
        extendError === "MAX SESSION REACHED"
          ? "Sesi booking sudah mencapai batas maksimal pada hari ini."
          : "Coba lagi atau hubungi admin tenant jika masalah berlanjut.",
    });
  }, [extendError]);

  const unitDuration = Number(booking?.unit_duration || 60);
  const unitPrice = Number(booking?.unit_price || 0);
  const extendUnitLabel = (n: number) => `${n} ${unitDuration === 60 ? "jam" : "sesi"}`;
  const extOptions = [1, 2, 3, 4];
  const menuItemsInCart = Object.values(menuCart);
  const addonItemsInCart = Object.values(addonCart);
  const formatIDR = (value: number) =>
    new Intl.NumberFormat("id-ID").format(Number(value || 0));

  const filteredMenu = useMemo(
    () =>
      menuItems.filter((item) =>
        `${item.name} ${item.category || ""}`
          .toLowerCase()
          .includes(menuSearch.toLowerCase()),
      ),
    [menuItems, menuSearch],
  );

  const filteredAddons = useMemo(
    () =>
      addonItems.filter((item) =>
        `${item.name}`.toLowerCase().includes(addonSearch.toLowerCase()),
      ),
    [addonItems, addonSearch],
  );

  const menuTotal = menuItemsInCart.reduce(
    (sum, item) =>
      sum + Number(item.price || item.unit_price || 0) * Number(item.quantity || 0),
    0,
  );
  const addonTotal = addonItemsInCart.reduce(
    (sum, item) =>
      sum + Number(item.price || item.unit_price || 0) * Number(item.quantity || 0),
    0,
  );

  const openConfirm = (next: ConfirmState) => {
    setConfirmState(next);
  };

  const runConfirmedAction = async () => {
    if (!confirmState) return;
    setSubmitting(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } catch (error) {
      const err = error as ApiError;
      const message = String(err?.response?.data?.error || err?.message || "Aksi gagal");
      if (confirmState.kind === "extend" && message.toLowerCase().includes("max extension")) {
        setExtendError("MAX SESSION REACHED");
      } else {
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Aksi sekunder ringkas (paritas mobile _sessionExtras) + aksi utama
          "Akhiri Sesi" menonjol full-width di bawah. */}
      <div className="grid grid-cols-2 gap-2">
        {extendInline ? (
          <ActionTile
            compact
            disabled={!active || !canExtend}
            title="Tambah Durasi"
            icon={Timer}
            tone="blue"
            onClick={() => setExtendOpen(true)}
          />
        ) : null}
        {enableFnb ? (
          <ActionTile
            compact
            disabled={!active || !canOrderFnb}
            title="Tambah Menu"
            icon={Coffee}
            tone="orange"
            onClick={() => setFnbOpen(true)}
          />
        ) : null}
        {enableAddons ? (
          <ActionTile
            compact
            disabled={!active || !canOrderAddon}
            title="Add-on"
            icon={PlusCircle}
            tone="emerald"
            onClick={() => setAddonOpen(true)}
          />
        ) : null}
      </div>
      {completeInline ? (
        <Button
          type="button"
          disabled={!active || !canComplete}
          onClick={() => {
            if (!onComplete || !canComplete) return;
            openConfirm({
              kind: "complete",
              title: completeLabel,
              description: "Sesi akan ditutup dan pelunasan akan mengikuti status tagihan booking.",
              confirmLabel: completeLabel,
              tone: "slate",
              action: async () => {
                await onComplete();
              },
            });
          }}
          className="h-12 w-full rounded-2xl bg-slate-950 text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-white/90"
        >
          <ReceiptText className="mr-2 h-4 w-4" />
          {completeLabel}
        </Button>
      ) : null}

      <MobileSheet
        open={extendOpen}
        onClose={() => setExtendOpen(false)}
        title="Tambah durasi sesi"
        eyebrow="Live Action"
      >
        <div className="space-y-4 p-4">
          {extendPackages.length === 0 ? (
            <div className="rounded-[1.25rem] border border-blue-100 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-900 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-100">
              Pilih tambahan durasi. Sistem akan langsung menambah billing booking customer.
            </div>
          ) : null}
          {extendPackages.length > 0 ? (
            <ExtendPackagePanel
              packages={extendPackages}
              currentId={currentPackageId}
              endTime={booking?.end_time}
              timezone={booking?.timezone}
              onSubmit={(n, pkg) => {
                const mins = n * Number(pkg.unit_duration || 60);
                openConfirm({
                  kind: "extend",
                  title: "Konfirmasi tambah durasi",
                  description: `Tambah ${n}× ${pkg.name} (+${fmtMinutes(mins)}, Rp ${formatIDR(n * Number(pkg.price || 0))}) ke billing booking sekarang.`,
                  confirmLabel: "Tambah durasi",
                  tone: "blue",
                  action: async () => {
                    await onExtend(n, pkg.id);
                    setExtendError(null);
                    setExtendOpen(false);
                  },
                });
              }}
            />
          ) : (
            <>
          <div className="grid grid-cols-2 gap-3">
            {extOptions.map((count) => {
              const total = unitPrice * count;
              return (
                <button
                  key={count}
                  type="button"
                  onClick={() => setSelectedExtend(count)}
                  className={cn(
                    "rounded-[1.25rem] border px-4 py-4 text-left",
                    selectedExtend === count
                      ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-500/10"
                      : "border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]",
                  )}
                >
                  <p className="text-sm font-semibold text-slate-950 dark:text-white">
                    +{count} {unitDuration === 60 ? "jam" : "sesi"}
                  </p>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Rp {formatIDR(total)}
                  </p>
                </button>
              );
            })}
          </div>
          <Button
            className="h-12 w-full rounded-2xl bg-blue-600 text-white hover:bg-blue-500"
            onClick={() => {
              openConfirm({
                kind: "extend",
                title: "Konfirmasi tambah durasi",
                description: `Tambah ${extendUnitLabel(selectedExtend)} (Rp ${formatIDR(unitPrice * selectedExtend)}) dan update billing booking sekarang. Ditolak bila bentrok dengan booking berikutnya.`,
                confirmLabel: "Tambah durasi",
                tone: "blue",
                action: async () => {
                  await onExtend(selectedExtend);
                  setExtendError(null);
                  setExtendOpen(false);
                },
              });
            }}
          >
            Konfirmasi tambah durasi
          </Button>
            </>
          )}
        </div>
      </MobileSheet>

      <CatalogSheet
        open={fnbOpen}
        onClose={() => setFnbOpen(false)}
        eyebrow="Live Action"
        title="Pesan Menu"
        items={filteredMenu}
        search={menuSearch}
        setSearch={setMenuSearch}
        cart={menuCart}
        setCart={setMenuCart}
        emptyLabel="Belum ada item yang cocok dengan pencarian."
        total={menuTotal}
        totalLabel="Total pesanan"
        actionLabel="Kirim pesanan"
        accent="orange"
        onSubmit={async () => {
          openConfirm({
            kind: "fnb",
            title: "Kirim pesanan menu",
            description: `${menuItemsInCart.length} item akan masuk ke booking dengan total Rp ${formatIDR(menuTotal)}.`,
            confirmLabel: "Kirim pesanan",
            tone: "orange",
            action: async () => {
              await onOrderFnb(menuItemsInCart);
              setMenuCart({});
              setMenuSearch("");
              setFnbOpen(false);
            },
          });
        }}
      />

      <CatalogSheet
        open={addonOpen}
        onClose={() => setAddonOpen(false)}
        eyebrow="Live Action"
        title="Tambah add-on"
        items={filteredAddons}
        search={addonSearch}
        setSearch={setAddonSearch}
        cart={addonCart}
        setCart={setAddonCart}
        emptyLabel="Belum ada add-on yang cocok dengan pencarian."
        total={addonTotal}
        totalLabel="Total add-on"
        actionLabel="Simpan add-on"
        accent="emerald"
        onSubmit={async () => {
          openConfirm({
            kind: "addon",
            title: "Tambahkan add-on",
            description: `${addonItemsInCart.length} item add-on akan ditambahkan ke booking dengan total Rp ${formatIDR(addonTotal)}.`,
            confirmLabel: "Tambahkan",
            tone: "emerald",
            action: async () => {
              await onOrderAddon(addonItemsInCart);
              setAddonCart({});
              setAddonSearch("");
              setAddonOpen(false);
            },
          });
        }}
      />

      <ConfirmSheet
        open={Boolean(confirmState)}
        onClose={() => {
          if (submitting) return;
          setConfirmState(null);
        }}
        title={confirmState?.title || ""}
        description={confirmState?.description || ""}
        confirmLabel={confirmState?.confirmLabel || "Lanjutkan"}
        tone={confirmState?.tone || "slate"}
        submitting={submitting}
        onConfirm={runConfirmedAction}
      />
    </div>
  );
});

function ConfirmSheet({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  tone,
  submitting,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  tone: "blue" | "orange" | "emerald" | "slate";
  submitting: boolean;
  onConfirm: () => Promise<void>;
}) {
  return (
    <MobileSheet open={open} onClose={onClose} title={title} eyebrow="Konfirmasi">
      <div className="space-y-4 p-4">
          <div
            className={cn(
              "rounded-[1.25rem] border px-4 py-3 text-sm leading-6",
              tone === "blue" && "border-blue-100 bg-blue-50 text-blue-900 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-100",
              tone === "orange" && "border-orange-100 bg-orange-50 text-orange-900 dark:border-orange-500/20 dark:bg-orange-500/10 dark:text-orange-100",
              tone === "emerald" && "border-emerald-100 bg-emerald-50 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100",
              tone === "slate" && "border-slate-200 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200",
            )}
          >
            {description}
          </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-12 rounded-2xl"
            onClick={onClose}
            disabled={submitting}
          >
            Batal
          </Button>
          <Button
            type="button"
            className={cn(
              "h-12 rounded-2xl text-white",
              tone === "blue" && "bg-blue-600 hover:bg-blue-500",
              tone === "orange" && "bg-orange-500 hover:bg-orange-400",
              tone === "emerald" && "bg-emerald-600 hover:bg-emerald-500",
              tone === "slate" && "bg-slate-950 hover:bg-slate-800 dark:bg-white dark:text-slate-950",
            )}
            onClick={() => void onConfirm()}
            disabled={submitting}
          >
            {submitting ? "Memproses..." : confirmLabel}
          </Button>
        </div>
      </div>
    </MobileSheet>
  );
}

function ActionTile({
  title,
  icon: Icon,
  tone,
  disabled,
  filled,
  compact,
  onClick,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: "blue" | "orange" | "emerald" | "slate";
  disabled?: boolean;
  filled?: boolean;
  compact?: boolean;
  onClick?: () => void;
}) {
  const iconBox = cn(
    "flex items-center justify-center rounded-xl",
    compact ? "h-8 w-8" : "mb-3 h-9 w-9",
    !filled && tone === "blue" && "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300",
    !filled && tone === "orange" && "bg-orange-50 text-orange-500 dark:bg-orange-500/10 dark:text-orange-300",
    !filled && tone === "emerald" && "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300",
    filled
      ? "bg-white/10 text-white dark:bg-slate-950/10 dark:text-slate-950"
      : tone === "slate" && "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  );
  return (
    <Button
      type="button"
      disabled={disabled}
      variant="outline"
      onClick={onClick}
      className={cn(
        "h-auto rounded-[1.25rem] text-left",
        // Compact: ikon + label sebaris (ringkas, paritas mobile). Default: tile tinggi.
        compact ? "min-h-[56px] flex-row items-center gap-2.5 px-3 py-2.5" : "min-h-[82px] flex-col items-start justify-between px-3 py-3",
        filled
          ? "border-slate-950 bg-slate-950 text-white hover:bg-slate-800 dark:border-white dark:bg-white dark:text-slate-950"
          : "border-slate-200 bg-white text-slate-950 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-white dark:hover:bg-white/[0.06]",
      )}
    >
      <div className={iconBox}>
        <Icon className="h-4 w-4" />
      </div>
      <span className="text-sm font-semibold">{title}</span>
    </Button>
  );
}

function CatalogSheet({
  open,
  onClose,
  eyebrow,
  title,
  items,
  search,
  setSearch,
  cart,
  setCart,
  emptyLabel,
  total,
  totalLabel,
  actionLabel,
  accent,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  title: string;
  items: CatalogItem[];
  search: string;
  setSearch: (value: string) => void;
  cart: Record<string, CatalogItem & { quantity: number }>;
  setCart: React.Dispatch<
    React.SetStateAction<Record<string, CatalogItem & { quantity: number }>>
  >;
  emptyLabel: string;
  total: number;
  totalLabel: string;
  actionLabel: string;
  accent: "orange" | "emerald";
  onSubmit: () => Promise<void>;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const cartItems = Object.values(cart);
  const formatIDR = (value: number) =>
    new Intl.NumberFormat("id-ID").format(Number(value || 0));
  const isSearchVisible = searchOpen || Boolean(search);

  const [picker, setPicker] = useState<{ item: CatalogItem; target: OptionPickerTarget } | null>(null);
  const putLine = (key: string, line: CatalogItem, qty: number) =>
    setCart((prev) => ({
      ...prev,
      [key]: { ...line, quantity: (prev[key]?.quantity || 0) + qty },
    }));

  const add = (item: CatalogItem) => {
    // Menu ber-opsi/ber-varian → pilih dulu (Gelas/Cup, ukuran), paritas kasir.
    const groups = parseOptionGroups(item.option_groups);
    const variants = sellableVariants(parseVariants(item.variants));
    if (groups.length || variants.length) {
      setPicker({
        item,
        target: {
          id: item.id,
          name: item.name,
          price: Number(item.price || item.unit_price || 0),
          groups,
          variants: variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
        },
      });
      return;
    }
    putLine(item.id, { ...item, parent_id: item.id }, 1);
  };

  const confirmPick = (choiceIds: string[], qty: number, variantId?: string) => {
    if (!picker) return;
    const { item, target } = picker;
    const v = target.variants?.find((x) => x.id === variantId);
    const { labels, delta } = describeChoices(target.groups, choiceIds);
    const id = v?.id || item.id;
    putLine(
      cartKey(id, choiceIds),
      {
        ...item,
        id,
        name: v && v.id !== item.id ? `${item.name} ${v.name}` : item.name,
        price: (v ? v.price : target.price) + delta,
        unit_price: undefined,
        choice_ids: choiceIds,
        option_labels: labels,
        parent_id: item.id,
      },
      qty,
    );
    setPicker(null);
  };

  // Hitung & kurangi per menu asal (baris ber-opsi bisa >1 per menu).
  const countOf = (id: string) =>
    cartItems.filter((l) => (l.parent_id || l.id) === id).reduce((n, l) => n + l.quantity, 0);

  const remove = (id: string) => {
    setCart((prev) => {
      const keys = Object.keys(prev).filter((k) => (prev[k].parent_id || prev[k].id) === id);
      const key = keys[keys.length - 1];
      if (!key) return prev;
      const next = { ...prev };
      if (next[key].quantity > 1) next[key] = { ...next[key], quantity: next[key].quantity - 1 };
      else delete next[key];
      return next;
    });
  };

  return (
    <MobileSheet
      open={open}
      onClose={() => {
        setSearchOpen(false);
        onClose();
      }}
      title={title}
      eyebrow={eyebrow}
    >
      <div className="space-y-4 p-4">
        {isSearchVisible ? (
          <div className="relative">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari item..."
              className="h-12 rounded-2xl border-slate-200 bg-slate-50 pl-11 dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-2xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200"
            onClick={() => setSearchOpen(true)}
          >
            <Search className="mr-2 h-4 w-4" />
            Cari item
          </Button>
        )}

        <div className="max-h-[46vh] space-y-3 overflow-y-auto pr-1">
          {items.length ? (
            items.map((item) => (
              <div
                key={item.id}
                className="rounded-[1.25rem] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white">
                      {item.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {item.category || (accent === "orange" ? "Menu tenant" : "Add-on resource")}
                    </p>
                  </div>
                  <p
                    className={cn(
                      "shrink-0 text-sm font-semibold",
                      accent === "orange" ? "text-orange-500" : "text-emerald-600",
                    )}
                  >
                    Rp {formatIDR(Number(item.price || item.unit_price || 0))}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <Badge
                    className={cn(
                      "rounded-full border-none",
                      accent === "orange"
                        ? "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-200"
                        : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200",
                    )}
                  >
                    {countOf(item.id)} dipilih
                  </Badge>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => remove(item.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-white/10"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => add(item)}
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-xl text-white",
                        accent === "orange" ? "bg-orange-500" : "bg-emerald-600",
                      )}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-[1.25rem] border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
              {emptyLabel}
            </div>
          )}
        </div>

        {cartItems.some((l) => l.option_labels?.length) ? (
          <div className="space-y-1 rounded-[1.25rem] border border-slate-200 px-4 py-3 text-xs dark:border-white/10">
            {cartItems.map((l) => (
              <div key={`${l.id}-${(l.choice_ids || []).join(",")}`} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                <span className="min-w-0">
                  {l.quantity}× {l.name}
                  {l.option_labels?.length ? <span className="text-slate-400"> · {l.option_labels.join(", ")}</span> : null}
                </span>
                <span className="shrink-0 tabular-nums">Rp {formatIDR(Number(l.price || 0) * l.quantity)}</span>
              </div>
            ))}
          </div>
        ) : null}

        {cartItems.length ? (
          <div className="rounded-[1.25rem] border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500 dark:text-slate-400">{totalLabel}</span>
              <span className="font-semibold text-slate-950 dark:text-white">
                Rp {formatIDR(total)}
              </span>
            </div>
          </div>
        ) : null}

        <Button
          disabled={cartItems.length === 0}
          className={cn(
            "h-12 w-full rounded-2xl text-white",
            accent === "orange" ? "bg-orange-500 hover:bg-orange-400" : "bg-emerald-600 hover:bg-emerald-500",
          )}
          onClick={onSubmit}
        >
          {actionLabel}
        </Button>
      </div>
      <OptionPickerDialog target={picker?.target ?? null} onClose={() => setPicker(null)} onConfirm={confirmPick} />
    </MobileSheet>
  );
}
