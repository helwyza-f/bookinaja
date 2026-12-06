"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- SDK Google Maps dimuat runtime tanpa @types */

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, Loader2, MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

type Props = {
  latitude: number | null;
  longitude: number | null;
  /** Dipanggil saat titik berubah; address = hasil reverse-geocode (boleh kosong). */
  onChange: (lat: number, lng: number, address: string) => void;
};

type Suggestion = { label: string; lat?: number; lng?: number; prediction?: any };

const JAKARTA: [number, number] = [-6.175392, 106.827153];
const NOMINATIM_HEADERS = { "Accept-Language": "id" };
const GMAPS_KEY = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "").trim();

type GoogleNS = any;
let gmapsPromise: Promise<GoogleNS> | null = null;

/** Muat Maps JavaScript API sekali (dibagi antar-instance). Reject → fallback OSM. */
function loadGoogleMaps(): Promise<GoogleNS> {
  if (typeof window === "undefined" || !GMAPS_KEY) return Promise.reject(new Error("no key"));
  const w = window as any;
  if (w.google?.maps?.Map) return Promise.resolve(w.google);
  if (gmapsPromise) return gmapsPromise;
  gmapsPromise = new Promise<GoogleNS>((resolve, reject) => {
    const cb = "__bkGmapsReady";
    // Key salah / API belum aktif → Google memanggil gm_authFailure.
    w.gm_authFailure = () => reject(new Error("gmaps auth failure"));
    w[cb] = () => (w.google?.maps?.Map ? resolve(w.google) : reject(new Error("gmaps missing")));
    const el = document.createElement("script");
    el.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GMAPS_KEY)}&v=weekly&language=id&region=ID&libraries=places,geocoding&loading=async&callback=${cb}`;
    el.async = true;
    el.onerror = () => reject(new Error("gmaps load error"));
    document.head.appendChild(el);
    setTimeout(() => reject(new Error("gmaps timeout")), 15000);
  }).catch((e) => {
    gmapsPromise = null;
    throw e;
  });
  return gmapsPromise;
}

/** Abstraksi tipis peta: Google Maps atau Leaflet, dipakai seragam di komponen. */
type MapHandle = {
  kind: "google" | "osm";
  getCenter: () => { lat: number; lng: number };
  setView: (lat: number, lng: number, zoom: number) => void;
  destroy: () => void;
  google?: GoogleNS;
};

/**
 * Map picker interaktif ala Gojek untuk web admin: pin tetap di tengah, geser
 * peta untuk memindah titik. Utama: Google Maps JS (+ Places Autocomplete New &
 * Geocoder) memakai NEXT_PUBLIC_GOOGLE_MAPS_KEY - selaras dgn app mobile.
 * Fallback bila key kosong / gagal dimuat: Leaflet + OpenStreetMap + Nominatim.
 */
export function LocationMapPicker({ latitude, longitude, onChange }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapHandle | null>(null);
  const sessionRef = useRef<any>(null); // token sesi Places Autocomplete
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
      if (map.kind === "google" && map.google) {
        const geocoder = new map.google.maps.Geocoder();
        const { results } = await geocoder.geocode({ location: { lat: c.lat, lng: c.lng }, language: "id" });
        address = String(results?.[0]?.formatted_address ?? "");
      } else {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${c.lat}&lon=${c.lng}&accept-language=id`;
        const res = await fetch(url, { headers: NOMINATIM_HEADERS });
        if (res.ok) {
          const body = await res.json();
          address = String(body?.display_name ?? "");
        }
      }
    } catch {
      // Diabaikan - koordinat tetap ke-emit walau alamat gagal.
    } finally {
      setResolving(false);
    }
    onChangeRef.current(c.lat, c.lng, address);
  }, []);

  // Inisialisasi peta (sekali): coba Google dulu, gagal → Leaflet/OSM.
  useEffect(() => {
    let disposed = false;
    const start: [number, number] =
      latitude != null && longitude != null ? [latitude, longitude] : JAKARTA;
    const startZoom = latitude != null ? 17 : 13;

    const initGoogle = async (): Promise<MapHandle> => {
      const g = await loadGoogleMaps();
      if (disposed || !containerRef.current) throw new Error("disposed");
      const map = new g.maps.Map(containerRef.current, {
        center: { lat: start[0], lng: start[1] },
        zoom: startZoom,
        disableDefaultUI: true,
        zoomControl: true,
        gestureHandling: "greedy",
        clickableIcons: false,
      });
      let first = true;
      const idle = map.addListener("idle", () => {
        // idle pertama = render awal, bukan geseran user.
        if (first) {
          first = false;
          return;
        }
        void emitFromCenter();
      });
      return {
        kind: "google",
        google: g,
        getCenter: () => {
          const c = map.getCenter();
          return { lat: c.lat(), lng: c.lng() };
        },
        setView: (lat, lng, zoom) => {
          map.setCenter({ lat, lng });
          map.setZoom(zoom);
        },
        destroy: () => g.maps.event.removeListener(idle),
      };
    };

    const initOsm = async (): Promise<MapHandle> => {
      const L = await import("leaflet");
      if (disposed || !containerRef.current) throw new Error("disposed");
      containerRef.current.innerHTML = "";
      const map = L.map(containerRef.current, { zoomControl: true }).setView(start, startZoom);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      map.on("moveend", () => void emitFromCenter());
      return {
        kind: "osm",
        getCenter: () => map.getCenter(),
        setView: (lat, lng, zoom) => map.setView([lat, lng], zoom),
        destroy: () => {
          map.off();
          map.remove();
        },
      };
    };

    (async () => {
      let handle: MapHandle | null = null;
      try {
        handle = await initGoogle();
      } catch {
        if (disposed) return;
        try {
          handle = await initOsm();
        } catch {
          return;
        }
      }
      if (disposed) {
        handle.destroy();
        return;
      }
      mapRef.current = handle;
    })();
    return () => {
      disposed = true;
      mapRef.current?.destroy();
      mapRef.current = null;
    };
    // Sengaja hanya sekali: perubahan lat/lng eksternal ditangani terpisah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveTo = useCallback((lat: number, lng: number, zoom = 17) => {
    mapRef.current?.setView(lat, lng, zoom);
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
      const map = mapRef.current;
      if (map?.kind === "google" && map.google) {
        try {
          const places = map.google.maps.places;
          if (!sessionRef.current) sessionRef.current = new places.AutocompleteSessionToken();
          const c = map.getCenter();
          const { suggestions: list } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: q,
            language: "id",
            region: "id",
            includedRegionCodes: ["id"],
            locationBias: { center: { lat: c.lat, lng: c.lng }, radius: 50000 },
            sessionToken: sessionRef.current,
          });
          setSuggestions(
            (list ?? [])
              .filter((x: any) => x.placePrediction)
              .slice(0, 6)
              .map((x: any) => ({ label: String(x.placePrediction.text?.text ?? ""), prediction: x.placePrediction })),
          );
        } catch {
          // Diabaikan.
        } finally {
          setSearching(false);
        }
        return;
      }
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

  const pickSuggestion = async (s: Suggestion) => {
    setSuggestions([]);
    setQuery("");
    if (s.prediction) {
      try {
        const place = s.prediction.toPlace();
        await place.fetchFields({ fields: ["location"] });
        sessionRef.current = null; // sesi Places selesai setelah detail diambil
        const loc = place.location;
        if (loc) moveTo(loc.lat(), loc.lng());
      } catch {
        // Diabaikan.
      }
      return;
    }
    if (s.lat != null && s.lng != null) moveTo(s.lat, s.lng);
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
                  onClick={() => void pickSuggestion(s)}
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
