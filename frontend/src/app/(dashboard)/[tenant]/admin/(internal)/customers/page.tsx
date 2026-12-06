"use client";

// Pelanggan (CRM) - paritas mobile customers.dart + customer_detail.dart:
// daftar ringkas (nama · kunjungan · WA) → detail: header + status data,
// KPI 2×2 (kunjungan, belanja, rata-rata, reward), WA/Telepon, member harga
// khusus, kartu stempel, info, catatan, riwayat. Tanpa tier/poin (dipensiunkan).
import { useCallback, useEffect, useRef, useState } from "react";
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
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { hasPermission } from "@/lib/admin-access";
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
  counter: number; // stempel mentah (kumulatif) - utk "Atur stempel"
  rewardLabel: string;
  rewardValue: number; // potongan maks saat tebus (0 = manual)
  rewardReserved: number; // terpasang di booking/order belum selesai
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

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return desktop;
}

function SummaryTile({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0f0f17]">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[color:rgba(59,130,246,0.12)] dark:text-[var(--bookinaja-200)]">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
        <p className="text-lg font-bold leading-tight text-slate-950 tabular-nums dark:text-white">{value}</p>
      </div>
    </div>
  );
}

function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--bookinaja-500)] to-[var(--bookinaja-700)] font-bold text-white",
        size === "lg" ? "h-14 w-14 text-xl" : size === "sm" ? "h-9 w-9 text-sm" : "h-11 w-11 text-base",
      )}
    >
      {(name || "?").trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

/** Penjelasan kepemilikan data pelanggan (tap/klik - ramah layar sentuh). */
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
    <div className="flex flex-col items-start gap-1.5 text-xs">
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
      <span className="text-slate-500 dark:text-slate-400">
        {owned ? "Kamu hanya bisa ubah nama panggilan & catatan." : "Belum punya akun Bookinaja, data bisa kamu ubah penuh."}{" "}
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
  // Manfaat member yang AKTIF di tenant (kartu Member hanya sebut yang berlaku).
  const [memberMeta, setMemberMeta] = useState<{ since?: string; priceRules: number; stampOnly: boolean }>({
    priceRules: 0,
    stampOnly: false,
  });
  const [memberBusy, setMemberBusy] = useState(false);
  const { user } = useAdminSession();
  const canSetStamps = hasPermission(user, ["settings.content"]);
  const [stampEdit, setStampEdit] = useState<string | null>(null);
  // Muat pertama kartu Member (member + stempel paralel) → satu skeleton, bukan
  // kartu yang muncul bertahap (paritas mobile _memberPending).
  const [memberLoading, setMemberLoading] = useState(false);
  // Riwayat stempel (ledger) - paritas _StampHistorySheet mobile.
  type HistRow = {
    id: string;
    delta: number;
    reason: string;
    actor?: string;
    actor_name: string;
    balance_after: number;
    created_at: string;
    ref_label?: string;
    reward_value?: number;
  };
  const [histOpen, setHistOpen] = useState(false);
  const [histClaims, setHistClaims] = useState(false);
  const [hist, setHist] = useState<HistRow[] | null>(null);
  const openHistory = (id: string) => {
    setHist(null);
    setHistClaims(false);
    setHistOpen(true);
    api
      .get(`/admin/loyalty/customer/history?customer_id=${id}&limit=100`)
      .then((r) => setHist(r.data?.items || []))
      .catch(() => setHist([]));
  };
  const [formOpen, setFormOpen] = useState(false);
  const [formCustomer, setFormCustomer] = useState<EditableCustomer | null>(null);

  // Halaman 50 per muat + cari di server; muat lanjutan saat scroll mendekati
  // akhir daftar (infinite scroll). Ringkasan dari server (seluruh pelanggan).
  const PAGE = 50;
  const [total, setTotal] = useState(0);
  const [serverSummary, setServerSummary] = useState({ total: 0, active: 0, spent: 0 });
  const [loadingMore, setLoadingMore] = useState(false);
  const reqSeq = useRef(0);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const fetchPage = useCallback(
    async (offset: number) => {
      const seq = ++reqSeq.current;
      if (offset > 0) setLoadingMore(true);
      try {
        const res = await api.get("/customers", { params: { limit: PAGE, offset, q: query.trim() } });
        if (seq !== reqSeq.current) return;
        const items = (res.data?.items || []) as CustomerRow[];
        setCustomers((cur) => (offset === 0 ? items : [...cur, ...items]));
        setTotal(Number(res.data?.total || 0));
        const sm = res.data?.summary || {};
        setServerSummary({
          total: Number(sm.total || 0),
          active: Number(sm.active_30d || 0),
          spent: Number(sm.total_spent || 0),
        });
      } catch {
        if (seq === reqSeq.current) toast.error("Gagal memuat data pelanggan");
      } finally {
        if (seq === reqSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [query],
  );
  const fetchCustomers = useCallback(() => fetchPage(0), [fetchPage]);

  useEffect(() => {
    const t = window.setTimeout(() => void fetchPage(0), query.trim() ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [fetchPage, query]);

  const hasMore = customers.length < total;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMore) void fetchPage(customers.length);
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadingMore, customers.length, fetchPage]);

  // Kartu stempel (Program Loyalti terpadu) - paritas _stampCard mobile.
  const loadStamp = (id: string) =>
    api
      .get(`/admin/loyalty/customer?customer_id=${id}`)
      .then((r) => {
        const c = r.data?.card;
        if (!c || c.kind !== "stamp") return setStamp(null);
        const counter = Math.round(Number(r.data?.counter) || 0);
        const target = Math.round(Number(c.progress?.target) || 10);
        setStamp({
          isMember: true,
          programActive: true,
          threshold: target,
          progress: counter % target,
          // Hadiah bebas = total − yg terpasang di booking/order belum selesai.
          rewardAvailable: Math.max(0, Math.floor(counter / target) - (Number(c.reward_reserved) || 0)),
          rewardReserved: Number(c.reward_reserved) || 0,
          counter,
          rewardLabel: String(c.reward_label || ""),
          rewardValue: Math.round(Number(c.reward_value) || 0),
        });
      })
      .catch(() => setStamp(null));

  const saveStamps = async (id: string, raw: string) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) return toast.error("Isi angka 0 atau lebih");
    try {
      await api.post("/admin/loyalty/cards/set", { customer_id: id, count: n });
      toast.success(`Stempel diatur jadi ${n}`);
      setStampEdit(null);
      loadStamp(id);
    } catch {
      toast.error("Gagal mengatur stempel");
    }
  };

  const fetchDetail = async (id: string) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setMember(null);
    setStamp(null);
    setMemberLoading(true);
    const memberReq = api
      .get(`/admin/members/${id}`)
      .then((r) => {
        setMember(!!r.data?.is_member);
        setMemberMeta({
          since: r.data?.since || undefined,
          priceRules: Number(r.data?.member_price_rules) || 0,
          stampOnly: !!r.data?.stamp_members_only,
        });
      })
      .catch(() => setMember(null));
    setStampEdit(null);
    void Promise.allSettled([memberReq, loadStamp(id)]).then(() => setMemberLoading(false));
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
      setMemberMeta((m) => ({ ...m, since: next ? new Date().toISOString() : undefined }));
      toast.success(next ? "Ditandai sebagai member." : "Status member dicabut.");
    } catch {
      toast.error("Gagal memperbarui status member");
    } finally {
      setMemberBusy(false);
    }
  };

  const filtered = customers;

  const d = detail;
  const avg = d && d.total_visits > 0 ? d.total_spent / d.total_visits : null;
  const hasPhone = !!d?.phone?.trim() && d.phone.trim() !== "-";
  const isDesktop = useIsDesktop();

  // Deep link ?id= (mis. dari daftar pemegang kartu) → buka profil itu.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) void fetchDetail(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Desktop: panel profil selalu tampil → pilih pelanggan pertama otomatis.
  useEffect(() => {
    if (isDesktop && !selectedId && filtered.length > 0) void fetchDetail(filtered[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop, filtered]);

  const summary = serverSummary;

  const openEdit = () => {
    if (!d) return;
    setFormCustomer(d as EditableCustomer);
    setFormOpen(true);
  };

  const detailBody =
    loadingDetail || !d ? (
      <div className="flex h-72 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--bookinaja-600)]" />
      </div>
    ) : (
      <div className="space-y-3">
        {/* Header */}
        <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
          <div className="flex items-start gap-3">
            <Avatar name={d.name} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold leading-tight text-slate-950 dark:text-white">
                {d.name || "Pelanggan"}
              </p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{d.phone}</p>
              {d.global_name ? (
                <p className="mt-0.5 truncate text-xs text-slate-500">Nama di akun: {d.global_name}</p>
              ) : null}
            </div>
            <Button size="sm" variant="outline" className="h-8 shrink-0 rounded-lg px-2.5" onClick={openEdit}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
            </Button>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-white/5">
            <OwnershipChip scope={d.name_scope} />
          </div>
        </div>

        {/* KPI 2×2 */}
        <div className="grid grid-cols-2 gap-2.5">
          <Stat label="Kunjungan" value={String(d.total_visits || 0)} />
          <Stat label="Total belanja" value={shortRp(d.total_spent || 0)} />
          <Stat label="Rata-rata" value={avg == null ? "-" : shortRp(avg)} />
          <Stat
            label="Reward siap"
            value={String(stamp?.rewardAvailable ?? 0)}
            highlight={(stamp?.rewardAvailable ?? 0) > 0}
          />
        </div>

        {hasPhone ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button asChild className="h-10 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
              <a href={waLink(d.phone)} target="_blank" rel="noreferrer">
                <MessageCircle className="mr-2 h-4 w-4" /> WhatsApp
              </a>
            </Button>
            <Button asChild variant="outline" className="h-10 rounded-xl">
              <a href={`tel:${d.phone.replace(/[^\d+]/g, "")}`}>
                <Phone className="mr-2 h-4 w-4" /> Telepon
              </a>
            </Button>
          </div>
        ) : null}

        {memberLoading ? (
          <div className="space-y-2.5 rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ) : (() => {
          const showMember = member !== null;
          const benefits = [
            memberMeta.stampOnly && "Kumpulkan stempel (Kartu Stempel khusus member)",
            memberMeta.priceRules > 0 && `Dapat harga member (${memberMeta.priceRules} aturan harga)`,
          ].filter(Boolean) as string[];
          const locked = memberMeta.stampOnly && !member;
          const stampBlock =
            stamp && (!locked || stamp.counter > 0) ? (
              <div className="flex items-center gap-3">
                <Stamp className="h-4 w-4 shrink-0 text-[var(--bookinaja-600)]" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Kartu stempel</p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-[var(--bookinaja-600)]"
                      style={{ width: `${(stamp.progress / Math.max(1, stamp.threshold)) * 100}%` }}
                    />
                  </div>
                  <p className={cn("mt-1 text-xs", stamp.rewardAvailable > 0 ? "font-semibold text-emerald-600" : "text-slate-500")}>
                    {stamp.progress} / {stamp.threshold} stempel
                    {stamp.rewardAvailable > 0 ? ` · ${stamp.rewardAvailable} hadiah siap` : ""}
                    {stamp.rewardReserved > 0 ? ` · ${stamp.rewardReserved} dipakai booking belum selesai` : ""}
                  </p>
                </div>
                {selectedId ? (
                  <Button size="sm" variant="ghost" onClick={() => openHistory(selectedId)}>
                    Riwayat
                  </Button>
                ) : null}
                {canSetStamps && selectedId && stampEdit === null ? (
                  <Button size="sm" variant="ghost" onClick={() => setStampEdit(String(stamp.counter))}>
                    Atur
                  </Button>
                ) : null}
              </div>
            ) : stamp && locked ? (
              <p className="flex items-center gap-2 text-xs text-slate-500">
                <Stamp className="h-4 w-4 text-slate-400" /> Khusus member, stempel belum terkumpul.
              </p>
            ) : null;
          const rewardBox =
            stamp && stamp.rewardLabel && (!locked || stamp.counter > 0) ? (
              <div
                className={cn(
                  "mt-2.5 flex items-start gap-2.5 rounded-xl p-3",
                  stamp.rewardAvailable > 0 ? "bg-emerald-50 dark:bg-emerald-500/10" : "bg-slate-50 dark:bg-white/5",
                )}
              >
                <Gift className={cn("mt-0.5 h-4 w-4 shrink-0", stamp.rewardAvailable > 0 ? "text-emerald-600" : "text-slate-400")} />
                <div className="min-w-0 text-xs">
                  <p className={cn("text-sm font-semibold", stamp.rewardAvailable > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-slate-900 dark:text-white")}>
                    {stamp.rewardAvailable > 0
                      ? `${stamp.rewardAvailable}× ${stamp.rewardLabel} siap ditebus`
                      : `Hadiah: ${stamp.rewardLabel}`}
                  </p>
                  <p className="mt-0.5 leading-relaxed text-slate-500">
                    {stamp.rewardAvailable > 0
                      ? `${stamp.rewardValue > 0 ? `Potongan maks ${rupiah(stamp.rewardValue)}` : "Diberikan manual"}. Tebus saat buat booking (pilih pelanggan ini → centang "Tebus hadiah") atau lewat Scan kartu.`
                      : `Tiap ${stamp.threshold} stempel · ${stamp.rewardValue > 0 ? `potongan maks ${rupiah(stamp.rewardValue)}` : "diberikan manual"}.`}
                  </p>
                </div>
              </div>
            ) : null;
          const stampEditor =
            stamp && canSetStamps && selectedId && stampEdit !== null ? (
              <div className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
                <div className="flex items-center gap-2">
                  <Input
                    autoFocus
                    inputMode="numeric"
                    value={stampEdit}
                    onChange={(e) => setStampEdit(e.target.value.replace(/[^0-9]/g, ""))}
                    className="h-9 w-24 text-center"
                  />
                  <span className="text-xs text-slate-500">stempel</span>
                  <Button size="sm" className="ml-auto" onClick={() => void saveStamps(selectedId, stampEdit)}>
                    Simpan
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setStampEdit(null)}>
                    Batal
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Isi jumlah stempel sekarang (catatan lama/koreksi). {stamp.threshold} stempel = 1 hadiah siap ditebus.
                </p>
              </div>
            ) : null;
          if (!showMember) {
            return stamp ? (
              <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
                {stampBlock}
                {rewardBox}
                {stampEditor}
              </div>
            ) : null;
          }
          return (
            <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
              <div className="flex items-center gap-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Member</p>
                <Popover>
                  <PopoverTrigger asChild>
                    <button type="button" aria-label="Apa ini?" className="rounded-full p-0.5 text-slate-400 hover:text-slate-600">
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 space-y-2.5 text-xs leading-relaxed">
                    <p>
                      Penanda bahwa pelanggan sudah daftar jadi member di tempatmu (mis. lewat formulir atau bayar
                      pendaftaran). Kamu yang menandai, pelanggan tidak bisa menandai sendiri.
                    </p>
                    <p>
                      <b>Kartu stempel khusus member</b>: bila di Program Loyalti kamu nyalakan &quot;Hanya member
                      terdaftar&quot;, cuma member yang dapat stempel.
                    </p>
                    <p>
                      <b>Harga member</b>: aturan harga dengan sasaran &quot;Member&quot; otomatis berlaku untuk member.
                    </p>
                    <p>
                      <b>Kalau dicabut</b>: stempel yang sudah terkumpul tetap ada, tapi harga member &amp; stempel
                      khusus member tidak berlaku lagi.
                    </p>
                  </PopoverContent>
                </Popover>
                <div className="ml-auto flex items-center gap-1">
                  {member ? (
                    <>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        Terdaftar
                      </span>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-slate-500" disabled={memberBusy}>
                            ⋯
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-64 space-y-2 text-xs">
                          <p className="font-semibold text-slate-900 dark:text-white">Cabut member?</p>
                          <p className="text-slate-500">
                            Stempel yang sudah terkumpul tetap ada, tapi harga member tidak berlaku lagi
                            {memberMeta.stampOnly ? " dan booking berikutnya tidak menambah stempel" : ""}.
                          </p>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="w-full"
                            onClick={() => selectedId && void toggleMember(selectedId, false)}
                          >
                            Cabut member
                          </Button>
                        </PopoverContent>
                      </Popover>
                    </>
                  ) : (
                    <Button size="sm" disabled={memberBusy} onClick={() => selectedId && void toggleMember(selectedId, true)}>
                      Jadikan member
                    </Button>
                  )}
                </div>
              </div>
              {member ? (
                <p className="mt-0.5 text-xs text-slate-500">
                  {memberMeta.since
                    ? `Terdaftar sejak ${new Date(memberMeta.since).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`
                    : "Terdaftar sebagai member"}
                </p>
              ) : (
                <div className="mt-1 text-xs text-slate-500">
                  <p>{benefits.length
                      ? "Belum terdaftar. Kalau jadi member:"
                      : "Belum terdaftar. Tandai bila pelanggan sudah daftar member di tempatmu."}</p>
                  <ul className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                    {benefits.map((b) => (
                      <li key={b}>• {b}</li>
                    ))}
                  </ul>
                </div>
              )}
              {stampBlock ? (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-white/5">
                  {stampBlock}
                  {rewardBox}
                </div>
              ) : null}
              {stampEditor}
            </div>
          );
        })()}

        <Dialog open={histOpen} onOpenChange={setHistOpen}>
          <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Riwayat stempel</DialogTitle>
              <DialogDescription>
                Saldo = total stempel setelah perubahan. Tiap {stamp?.threshold || 10} stempel = 1 hadiah.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-white/5">
              {[
                ["Semua", false],
                ["Klaim hadiah", true],
              ].map(([label, v]) => (
                <button
                  key={String(label)}
                  type="button"
                  onClick={() => setHistClaims(v as boolean)}
                  className={cn(
                    "rounded-md py-1.5 text-xs font-semibold transition",
                    histClaims === v ? "bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-white" : "text-slate-500",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-white/5">
              {hist === null ? (
                <div className="space-y-2 py-2">
                  {[0, 1, 2].map((i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : hist.filter((e) => !histClaims || e.reason === "redeem_reward").length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  {histClaims ? "Belum pernah klaim hadiah" : "Belum ada riwayat stempel"}
                </p>
              ) : (
                hist.filter((e) => !histClaims || e.reason === "redeem_reward").map((e) => {
                  const title: Record<string, string> = {
                    earn_booking: "Booking selesai",
                    earn_sale: "Transaksi selesai",
                    earn_manual: "Tambah dari scan kasir",
                    redeem_reward: "Tebus hadiah",
                    adjust_manual: "Diatur manual",
                    reverse: "Dibatalkan (booking/transaksi batal)",
                  };
                  const by = e.actor_name || (e.actor === "system" ? "Otomatis" : "");
                  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
                  return (
                    <div key={e.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                          {e.reason === "redeem_reward" ? <Gift className="h-3.5 w-3.5 text-[var(--bookinaja-600)]" /> : null}
                          {title[e.reason] || e.reason}
                        </p>
                        {e.ref_label || (e.reward_value ?? 0) > 0 ? (
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {[e.ref_label, (e.reward_value ?? 0) > 0 ? `potongan ${rupiah(e.reward_value)}` : ""]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                        <p className="text-[11px] text-slate-500">
                          {new Date(e.created_at).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {by ? ` · ${by}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={cn("text-sm font-bold", e.delta > 0 ? "text-emerald-600" : "text-rose-600")}>
                          {e.delta > 0 ? "+" : "−"}
                          {n(Math.abs(e.delta))}
                        </p>
                        <p className="text-[11px] text-slate-500">saldo {n(e.balance_after)}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </DialogContent>
        </Dialog>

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
          onClick={openEdit}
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
    );

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-3 pb-20 pt-3 md:px-6 md:pt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">Pelanggan</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {loading ? "Memuat…" : `${serverSummary.total} pelanggan tersimpan`}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:max-w-md">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama / nomor…"
              className="h-10 rounded-lg bg-white pl-10 text-sm dark:bg-white/[0.03]"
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

      {!loading && serverSummary.total > 0 ? (
        <div className="hidden grid-cols-3 gap-3 sm:grid">
          <SummaryTile icon={Users} label="Total pelanggan" value={String(serverSummary.total)} />
          <SummaryTile icon={History} label="Aktif 30 hari" value={String(summary.active)} />
          <SummaryTile icon={Wallet} label="Total belanja" value={shortRp(summary.spent)} />
        </div>
      ) : null}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-4">
        <div className="min-w-0">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-[64px] rounded-2xl" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center dark:border-white/10 dark:bg-transparent">
              {query.trim() ? <Search className="h-8 w-8 text-slate-300" /> : <Users className="h-8 w-8 text-slate-300" />}
              <p className="mt-3 font-semibold text-slate-900 dark:text-white">
                {query.trim() ? "Tidak ada hasil" : "Belum ada pelanggan"}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {query.trim() ? "Coba kata kunci lain." : "Pelanggan muncul setelah ada transaksi, atau tambahkan manual."}
              </p>
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:dark:border-white/10 sm:dark:bg-[#0f0f17]">
              <div className="hidden grid-cols-[minmax(0,1fr)_96px_120px_110px] gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:grid dark:border-white/5 dark:bg-white/[0.02]">
                <span>Pelanggan</span>
                <span className="text-right">Kunjungan</span>
                <span className="text-right">Total belanja</span>
                <span className="text-right">Terakhir</span>
              </div>
              {filtered.map((c) => {
                const active = selectedId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void fetchDetail(c.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition dark:border-white/10 dark:bg-[#0f0f17]",
                      "sm:grid sm:grid-cols-[minmax(0,1fr)_96px_120px_110px] sm:rounded-none sm:border-0 sm:border-b sm:border-slate-100 sm:bg-transparent sm:px-4 sm:py-2.5 sm:last:border-b-0 sm:dark:border-white/5",
                      "hover:bg-slate-50 dark:hover:bg-white/[0.03]",
                      active && isDesktop && "bg-[var(--bookinaja-50)] hover:bg-[var(--bookinaja-50)] dark:bg-[color:rgba(59,130,246,0.12)]",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={c.name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-950 dark:text-white">{c.name}</p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          <span className="sm:hidden">{c.total_visits} kunjungan · </span>
                          {c.phone}
                        </p>
                      </div>
                    </div>
                    <span className="hidden text-right text-sm tabular-nums text-slate-700 sm:block dark:text-slate-200">
                      {c.total_visits}
                    </span>
                    <span className="hidden text-right text-sm font-medium tabular-nums text-slate-900 sm:block dark:text-white">
                      {c.total_spent ? shortRp(c.total_spent) : "-"}
                    </span>
                    <span className="shrink-0 text-right text-xs text-slate-400">
                      {c.last_visit ? relative(c.last_visit) : <span className="hidden sm:inline">-</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {!loading && hasMore ? (
            <div ref={sentinelRef} className="py-4 text-center text-xs text-slate-400">
              {loadingMore ? "Memuat…" : `Menampilkan ${customers.length} dari ${total}`}
            </div>
          ) : null}
        </div>

        {isDesktop ? (
          <aside className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
            {selectedId ? (
              detailBody
            ) : (
              <div className="flex h-72 flex-col items-center justify-center text-center text-sm text-slate-500">
                <Users className="mb-2 h-8 w-8 text-slate-300" />
                Pilih pelanggan untuk melihat profilnya.
              </div>
            )}
          </aside>
        ) : null}
      </div>

      <Dialog
        open={!isDesktop && !!selectedId}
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
          {detailBody}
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
