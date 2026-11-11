"use client";

// Pelanggan (CRM) — paritas mobile customers.dart + customer_detail.dart:
// daftar ringkas (nama · kunjungan · WA) → detail: header + status data,
// KPI 2×2 (kunjungan, belanja, rata-rata, reward), WA/Telepon, member harga
// khusus, kartu stempel, info, catatan, riwayat. Tanpa tier/poin (dipensiunkan).
import { useEffect, useMemo, useState } from "react";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import {
  CalendarCheck,
  Gift,
  History,
  Info,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Stamp,
  Store,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CustomerFormDialog, type EditableCustomer } from "./customer-form-dialog";

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  total_visits: number;
  total_spent: number;
  last_visit?: string;
  global_name?: string;
  name_scope?: string;
};

type CustomerDetail = CustomerRow & {
  notes?: string;
  created_at?: string;
  registration_source?: string;
  birth_date?: string;
  gender?: string;
  city?: string;
  province?: string;
  marketing_opt_in?: boolean;
};

type HistoryItem = {
  id: string;
  kind?: string;
  resource: string;
  date: string;
  grand_total?: number;
  total_spent?: number;
  status?: string;
  payment_status?: string;
};

type StampInfo = {
  isMember: boolean;
  programActive: boolean;
  threshold: number;
  progress: number;
  rewardAvailable: number;
};

const rupiah = (v?: number) => `Rp${new Intl.NumberFormat("id-ID").format(Math.round(v || 0))}`;
const shortRp = (v: number) =>
  v >= 1_000_000 ? `Rp${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}jt` : v >= 1000 ? `Rp${Math.round(v / 1000)}rb` : rupiah(v);

function relative(iso?: string) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Hari ini";
  if (days === 1) return "Kemarin";
  if (days < 30) return `${days} hari lalu`;
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function sourceLabel(s?: string) {
  switch ((s || "").toLowerCase()) {
    case "manual":
      return "Diinput admin";
    case "google":
      return "Daftar via Google";
    case "self_order":
      return "Pesan di meja";
    case "booking":
    case "web":
      return "Booking online";
    default:
      return s || "";
  }
}

function waLink(phone: string) {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  return `https://wa.me/${d}`;
}

function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--bookinaja-500)] to-[var(--bookinaja-700)] font-bold text-white",
        size === "lg" ? "h-14 w-14 text-xl" : "h-11 w-11 text-base",
      )}
    >
      {(name || "?").trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

/** Penjelasan kepemilikan data pelanggan (tap/klik — ramah layar sentuh). */
function OwnershipInfo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Apa bedanya?"
          className="inline-flex items-center gap-1 font-medium text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-200)]"
        >
          <Info className="h-3.5 w-3.5" /> Apa bedanya?
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 space-y-3 text-xs leading-5">
        <div>
          <p className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
            <Store className="h-3.5 w-3.5" /> Dikelola bisnismu
          </p>
          <p className="mt-0.5 text-slate-600 dark:text-slate-300">
            Pelanggan dibuat oleh bisnismu (input admin/kasir) dan belum pernah login ke Bookinaja. Kamu bisa
            mengubah semua datanya: nama, No. WhatsApp, email, dan lainnya.
          </p>
        </div>
        <div>
          <p className="flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-300">
            <UserCheck className="h-3.5 w-3.5" /> Akun milik pelanggan
          </p>
          <p className="mt-0.5 text-slate-600 dark:text-slate-300">
            Pelanggan sudah login sendiri (lewat WhatsApp/Google) atau juga pelanggan bisnis lain. Data akunnya
            hanya bisa diubah oleh pelanggan. Kamu tetap bisa memberi <b>nama panggilan</b> dan <b>catatan</b> yang
            hanya terlihat di bisnismu.
          </p>
        </div>
        <p className="rounded-lg bg-slate-50 p-2 text-slate-500 dark:bg-white/5 dark:text-slate-400">
          Pelanggan yang kamu buat otomatis jadi &quot;Akun milik pelanggan&quot; begitu ia login sendiri.
        </p>
      </PopoverContent>
    </Popover>
  );
}

