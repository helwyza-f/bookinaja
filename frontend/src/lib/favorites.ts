"use client";

// State favorit customer (web) - cermin FavoritesRepository mobile. Set id
// tenant favorit di-cache di memori modul (sekali fetch per sesi) lalu dibagi ke
// semua komponen (kartu Jelajah, halaman tenant, dll). Toggle optimistic +
// rollback. API: /user/me/favorite-ids, POST|DELETE /user/me/favorites/:id.

import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";

let cache: Set<string> | null = null;
let inflight: Promise<Set<string>> | null = null;
const listeners = new Set<(ids: Set<string>) => void>();

function emit() {
  const snapshot = new Set(cache ?? []);
  listeners.forEach((fn) => fn(snapshot));
}

async function ensureLoaded(): Promise<Set<string>> {
  if (cache) return cache;
  if (!inflight) {
    inflight = api
      .get("/user/me/favorite-ids")
      .then((res) => {
        const ids: string[] = res.data?.tenant_ids || [];
        cache = new Set(ids.map(String));
        return cache;
      })
      .catch(() => {
        cache = new Set();
        return cache;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Hook favorit: set id, cek, dan toggle (optimistic). */
export function useFavorites() {
  const [ids, setIds] = useState<Set<string>>(() => new Set(cache ?? []));

  useEffect(() => {
    const listener = (next: Set<string>) => setIds(next);
    listeners.add(listener);
    void ensureLoaded().then((loaded) => setIds(new Set(loaded)));
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const isFavorite = useCallback((tenantId: string) => ids.has(String(tenantId)), [ids]);

  const toggle = useCallback(async (tenantId: string): Promise<boolean> => {
    const id = String(tenantId);
    await ensureLoaded();
    const set = cache ?? new Set<string>();
    const wasFav = set.has(id);
    // optimistic
    if (wasFav) set.delete(id);
    else set.add(id);
    cache = new Set(set);
    emit();
    try {
      if (wasFav) await api.delete(`/user/me/favorites/${id}`);
      else await api.post(`/user/me/favorites/${id}`);
      return !wasFav;
    } catch (e) {
      // rollback
      const roll = cache ?? new Set<string>();
      if (wasFav) roll.add(id);
      else roll.delete(id);
      cache = new Set(roll);
      emit();
      throw e;
    }
  }, []);

  return { ids, isFavorite, toggle };
}

/** Hapus satu id dari cache (dipakai halaman Favorit setelah hapus). */
export function dropFavoriteFromCache(tenantId: string) {
  if (!cache) return;
  cache.delete(String(tenantId));
  cache = new Set(cache);
  emit();
}
