// Teks fase grace (langganan/trial non-aktif) - paritas GraceCopy mobile
// (lib/models/subscription_view.dart). Mode-aware: hanya menyebut yg ada di
// mode tenant (POS only = menu & kasir; booking only = unit & booking). Trial
// yg habis disebut "Masa coba", langganan berbayar "Langganan".
export type GraceCopy = { pill: string; title: string; body: string; cta: string };

export function graceCopy({
  phase,
  appMode,
  wasTrial,
  daysToLock = 0,
}: {
  phase: number;
  appMode?: string | null;
  wasTrial: boolean;
  daysToLock?: number;
}): GraceCopy {
  const pos = appMode === "pos_only";
  const booking = appMode === "booking_only";
  const ops = pos ? "Kasir" : booking ? "Booking" : "Booking & kasir";
  const catalog = pos ? "menu & promo" : booking ? "unit & promo" : "unit, menu & promo";
  const lost = booking
    ? "Akun staf, pengaturan DP & analitik lanjutan"
    : "Stok, akun staf, loyalti & analitik lanjutan";

  if (phase >= 3) {
    return {
      pill: "Terkunci",
      title: "Operasi terkunci",
      body: pos
        ? "Order kasir & pesanan meja baru dikunci. Pesanan yang sudah ada tetap bisa diselesaikan."
        : booking
          ? "Booking baru dikunci. Booking yang sudah ada tetap bisa dijalankan."
          : "Booking & order kasir baru dikunci. Yang sudah berjalan tetap bisa diselesaikan.",
      cta: wasTrial ? "Pilih paket" : "Bayar untuk buka",
    };
  }
  if (phase >= 2) {
    return {
      pill: "Dibatasi",
      title: "Fitur mulai dibatasi",
      body:
        daysToLock > 0
          ? `${lost} dinonaktifkan. ${ops} masih jalan ${daysToLock} hari lagi sebelum dikunci.`
          : `${lost} dinonaktifkan. ${ops} akan segera dikunci.`,
      cta: wasTrial ? "Pilih paket" : "Upgrade",
    };
  }
  return {
    pill: "Berakhir",
    title: wasTrial ? "Masa coba berakhir" : "Langganan berakhir",
    body: `${ops} tetap jalan, tapi menambah ${catalog} baru dikunci.`,
    cta: wasTrial ? "Pilih paket" : "Perpanjang",
  };
}
