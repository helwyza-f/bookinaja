"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import { AlertCircle, ArrowRight, Info, RadioTower } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { dineInChannelLabel, offersSelfOrder, selfOrderSpot } from "@/lib/category-taxonomy";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

// "Terima pesanan customer" - mirror mobile `dinein_publish_screen.dart`.
// Master switch fnb_published: ON → tenant tampil di "Makan di tempat", customer
// self-order (app / QR meja / web), pesanan masuk lane kasir. OFF → pure kasir.
// Menyalakan wajib lolos readiness (menu Ready, mode bukan booking-saja, setup lengkap).

type Readiness = {
  published: boolean;
  ready: boolean;
  blocking: string[];
  warnings: string[];
  takeawayEnabled: boolean | null;
};

type Timing = "pay_first" | "pay_later";

const errText = (e: unknown, fallback: string) =>
  (e as AxiosError<{ error?: string }>)?.response?.data?.error || fallback;

const blockLabel = (code: string): string => {
  switch (code) {
    case "app_mode":
      return 'Mode aplikasi "booking-saja" tak menjual menu. Ubah ke kasir atau hibrida dulu.';
    case "menu":
      return 'Tandai minimal 1 menu berstatus "Ready" di Menu.';
    case "payment":
      return "Aktifkan minimal 1 metode pembayaran di Pengaturan Pembayaran.";
    case "payment_online":
      return 'Karena "Bayar penuh di depan", aktifkan metode bayar ONLINE (gateway, QRIS statis, atau transfer) agar customer bisa bayar dari HP. Cash saja belum cukup, atau ganti ke "Bayar nanti".';
    default:
      return code;
  }
};

const warnLabel = (code: string, takeawayEnabled: boolean | null, spot: string): string => {
  switch (code) {
    case "tables":
      return takeawayEnabled === false
        ? `Belum ada ${spot} aktif dan bawa pulang dimatikan. Tambahkan ${spot} agar pelanggan bisa memesan lewat QR.`
        : `Belum ada ${spot} aktif. Tambahkan ${spot} agar pelanggan bisa memesan lewat QR.`;
    default:
      return code;
  }
};

const etalaseBlockLabel = (code: string): string => {
  switch (code) {
    case "identity":
      return "Lengkapi identitas bisnis: nama + kontak (mis. nomor WhatsApp).";
    case "category":
      return "Pilih kategori bisnis.";
    case "location":
      return "Isi alamat + titik lokasi di peta.";
    case "visual":
      return "Unggah visual: logo/banner bisnis.";
    case "kasir_products":
      return "Tambahkan minimal 1 menu/produk di Menu.";
    default:
      return code;
  }
};

// Self-order hanya untuk bisnis ber-tempat-duduk (F&B atau booking seating).
// Kartu aktivasi self-order (opt-in). Default dari kategori, bisa di-override:
// bisnis non-default (bengkel/retail) bisa nyalakan; F&B bisa matikan.
function SelfOrderEnableCard({ enabled, category }: { enabled: boolean; category?: string }) {
  const [busy, setBusy] = useState(false);
  const isDefaultCat = offersSelfOrder(category);
  const toggle = async (v: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.put("/admin/tenant/self-order", { enabled: v });
      toast.success(v ? "Self-order diaktifkan" : "Self-order dimatikan");
      // Muat ulang agar bootstrap (gate nav & halaman) ikut ter-update.
      window.location.reload();
    } catch {
      toast.error("Gagal menyimpan pengaturan self-order");
      setBusy(false);
    }
  };
  return (
    <Card className="flex items-start justify-between gap-4 rounded-2xl border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-[#0f0f17]">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900 dark:text-white">
          Layani pesan online (self-order)
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {enabled
            ? "Bisnismu melayani pesan-sendiri lewat scan QR atau halaman web. Toko/bengkel yang cuma pakai kasir: matikan, bagian pesanan di bawah disembunyikan."
            : isDefaultCat
              ? "Aktifkan agar bisnismu bisa melayani pesan-sendiri (scan QR atau web)."
              : "Default-nya katalog saja (POS kasir). Aktifkan kalau mau melayani pesan online, mis. jual makanan/minuman sambil menunggu."}
        </p>
      </div>
      <Switch checked={enabled} disabled={busy} onCheckedChange={toggle} />
    </Card>
  );
}

