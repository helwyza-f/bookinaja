// Testimoni ASLI saja: kutipan dan nama dipakai setelah ada izin tertulis dari
// tenant. Kosong = bagian testimoni tidak tampil di halaman depan maupun di
// halaman Tentang Kami. Jangan isi dengan kutipan karangan.
export type Testimonial = {
  quote: string;
  name: string;
  /** Peran + nama bisnis, mis. "Pemilik Studio X". */
  role: string;
  city: string;
  /** Halaman booking bisnisnya, supaya pembaca bisa mengecek sendiri. */
  href?: string;
};

export const TESTIMONIALS: Testimonial[] = [];
