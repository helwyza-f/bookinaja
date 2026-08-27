"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import { Crosshair, Loader2, MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

type Props = {
  latitude: number | null;
  longitude: number | null;
  /** Dipanggil saat titik berubah; address = hasil reverse-geocode (boleh kosong). */
  onChange: (lat: number, lng: number, address: string) => void;
};

type Suggestion = { label: string; lat: number; lng: number };

const JAKARTA: [number, number] = [-6.175392, 106.827153];
const NOMINATIM_HEADERS = { "Accept-Language": "id" };

/**
 * Map picker interaktif ala Gojek untuk web admin: pin tetap di tengah, geser
 * peta untuk memindah titik. Peta OpenStreetMap via Leaflet (dimuat dinamis di
 * useEffect agar aman SSR). Pencarian & reverse-geocode memakai Nominatim.
 */
export function LocationMapPicker({ latitude, longitude, onChange }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  // Reverse-geocode titik tengah peta → alamat, lalu emit ke parent.
  const emitFromCenter = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const c = map.getCenter();
    setResolving(true);
    let address = "";
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${c.lat}&lon=${c.lng}&accept-language=id`;
      const res = await fetch(url, { headers: NOMINATIM_HEADERS });
      if (res.ok) {
        const body = await res.json();
        address = String(body?.display_name ?? "");
      }
    } catch {
      // Diabaikan — koordinat tetap ke-emit walau alamat gagal.
    } finally {
      setResolving(false);
    }
    onChangeRef.current(c.lat, c.lng, address);
  }, []);

  // Inisialisasi peta (sekali).
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      const L = await import("leaflet");
      if (disposed || !containerRef.current || mapRef.current) return;
      const start: [number, number] =
        latitude != null && longitude != null ? [latitude, longitude] : JAKARTA;
      const map = L.map(containerRef.current, { zoomControl: true }).setView(
        start,
        latitude != null ? 17 : 13,
      );
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      mapRef.current = map;
      map.on("moveend", () => void emitFromCenter());
      cleanup = () => {
        map.off();
        map.remove();
        mapRef.current = null;
      };
    })();
    return () => {
      disposed = true;
      cleanup();
    };
    // Sengaja hanya sekali: perubahan lat/lng eksternal ditangani terpisah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveTo = useCallback((lat: number, lng: number, zoom = 17) => {
    mapRef.current?.setView([lat, lng], zoom);
  }, []);

  const useMyLocation = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        moveTo(pos.coords.latitude, pos.coords.longitude);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }, [moveTo]);

  // Pencarian alamat (debounced) → saran.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=id&limit=6&accept-language=id&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, { headers: NOMINATIM_HEADERS });
        if (res.ok) {
          const list = (await res.json()) as Array<Record<string, unknown>>;
          setSuggestions(
            list
              .map((e) => ({
                label: String(e.display_name ?? ""),
                lat: Number(e.lat),
                lng: Number(e.lon),
              }))
              .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng)),
          );
        }
      } catch {
        // Diabaikan.
      } finally {
        setSearching(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [query]);

  const pickSuggestion = (s: Suggestion) => {
    setSuggestions([]);
    setQuery("");
    moveTo(s.lat, s.lng);
  };

  return (
    <div className="space-y-2">
      {/* Pencarian */}
      <div className="relative">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-950">
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
          ) : (
            <Search className="h-4 w-4 text-slate-400" />
          )}
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari alamat / tempat…"
            className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
        </div>
        {suggestions.length > 0 ? (
          <ul className="absolute z-[500] mt-1 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-950">
            {suggestions.map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => pickSuggestion(s)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="line-clamp-2">{s.label}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Peta + pin tengah + tombol lokasi saya */}
      <div className="relative h-72 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
        <div ref={containerRef} className="h-full w-full" />
        {/* Pin tetap di tengah (offset ke atas separuh tinggi ikon). */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[400] -translate-x-1/2 -translate-y-full">
          <MapPin className="h-9 w-9 fill-[var(--bookinaja-600)] text-[var(--bookinaja-600)] drop-shadow" />
        </div>
        <button
          type="button"
          onClick={useMyLocation}
          className="absolute bottom-3 right-3 z-[400] flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-[var(--bookinaja-600)] shadow-md hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
          aria-label="Lokasi saya"
        >
          {locating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Crosshair className="h-5 w-5" />}
        </button>
      </div>

      <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        {resolving ? <Loader2 className="h-3 w-3 animate-spin" /> : <MapPin className="h-3 w-3" />}
        {latitude != null && longitude != null
          ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)} · geser peta untuk memindah titik`
          : "Geser peta untuk memilih titik lokasi bisnismu"}
      </p>
    </div>
  );
}
