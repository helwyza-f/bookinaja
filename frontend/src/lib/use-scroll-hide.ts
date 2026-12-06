"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Hide-on-scroll-down / show-on-scroll-up untuk sub-header katalog (search +
 * chip filter), mirror perilaku app mobile. Aktif HANYA di viewport sempit
 * (touch, < [maxWidth]) - di desktop (mouse) menyembunyikan search saat scroll
 * justru mengganggu, jadi selalu tampil.
 *
 * Mengembalikan `hidden` untuk di-toggle ke kelas translate (mis.
 * `max-lg:-translate-y-full`). Pemakai memberi wrapper sticky + transition.
 */
export function useScrollHideHeader(maxWidth = 1024) {
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${maxWidth - 1}px)`);
    let active = mq.matches;
    const onMq = () => {
      active = mq.matches;
      if (!active) setHidden(false); // desktop → selalu tampil
    };
    mq.addEventListener("change", onMq);

    lastY.current = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (!active || ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const dy = y - lastY.current;
        if (y <= 4) setHidden(false);
        else if (dy > 6) setHidden(true);
        else if (dy < -6) setHidden(false);
        lastY.current = y;
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      mq.removeEventListener("change", onMq);
    };
  }, [maxWidth]);

  return hidden;
}