export default function TerimaPesananPage() {
  const { offersSelfOrder: on } = useAdminSession();
  const enabled = on !== false;
  return <TerimaPesananInner selfOrderOn={enabled} />;
}

function TerimaPesananInner({ selfOrderOn }: { selfOrderOn: boolean }) {
  const { tenantCategory } = useAdminSession();
  const channel = dineInChannelLabel(tenantCategory); // "Makan di tempat" | "Di tempat"
  const spot = selfOrderSpot(tenantCategory); // "meja" | "titik"
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [etalaseBusy, setEtalaseBusy] = useState(false);
  const [timingBusy, setTimingBusy] = useState(false);
  const [takeawayBusy, setTakeawayBusy] = useState(false);

  const [readiness, setReadiness] = useState<Readiness>({
    published: false,
    ready: false,
    blocking: [],
    warnings: [],
    takeawayEnabled: null,
  });
  const [etalasePublished, setEtalasePublished] = useState(false);
  const [canPublishEtalase, setCanPublishEtalase] = useState(false);
  const [etalaseBlocking, setEtalaseBlocking] = useState<string[]>([]);
  const [timing, setTiming] = useState<Timing>("pay_first");
  const [menuPublic, setMenuPublic] = useState(true);
  const [menuBusy, setMenuBusy] = useState(false);
  // Tampil di Jelajah Bookinaja (discover_listed); false = unlisted (hanya via link/QR).
  const [listed, setListed] = useState(true);
  const [listingBusy, setListingBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [rRes, oRes, tRes, pRes] = await Promise.allSettled([
        api.get("/admin/tenant/dinein-readiness"),
        api.get("/admin/tenant/onboarding-summary"),
        api.get("/admin/tenant/self-order-timing"),
        api.get("/admin/profile"),
      ]);

      if (rRes.status === "fulfilled") {
        const r = rRes.value.data || {};
        setReadiness({
          published: r.published === true,
          ready: r.ready === true,
          blocking: Array.isArray(r.blocking) ? r.blocking.map(String) : [],
          warnings: Array.isArray(r.warnings) ? r.warnings.map(String) : [],
          takeawayEnabled: typeof r.takeaway_enabled === "boolean" ? r.takeaway_enabled : null,
        });
      } else {
        throw rRes.reason;
      }

      if (oRes.status === "fulfilled") {
        const o = oRes.value.data || {};
        setEtalasePublished(o.is_published === true);
        setCanPublishEtalase(o.can_publish === true);
        const steps = Array.isArray(o.steps) ? o.steps : [];
        setEtalaseBlocking(
          steps
            .filter((s: Record<string, unknown>) => s?.required === true && s?.complete !== true)
            .map((s: Record<string, unknown>) => String(s.id)),
        );
      }

      if (tRes.status === "fulfilled") {
        setTiming(tRes.value.data?.timing === "pay_later" ? "pay_later" : "pay_first");
      }

      if (pRes.status === "fulfilled") {
        setMenuPublic(pRes.value.data?.menu_public !== false);
        setListed(pRes.value.data?.discover_listed !== false);
      }
    } catch (e) {
      toast.error("Gagal memuat status", { description: errText(e, "Coba lagi.") });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleEtalase = async (value: boolean) => {
    if (etalaseBusy) return;
    setEtalaseBusy(true);
    try {
      await api.post(value ? "/admin/tenant/publish" : "/admin/tenant/unpublish");
      setEtalaseBlocking([]);
      await load();
      toast.success(value ? "Halaman katalog tayang" : "Halaman katalog disembunyikan");
    } catch (e) {
      toast.error("Belum bisa ditayangkan", { description: errText(e, "Lengkapi setup dulu.") });
      await load();
    } finally {
      setEtalaseBusy(false);
    }
  };

  const toggleListed = async (value: boolean) => {
    if (listingBusy) return;
    setListingBusy(true);
    setListed(value); // optimistik
    try {
      await api.post("/admin/tenant/discover-listed", { listed: value });
      toast.success(value ? "Tampil di Jelajah Bookinaja" : "Disembunyikan dari Jelajah, link & QR tetap aktif");
    } catch (e) {
      setListed(!value);
      toast.error("Gagal menyimpan", { description: errText(e, "Coba lagi.") });
    } finally {
      setListingBusy(false);
    }
  };

  const toggleMenuPublic = async (value: boolean) => {
    if (menuBusy) return;
    setMenuBusy(true);
    setMenuPublic(value); // optimistik
    try {
      await api.post("/admin/tenant/menu-public", { public: value });
      toast.success(value ? "Menu tampil di halaman publik" : "Menu disembunyikan dari publik");
    } catch (e) {
      setMenuPublic(!value);
      toast.error("Gagal menyimpan", { description: errText(e, "Coba lagi.") });
    } finally {
      setMenuBusy(false);
    }
  };

  const toggle = async (value: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.post("/admin/tenant/fnb-publish", { published: value });
      await load();
      toast.success(
        value ? "Sekarang menerima pesanan customer" : "Kembali ke mode pure kasir",
      );
    } catch (e) {
      toast.error("Belum bisa diaktifkan", { description: errText(e, "Lengkapi syarat dulu.") });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleTakeaway = async (enabled: boolean) => {
    if (takeawayBusy) return;
    setTakeawayBusy(true);
    try {
      const { data } = await api.put("/admin/tenant/takeaway-enabled", { enabled });
      setReadiness((current) => ({ ...current, takeawayEnabled: data.takeaway_enabled === true }));
      toast.success(enabled ? "Pesanan bawa pulang diaktifkan" : "Pesanan bawa pulang dimatikan");
    } catch (e) {
      toast.error("Gagal menyimpan", { description: errText(e, "Coba lagi.") });
    } finally {
      setTakeawayBusy(false);
    }
  };

  const changeTiming = async (value: Timing) => {
    if (timingBusy || value === timing) return;
    const prev = timing;
    setTiming(value);
    setTimingBusy(true);
    try {
      await api.put("/admin/tenant/self-order-timing", { timing: value });
      toast.success(
        value === "pay_first" ? "Customer bayar saat memesan" : "Customer bisa bayar belakangan",
      );
      // Syarat pembayaran berubah menurut timing (pay_first butuh metode ONLINE) →
      // muat ulang readiness agar konteksnya langsung tercermin di kartu alasan.
      await load();
    } catch (e) {
      setTiming(prev);
      toast.error("Gagal menyimpan", { description: errText(e, "Coba lagi.") });
    } finally {
      setTimingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const { published, ready, blocking, warnings, takeawayEnabled } = readiness;
  const etalaseEffectiveOn = etalasePublished || published;
  const etalaseLocked = etalaseBusy || published || (!etalasePublished && !canPublishEtalase);
  const canEnable = published || (ready && canPublishEtalase);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Urutan dari "ditemukan" (halaman & menu publik) ke "transaksi" (self-order
          kapabilitas → terima pesanan live), paritas dinein_publish_screen mobile. */}

      {/* Etalase katalog (is_published) */}
      <Card
        className={cn(
          "rounded-2xl border p-5 dark:bg-[#0f0f17]",
          etalaseEffectiveOn
            ? "border-blue-300 dark:border-blue-500/40"
            : "border-slate-200 dark:border-white/10",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              Tayangkan halaman katalog
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {etalaseBusy
                ? "Menyimpan…"
                : published
                  ? "Sudah tayang otomatis karena kamu menerima pesanan customer."
                  : etalaseEffectiveOn
                    ? "Halaman katalogmu tayang di slug.bookinaja.com. Customer bisa lihat menu (belum bisa pesan online)."
                    : "Tampilkan katalog menu di halaman publik (slug.bookinaja.com), tanpa order online."}
            </div>
          </div>
          <Switch
            checked={etalaseEffectiveOn}
            disabled={etalaseLocked}
            onCheckedChange={(v) => void toggleEtalase(v)}
          />
        </div>
      </Card>

      {etalaseBlocking.length > 0 && (
        <ReasonsCard
          tone="error"
          title="Lengkapi dulu untuk tayangkan katalog"
          items={etalaseBlocking.map(etalaseBlockLabel)}
          cta={{ label: "Buka Profil Bisnis", href: "/admin/brand" }}
        />
      )}

      {/* Visibilitas section menu/produk di halaman publik (menu_public) */}
      <Card
        className={cn(
          "rounded-2xl border p-5 dark:bg-[#0f0f17]",
          menuPublic
            ? "border-blue-300 dark:border-blue-500/40"
            : "border-slate-200 dark:border-white/10",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              Tampilkan menu/produk ke publik
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {menuBusy
                ? "Menyimpan…"
                : menuPublic
                  ? "Menu/produk tampil di halaman publik. Matikan bila ingin dijual di kasir saja (tak muncul ke customer)."
                  : "Menu/produk disembunyikan dari halaman publik, tetap bisa dijual di kasir."}
            </div>
          </div>
          <Switch
            checked={menuPublic}
            disabled={menuBusy}
            onCheckedChange={(v) => void toggleMenuPublic(v)}
          />
        </div>
      </Card>

      {/* Tampil di Jelajah Bookinaja (discover_listed) */}
      <Card
        className={cn(
          "rounded-2xl border p-5 dark:bg-[#0f0f17]",
          listed ? "border-blue-300 dark:border-blue-500/40" : "border-slate-200 dark:border-white/10",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Tampil di Jelajah Bookinaja</div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {listingBusy
                ? "Menyimpan…"
                : listed
                  ? "Bisnismu bisa ditemukan pelanggan baru di Jelajah Bookinaja & Google."
                  : "Disembunyikan dari Jelajah & Google. Pelanggan tetap bisa buka lewat link/QR yang kamu bagikan (IG, WA)."}
            </div>
          </div>
          <Switch checked={listed} disabled={listingBusy} onCheckedChange={(v) => void toggleListed(v)} />
        </div>
      </Card>

      {/* Kapabilitas self-order (selalu tampil) - toko/bengkel POS-only bisa matikan. */}
      <SelfOrderEnableCard enabled={selfOrderOn} category={tenantCategory} />

      {/* Kontrol self-order (hanya saat fitur self-order aktif) */}
      {selfOrderOn && (
      <>
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-blue-50 p-2 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <RadioTower className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-white">
              Kendali penuh pintu pesanan
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Aktif: bisnismu tampil di &ldquo;{channel}&rdquo; dan customer bisa memesan
              sendiri lewat scan QR {spot} atau halaman web. Pesanan masuk ke kasir untuk dibayar.
              Nonaktif: mode pure kasir, tak tampil ke customer dan semua pesanan dari luar
              ditolak. Kasir internalmu tetap jalan seperti biasa.
            </p>
          </div>
        </div>
      </Card>

      <Card
        className={cn(
          "rounded-2xl border p-5 dark:bg-[#0f0f17]",
          published ? "border-blue-300 dark:border-blue-500/40" : "border-slate-200 dark:border-white/10",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {published ? "Menerima pesanan customer" : "Terima pesanan dari customer"}
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {busy
                ? "Menyimpan…"
                : published
                  ? "Buka: customer bisa memesan dan bisnismu muncul di Jelajah. Matikan untuk tutup pesanan."
                  : canEnable
                    ? "Buka terima pesanan sekarang, bisnismu juga muncul di Jelajah."
                    : "Lengkapi syarat di bawah dulu untuk bisa membuka."}
            </div>
          </div>
          <Switch
            checked={published}
            disabled={busy || !canEnable}
            onCheckedChange={(v) => void toggle(v)}
          />
        </div>
      </Card>

      <Card className="rounded-2xl border border-slate-200 p-5 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div id="takeaway-setting-label" className="text-sm font-semibold text-slate-900 dark:text-white">
              Terima pesanan bawa pulang
            </div>
            <p id="takeaway-setting-description" className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Izinkan pengunjung checkout dari halaman publik saat pesanan online aktif.
              Matikan agar menu publik menjadi katalog dan pelanggan di tempat memesan lewat QR {spot}.
            </p>
          </div>
          <Switch
            checked={takeawayEnabled === true}
            disabled={takeawayBusy || takeawayEnabled === null}
            onCheckedChange={(value) => void toggleTakeaway(value)}
            aria-labelledby="takeaway-setting-label"
            aria-describedby="takeaway-setting-description"
          />
        </div>
      </Card>

      {/* Alur pembayaran self-order */}
      {published && (
        <Card className="rounded-2xl border border-slate-200 p-5 dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Alur pembayaran pesanan
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {timingBusy ? "Menyimpan…" : "Kapan customer membayar pesanan self-order."}
          </div>
          <div className="mt-3 space-y-2">
            <TimingOption
              active={timing === "pay_first"}
              disabled={timingBusy}
              onClick={() => void changeTiming("pay_first")}
              title="Bayar penuh di depan"
              desc="Customer diarahkan membayar saat memesan. Cocok untuk takeaway / antrean ramai."
            />
            <TimingOption
              active={timing === "pay_later"}
              disabled={timingBusy}
              onClick={() => void changeTiming("pay_later")}
              title="Bayar nanti"
              desc="Customer pesan dulu, bayar belakangan (mis. sebelum pulang). Cocok untuk dine-in santai."
            />
          </div>
        </Card>
      )}

      {!published && !ready && blocking.length > 0 && (
        <ReasonsCard
          tone="error"
          title="Belum bisa diaktifkan"
          items={blocking.map(blockLabel)}
          cta={
            blocking.some((c) => c === "payment" || c === "payment_online")
              ? { label: "Atur metode pembayaran", href: "/admin/settings/payment-methods" }
              : undefined
          }
        />
      )}

      {warnings.length > 0 && (
        <ReasonsCard tone="warn" title="Perlu diperhatikan" items={warnings.map((code) => warnLabel(code, takeawayEnabled, spot))} />
      )}
      </>
      )}
    </div>
  );
}

function TimingOption({
  active,
  disabled,
  onClick,
  title,
  desc,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60",
        active
          ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
          : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04]",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
          active ? "border-blue-500" : "border-slate-300 dark:border-slate-600",
        )}
      >
        {active && <span className="h-2 w-2 rounded-full bg-blue-500" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-950 dark:text-white">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {desc}
        </span>
      </span>
    </button>
  );
}

function ReasonsCard({
  tone,
  title,
  items,
  cta,
}: {
  tone: "error" | "warn";
  title: string;
  items: string[];
  cta?: { label: string; href: string };
}) {
  const isError = tone === "error";
  return (
    <Card
      className={cn(
        "rounded-2xl border p-5",
        isError
          ? "border-red-200 bg-red-50/60 dark:border-red-500/30 dark:bg-red-500/[0.06]"
          : "border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/[0.06]",
      )}
    >
      <div className="flex items-center gap-2">
        {isError ? (
          <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-300" />
        ) : (
          <Info className="h-4 w-4 text-amber-600 dark:text-amber-300" />
        )}
        <span
          className={cn(
            "text-sm font-bold",
            isError ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300",
          )}
        >
          {title}
        </span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <span>•</span>
            <span>{it}</span>
          </li>
        ))}
      </ul>
      {cta && (
        <Link
          href={cta.href}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700"
        >
          {cta.label}
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </Card>
  );
}