function OwnershipChip({ scope }: { scope?: string }) {
  if (!scope) return null;
  const owned = scope === "tenant";
  return (
    <div className="flex flex-col items-center gap-1 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold",
          owned
            ? "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-200"
            : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200",
        )}
      >
        {owned ? <UserCheck className="h-3 w-3" /> : <Store className="h-3 w-3" />}
        {owned ? "Akun milik pelanggan" : "Dikelola bisnismu"}
      </span>
      <span className="text-center text-slate-500 dark:text-slate-400">
        {owned ? "Kamu hanya bisa ubah nama panggilan & catatan." : "Belum punya akun Bookinaja — data bisa kamu ubah penuh."}{" "}
        <OwnershipInfo />
      </span>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        highlight
          ? "border-[color:rgba(59,130,246,0.25)] bg-[var(--bookinaja-50)] dark:bg-[color:rgba(59,130,246,0.12)]"
          : "border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]",
      )}
    >
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-950 dark:text-white">{value}</p>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 py-2.5 text-sm">
      <Icon className="h-4 w-4 shrink-0 text-slate-400" />
      <span className="flex-1 text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-right font-medium text-slate-900 dark:text-white">{value}</span>
    </div>
  );
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [stamp, setStamp] = useState<StampInfo | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  // Member harga khusus (fitur Pro). null = tak tersedia (403) → kartu disembunyikan.
  const [member, setMember] = useState<boolean | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formCustomer, setFormCustomer] = useState<EditableCustomer | null>(null);

  const fetchCustomers = async () => {
    try {
      const res = await api.get("/customers");
      setCustomers(res.data || []);
    } catch {
      toast.error("Gagal memuat data pelanggan");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCustomers();
  }, []);

  const fetchDetail = async (id: string) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setMember(null);
    setStamp(null);
    api
      .get(`/admin/members/${id}`)
      .then((r) => setMember(!!r.data?.is_member))
      .catch(() => setMember(null));
    api
      .get(`/admin/memberships/customer/${id}`)
      .then((r) => {
        const j = r.data || {};
        const gi = (v: unknown) => Math.round(Number(v) || 0);
        setStamp({
          isMember: !!j.membership,
          programActive: j.program?.status === "active",
          threshold: gi(j.program?.threshold),
          progress: gi(j.wallet?.current_cycle_progress),
          rewardAvailable: gi(j.wallet?.reward_credits_available),
        });
      })
      .catch(() => setStamp(null));
    try {
      const [d, h] = await Promise.all([api.get(`/customers/${id}`), api.get(`/customers/${id}/history?limit=8`)]);
      setDetail(d.data);
      setHistory(h.data?.items || []);
    } catch {
      toast.error("Gagal memuat detail pelanggan");
      setSelectedId(null);
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const toggleMember = async (id: string, next: boolean) => {
    setMemberBusy(true);
    try {
      if (next) await api.post("/admin/members", { customer_id: id });
      else await api.delete(`/admin/members/${id}`);
      setMember(next);
      toast.success(next ? "Ditandai sebagai member." : "Status member dilepas.");
    } catch {
      toast.error("Gagal memperbarui status member");
    } finally {
      setMemberBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      [c.name, c.phone, c.email, c.global_name].some((v) => (v || "").toLowerCase().includes(q)),
    );
  }, [customers, query]);

  const d = detail;
  const avg = d && d.total_visits > 0 ? d.total_spent / d.total_visits : null;
  const hasPhone = !!d?.phone?.trim() && d.phone.trim() !== "-";

  return (
    <div className="mx-auto max-w-5xl space-y-3 px-3 pb-20 pt-3 md:px-4 md:pt-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">Pelanggan</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {loading ? "Memuat…" : `${customers.length} pelanggan tersimpan`}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:max-w-md">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama / nomor…"
              className="h-10 rounded-lg pl-10 text-sm"
            />
          </div>
          <Button
            className="h-10 shrink-0 rounded-lg"
            onClick={() => {
              setFormCustomer(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Tambah
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-2.5 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[72px] rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-16 text-center dark:border-white/10">
          {query.trim() ? <Search className="h-8 w-8 text-slate-300" /> : <Users className="h-8 w-8 text-slate-300" />}
          <p className="mt-3 font-semibold text-slate-900 dark:text-white">
            {query.trim() ? "Tidak ada hasil" : "Belum ada pelanggan"}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {query.trim() ? "Coba kata kunci lain." : "Pelanggan muncul setelah ada transaksi, atau tambahkan manual."}
          </p>
        </div>
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void fetchDetail(c.id)}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-[var(--bookinaja-300)] hover:shadow-sm dark:border-white/10 dark:bg-[#0f0f17]"
            >
              <Avatar name={c.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-950 dark:text-white">{c.name}</p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {c.total_visits} kunjungan · {c.phone}
                </p>
              </div>
              <span className="shrink-0 text-xs text-slate-400">{c.last_visit ? relative(c.last_visit) : ""}</span>
            </button>
          ))}
        </div>
      )}

      <Dialog
        open={!!selectedId}
        onOpenChange={(o) => {
          if (!o) {
            setSelectedId(null);
            setDetail(null);
          }
        }}
      >
        <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-5">
          <VisuallyHidden.Root>
            <DialogHeader>
              <DialogTitle>Profil pelanggan</DialogTitle>
              <DialogDescription>Profil pelanggan dan riwayat transaksi di bisnis ini.</DialogDescription>
            </DialogHeader>
          </VisuallyHidden.Root>

          {loadingDetail || !d ? (
            <div className="flex h-72 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--bookinaja-600)]" />
            </div>
          ) : (
            <div className="space-y-3">
              {/* Header */}
              <div className="relative flex flex-col items-center rounded-2xl border border-slate-200 p-4 text-center dark:border-white/10">
                <Button
                  size="sm"
                  variant="ghost"
                  className="absolute right-2 top-2 h-8 px-2"
                  onClick={() => {
                    setFormCustomer(d as EditableCustomer);
                    setFormOpen(true);
                  }}
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                </Button>
                <Avatar name={d.name} size="lg" />
                <p className="mt-2 text-lg font-bold text-slate-950 dark:text-white">{d.name || "Pelanggan"}</p>
                {d.global_name ? (
                  <p className="text-xs text-slate-500">Nama di akun Bookinaja: {d.global_name}</p>
                ) : null}
                <p className="text-sm text-slate-500 dark:text-slate-400">{d.phone}</p>
                <div className="mt-2">
                  <OwnershipChip scope={d.name_scope} />
                </div>
              </div>

              {/* KPI 2×2 */}
              <div className="grid grid-cols-2 gap-2.5">
                <Stat label="Kunjungan" value={String(d.total_visits || 0)} />
                <Stat label="Total belanja" value={shortRp(d.total_spent || 0)} />
                <Stat label="Rata-rata" value={avg == null ? "—" : shortRp(avg)} />
                <Stat
                  label="Reward siap"
                  value={String(stamp?.rewardAvailable ?? 0)}
                  highlight={(stamp?.rewardAvailable ?? 0) > 0}
                />
              </div>

              {hasPhone ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <Button asChild className="h-11 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
                    <a href={waLink(d.phone)} target="_blank" rel="noreferrer">
                      <MessageCircle className="mr-2 h-4 w-4" /> WhatsApp
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="h-11 rounded-xl">
                    <a href={`tel:${d.phone.replace(/[^\d+]/g, "")}`}>
                      <Phone className="mr-2 h-4 w-4" /> Telepon
                    </a>
                  </Button>
                </div>
              ) : null}

              {member !== null ? (
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Member harga khusus</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Dapat harga dari aturan harga ber-audience &quot;member&quot;.
                    </p>
                  </div>
                  <Switch
                    checked={member}
                    disabled={memberBusy}
                    onCheckedChange={(v) => {
                      if (v !== member && selectedId) void toggleMember(selectedId, v);
                    }}
                  />
                </div>
              ) : null}

              {stamp?.isMember ? (
                <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <Stamp className="h-4 w-4 text-[var(--bookinaja-600)]" />
                    <p className="flex-1 text-sm font-semibold text-slate-900 dark:text-white">Kartu Stempel</p>
                    {stamp.rewardAvailable > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bookinaja-50)] px-2 py-0.5 text-xs font-bold text-[var(--bookinaja-700)]">
                        <Gift className="h-3 w-3" /> {stamp.rewardAvailable} reward
                      </span>
                    ) : null}
                  </div>
                  {stamp.threshold > 0 ? (
                    <>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {Array.from({ length: stamp.threshold }).map((_, i) => (
                          <span
                            key={i}
                            className={cn(
                              "h-6 w-6 rounded-full border",
                              i < stamp.progress
                                ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)]"
                                : "border-slate-300 dark:border-white/20",
                            )}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        {stamp.progress} / {stamp.threshold} stempel siklus berjalan
                      </p>
                    </>
                  ) : null}
                  {!stamp.programActive ? <p className="mt-1 text-xs text-amber-600">Program sedang nonaktif</p> : null}
                </div>
              ) : null}

              {/* Info */}
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 px-3.5 dark:divide-white/5 dark:border-white/10">
                {d.created_at ? <InfoRow icon={CalendarCheck} label="Pelanggan sejak" value={relative(d.created_at)} /> : null}
                <InfoRow icon={History} label="Kunjungan terakhir" value={relative(d.last_visit)} />
                {d.registration_source ? (
                  <InfoRow icon={Info} label="Sumber" value={sourceLabel(d.registration_source)} />
                ) : null}
                {d.city || d.province ? (
                  <InfoRow icon={MapPin} label="Domisili" value={[d.city, d.province].filter(Boolean).join(", ")} />
                ) : null}
                {d.email ? <InfoRow icon={Mail} label="Email" value={d.email} /> : null}
              </div>

              {/* Catatan */}
              <button
                type="button"
                onClick={() => {
                  setFormCustomer(d as EditableCustomer);
                  setFormOpen(true);
                }}
                className="w-full rounded-2xl border border-slate-200 p-3.5 text-left hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
              >
                <p className="text-xs font-semibold text-slate-400">Catatan</p>
                <p className={cn("mt-1 text-sm", d.notes ? "text-slate-800 dark:text-slate-100" : "text-slate-400")}>
                  {d.notes || "Tambah catatan (preferensi, alergi, dll.)"}
                </p>
              </button>

              {/* Riwayat */}
              <div>
                <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Transaksi terakhir</p>
                {history.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500 dark:border-white/10">
                    Belum ada transaksi.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
                    {history.map((h) => (
                      <div key={h.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-slate-900 dark:text-white">{h.resource || "-"}</p>
                          <p className="text-xs text-slate-500">{relative(h.date)}</p>
                        </div>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {rupiah(h.grand_total ?? h.total_spent)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <CustomerFormDialog
        open={formOpen}
        customer={formCustomer}
        onOpenChange={setFormOpen}
        onSaved={(saved) => {
          void fetchCustomers();
          if (selectedId && saved?.id === selectedId) void fetchDetail(selectedId);
        }}
      />
    </div>
  );
}
