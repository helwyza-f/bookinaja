"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, ExternalLink, Link2, Loader2, Search, Star } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Place = {
  place_id: string;
  name: string;
  address: string;
  rating: number;
  rating_count: number;
  maps_url: string;
  distance_m: number;
  lat: number;
  lng: number;
};
type Status = { enabled: boolean; place_id: string; name: string; address: string };

const errMsg = (e: unknown, fb: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fb;

/**
 * Sambungan opsional ke profil Google Bisnis. Alur: sistem menebak dari nama
 * bisnis + pin ("Apakah ini bisnis kamu?") → 1 klik sambung. Fallback: cari
 * manual / tempel link / belum punya. Tanpa sambungan semua tetap jalan (pin).
 */
// Pin dianggap "beda" dari lokasi Google bila lebih jauh dari ini.
const PIN_FAR_M = 200;

export function GooglePlaceCard({ hasPin, onLocationChanged }: { hasPin: boolean; onLocationChanged?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [mode, setMode] = useState<"guess" | "search" | "link" | "none">("guess");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  // Kandidat dipilih tapi pin tenant jauh dari lokasi Google → tanya sekali.
  const [confirmMove, setConfirmMove] = useState<Place | null>(null);

  const search = useCallback(async (query?: string) => {
    setBusy(true);
    try {
      const res = await api.get("/admin/google-place/search", { params: query ? { q: query } : {} });
      setPlaces(res.data?.places ?? []);
    } catch (e) {
      setPlaces([]);
      if (query) toast.error(errMsg(e, "Pencarian gagal"));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    api
      .get("/admin/google-place")
      .then((res) => {
        const st = res.data as Status;
        setStatus(st);
        if (st.enabled && !st.place_id && hasPin) void search();
      })
      .catch(() => setStatus(null));
  }, [hasPin, search]);

  const resolveLink = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const res = await api.post("/admin/google-place/resolve", { url: q.trim() });
      setPlaces(res.data?.places ?? []);
    } catch (e) {
      setPlaces([]);
      toast.error(errMsg(e, "Link tidak bisa dibaca"));
    } finally {
      setBusy(false);
    }
  };

  // Belum ada pin → lokasi & alamat ikut diisi dari Google tanpa ditanya.
  // Pin ada tapi jauh → tanya. Pin dekat → pin tenant dipertahankan.
  const choose = (p: Place) => {
    if (!hasPin) void save(p, true);
    else if (p.distance_m > PIN_FAR_M) setConfirmMove(p);
    else void save(p, false);
  };

  const save = async (p: Place | null, useLocation = false) => {
    setBusy(true);
    try {
      await api.put(
        "/admin/google-place",
        p
          ? { place_id: p.place_id, name: p.name, address: p.address, use_location: useLocation, lat: p.lat, lng: p.lng }
          : { place_id: "" },
      );
      setConfirmMove(null);
      setStatus((s) => s && { ...s, place_id: p?.place_id ?? "", name: p?.name ?? "", address: p?.address ?? "" });
      setPlaces(null);
      setMode("guess");
      setQ("");
      toast.success(p ? (useLocation ? "Tersambung ke Google · titik lokasi ikut diperbarui" : "Tersambung ke Google") : "Sambungan Google diputus");
      if (useLocation) onLocationChanged?.();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };

  if (!status || !status.enabled) return null;

  // Sudah tersambung → satu baris status.
  if (status.place_id) {
    return (
      <div className="rounded-2xl border bg-card p-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Terhubung ke Google: {status.name}</p>
            <p className="text-xs text-muted-foreground">
              Peta & &quot;Buka di Maps&quot; mengarah ke profil Google kamu. Minta ulasan dari booking yang selesai, atau salin link-nya.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <a href={`https://www.google.com/maps/place/?q=place_id:${status.place_id}`} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-1 h-3.5 w-3.5" /> Lihat
                </a>
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(`https://search.google.com/local/writereview?placeid=${status.place_id}`)
                    .then(() => toast.success("Link ulasan disalin — tempel di WA, IG bio, atau struk"))
                    .catch(() => toast.error("Gagal menyalin"))
                }
              >
                <Copy className="mr-1 h-3.5 w-3.5" /> Salin link ulasan
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => { setStatus({ ...status, place_id: "" }); setMode("search"); setPlaces(null); }}>
                Ganti
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
                Putuskan
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4">
      <div>
        <p className="text-sm font-semibold">Punya profil Google Bisnis? (opsional)</p>
        <p className="text-xs text-muted-foreground">
          Sambungkan supaya pelanggan bisa lihat rating dan langsung kasih ulasan di Google.
        </p>
      </div>

      {mode === "none" ? (
        <p className="text-xs text-muted-foreground">
          Tidak apa-apa, peta tetap memakai titik lokasimu.{" "}
          <a className="font-medium text-primary underline" href="https://www.google.com/business/" target="_blank" rel="noreferrer">
            Daftar Google Bisnis gratis
          </a>{" "}
          lalu kembali ke sini.{" "}
          <button type="button" className="underline" onClick={() => setMode("search")}>Cari lagi</button>
        </p>
      ) : (
        <>
          {!hasPin && (
            <p className="text-xs text-muted-foreground">
              Cari nama bisnismu di Google — titik lokasi & alamat ikut terisi otomatis.
            </p>
          )}
          {(mode === "search" || mode === "link" || (mode === "guess" && !hasPin)) && (
            <div className="flex gap-2">
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={mode === "link" ? "Tempel link Google Maps / profil bisnis" : "Nama bisnis di Google, mis. Whitebox Studio Palembang"}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (mode === "link") void resolveLink();
                    else void search(q.trim());
                  }
                }}
              />
              <Button type="button" disabled={busy || !q.trim()} onClick={() => (mode === "link" ? void resolveLink() : void search(q.trim()))}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "link" ? <Link2 className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
          )}

          {busy && !places && <p className="text-xs text-muted-foreground">Mencari di Google…</p>}

          {confirmMove && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-500/40 dark:bg-amber-500/10">
              <p>
                Titik lokasimu berjarak ±{confirmMove.distance_m >= 1000 ? `${(confirmMove.distance_m / 1000).toFixed(1)} km` : `${confirmMove.distance_m} m`} dari
                lokasi <b>{confirmMove.name}</b> di Google. Pakai lokasi Google?
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => void save(confirmMove, true)}>
                  Pakai lokasi Google
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(confirmMove, false)}>
                  Tetap titik saya
                </Button>
              </div>
            </div>
          )}

          {!confirmMove && places && places.length > 0 && (
            <div className="space-y-2">
              {mode === "guess" && <p className="text-xs font-medium">Apakah ini bisnis kamu?</p>}
              {places.map((p) => (
                <div key={p.place_id} className="flex items-center gap-3 rounded-xl border p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{p.address}</p>
                    {p.rating > 0 && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {p.rating.toFixed(1)} ({p.rating_count} ulasan)
                      </p>
                    )}
                  </div>
                  <Button size="sm" disabled={busy} onClick={() => choose(p)}>
                    Ya, ini
                  </Button>
                </div>
              ))}
            </div>
          )}
          {places && places.length === 0 && !busy && (
            <p className="text-xs text-muted-foreground">
              {mode === "guess" ? "Kami belum menemukan bisnismu di sekitar titik lokasi." : "Tidak ditemukan."}
            </p>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {mode !== "search" && (
              <button type="button" className="text-primary underline" onClick={() => { setMode("search"); setPlaces(null); }}>
                {mode === "guess" && places?.length ? "Bukan, cari manual" : "Cari manual"}
              </button>
            )}
            {mode !== "link" && (
              <button type="button" className="text-primary underline" onClick={() => { setMode("link"); setPlaces(null); setQ(""); }}>
                Tempel link Google Maps
              </button>
            )}
            <button type="button" className="text-muted-foreground underline" onClick={() => setMode("none")}>
              Belum punya profil Google
            </button>
          </div>
        </>
      )}
    </div>
  );
}
