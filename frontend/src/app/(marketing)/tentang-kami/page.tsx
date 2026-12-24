import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { TestimonialList } from "@/components/platform/testimonial-list";
import {
  BOOKINAJA_LEGAL_NAME,
  BOOKINAJA_PLAY_URL,
  BOOKINAJA_SOCIALS,
  BOOKINAJA_WA_DISPLAY,
  bookinajaWaLink,
} from "@/lib/brand";
import { TESTIMONIALS } from "@/lib/testimonials";

export const metadata: Metadata = {
  title: "Tentang Kami",
  description:
    "Siapa di balik Bookinaja, kenapa kami membuatnya, dan cara menghubungi kami langsung.",
  alternates: { canonical: "/tentang-kami" },
};

// Cerita pendiri: isi dengan nama, foto, dan kalimat dari pendirinya sendiri.
// null = bagian ini tidak tampil.
const FOUNDER: {
  name: string;
  role: string;
  photo: string;
  story: string[];
} | null = null;

const PROMISES = [
  {
    title: "Coba dulu, baru bayar",
    body: "30 hari pertama gratis dan tidak perlu kartu kredit. Kalau tidak cocok, tidak ada tagihan.",
  },
  {
    title: "Datamu tetap milikmu",
    body: "Data tetap tersimpan walau langganan berhenti, dan akun bisa kamu hapus sendiri kapan saja.",
  },
  {
    title: "Biaya ditulis di depan",
    body: "Harga paket dan potongan QRIS otomatis tertulis di halaman harga, sebelum kamu mendaftar.",
  },
  {
    title: "Bingung mulai? Kami bantu",
    body: "Kirim daftar harga dan jam bukamu lewat WhatsApp. Kami bantu sampai halaman bookingmu siap dipakai.",
  },
];

function Founder() {
  if (!FOUNDER) return null;
  const { name, role, photo, story } = FOUNDER as NonNullable<typeof FOUNDER>;
  return (
    <section className="mt-14 grid gap-6 sm:grid-cols-[10rem_1fr] sm:gap-8">
      <Image
        src={photo}
        alt={name}
        width={320}
        height={320}
        className="aspect-square w-40 rounded-2xl object-cover"
      />
      <div>
        <h2 className="text-foreground [--fs:1.5rem]">{name}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{role}</p>
        <div className="mt-4 space-y-3 text-base leading-7 text-foreground/80">
          {story.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function AboutPage() {
  const contacts = [
    {
      label: "WhatsApp",
      value: BOOKINAJA_WA_DISPLAY,
      href: bookinajaWaLink("Halo Bookinaja, saya mau tanya soal produk."),
    },
    {
      label: "Email",
      value: "support@bookinaja.com",
      href: "mailto:support@bookinaja.com",
    },
    {
      label: "Aplikasi Android",
      value: "Bookinaja di Google Play",
      href: BOOKINAJA_PLAY_URL,
    },
  ];

  return (
    <div className="blog-scope page-top bg-background pb-20">
      <div className="mx-auto w-full max-w-3xl px-6">
        <h1 className="text-foreground [--fs:2.25rem] md:[--fs:3rem]">
          Kami membuat Bookinaja supaya pemilik usaha tidak perlu jadi admin
          seharian.
        </h1>
        <div className="mt-6 space-y-4 text-lg leading-8 text-foreground/80">
          <p>
            Banyak usaha masih menerima booking lewat chat: tanya jam kosong,
            cek buku, tunggu bukti transfer, lalu catat lagi di tempat lain.
            Satu yang terlewat bisa berarti jadwal bentrok atau DP tidak
            tercatat.
          </p>
          <p>
            Bookinaja menggabungkannya jadi satu. Pelanggan memilih jam dan
            membayar lewat link, lalu pembayarannya masuk ke kasir dan laporan
            yang sama.
          </p>
        </div>

        <Founder />

        {TESTIMONIALS.length > 0 ? (
          <section className="mt-14">
            <h2 className="text-foreground [--fs:1.5rem]">Kata yang memakai</h2>
            <TestimonialList className="mt-5" />
          </section>
        ) : null}

        <section className="mt-14">
          <h2 className="text-foreground [--fs:1.5rem]">
            Yang bisa kamu pegang dari kami
          </h2>
          <dl className="mt-5 grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {PROMISES.map((item) => (
              <div key={item.title}>
                <dt className="font-semibold text-foreground">{item.title}</dt>
                <dd className="mt-1.5 text-base leading-7 text-foreground/80">
                  {item.body}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-14">
          <h2 className="text-foreground [--fs:1.5rem]">
            Perusahaan dan kontak
          </h2>
          <p className="mt-3 text-base leading-7 text-foreground/80">
            Bookinaja dibuat dan dikelola oleh {BOOKINAJA_LEGAL_NAME}, di Batam,
            Kepulauan Riau.
          </p>
          <dl className="mt-5 divide-y divide-border border-y border-border">
            {contacts.map((item) => (
              <div
                key={item.label}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3.5 text-base"
              >
                <dt className="text-muted-foreground">{item.label}</dt>
                <dd>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-foreground hover:text-blue-600"
                  >
                    {item.value}
                  </a>
                </dd>
              </div>
            ))}
            <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3.5 text-base">
              <dt className="text-muted-foreground">Media sosial</dt>
              <dd className="flex flex-wrap gap-x-4 gap-y-1">
                {BOOKINAJA_SOCIALS.map((social) => (
                  <a
                    key={social.key}
                    href={social.href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-foreground hover:text-blue-600"
                  >
                    {social.label}
                  </a>
                ))}
              </dd>
            </div>
          </dl>
        </section>

        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Button
            asChild
            className="h-12 rounded-xl bg-blue-600 px-6 text-white hover:bg-blue-700"
          >
            <a
              href={bookinajaWaLink(
                "Halo Bookinaja, saya mau konsultasi soal produk.",
              )}
              target="_blank"
              rel="noreferrer"
            >
              Ngobrol dengan kami
            </a>
          </Button>
          <Button asChild variant="outline" className="h-12 rounded-xl px-6">
            <Link href="/demos">Lihat demo</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
