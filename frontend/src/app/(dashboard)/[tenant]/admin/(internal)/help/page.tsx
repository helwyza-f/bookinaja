"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GetAppCard } from "@/components/dashboard/get-app-card";
import api from "@/lib/api";
import {
  BookOpen,
  ChevronDown,
  FileText,
  LifeBuoy,
  Mail,
  MessageCircle,
  ShieldCheck,
  Star,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";

// Pusat Bantuan & Dukungan (mirror help_support_screen mobile): kontak
// (WhatsApp/email), panduan & kebijakan, FAQ ringkas.
const SUPPORT_EMAIL = "support@bookinaja.com";
// Nomor WA support: dari /public/app-config (diatur admin platform, sama dgn
// mobile); env NEXT_PUBLIC_SUPPORT_WHATSAPP hanya fallback. Kosong = disembunyikan.
const SUPPORT_WHATSAPP_FALLBACK = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "").trim();
// Beri Rating di web → halaman Bookinaja di Google Play (mirror openStoreListing mobile).
const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=id.bookinaja.app";

type ContactRow = {
  icon: LucideIcon;
  title: string;
  sub: string;
  href: string;
  external?: boolean;
};

const GUIDES: ContactRow[] = [
  { icon: BookOpen, title: "Dokumentasi", sub: "Panduan pemakaian", href: "/documentation", external: true },
  { icon: ShieldCheck, title: "Kebijakan Privasi", sub: "Bagaimana data dikelola", href: "/privacy", external: true },
  { icon: FileText, title: "Syarat & Ketentuan", sub: "Ketentuan layanan", href: "/terms", external: true },
];

const FAQS: { q: string; a: string }[] = [
  {
    q: "Bagaimana cara mengubah metode/gateway pembayaran?",
    a: "Buka Settings → Metode Bayar atau Payment Gateway. Untuk langganan Bookinaja, gateway diatur oleh tim platform.",
  },
  {
    q: "Kenapa notifikasi tidak muncul?",
    a: "Pastikan izin notifikasi aktif di browser/perangkat dan Anda sudah login. Muat ulang halaman bila baru saja login.",
  },
  {
    q: "Bagaimana pelanggan memesan lewat QR meja?",
    a: "Aktifkan Pesan di Meja pada tenant, cetak QR meja, lalu pelanggan scan untuk memesan langsung dari meja.",
  },
  {
    q: "Bagaimana menghubungi dukungan?",
    a: "Gunakan tombol WhatsApp atau Email di bagian atas halaman ini.",
  },
];

function ContactTile({ icon: Icon, title, sub, href, external }: ContactRow) {
  const inner = (
    <>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">{title}</div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">{sub}</div>
      </div>
    </>
  );
  const cls =
    "flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-[var(--bookinaja-300)] hover:shadow-md dark:border-slate-800 dark:bg-slate-950 dark:hover:border-[rgba(74,141,255,0.35)]";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={cls}>
        {inner}
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}

export default function AdminHelpPage() {
  const [supportWa, setSupportWa] = useState(SUPPORT_WHATSAPP_FALLBACK);
  useEffect(() => {
    api
      .get("/public/app-config")
      .then((res) => {
        const wa = String(res.data?.support_whatsapp || "").trim();
        if (wa) setSupportWa(wa);
      })
      .catch(() => {});
  }, []);

  const contacts: ContactRow[] = [
    ...(supportWa
      ? [
          {
            icon: MessageCircle,
            title: "WhatsApp",
            sub: "Chat tim dukungan",
            href: `https://wa.me/${supportWa}?text=${encodeURIComponent("Halo, saya butuh bantuan Bookinaja.")}`,
            external: true,
          } as ContactRow,
        ]
      : []),
    {
      icon: Mail,
      title: "Email",
      sub: SUPPORT_EMAIL,
      href: `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Bantuan Bookinaja")}`,
      external: true,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 pb-16">
      <Card className="rounded-2xl border-slate-200 bg-white px-4 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
            <LifeBuoy className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
              Bantuan & Dukungan
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Hubungi tim, baca panduan, atau lihat pertanyaan umum.
            </p>
          </div>
        </div>
      </Card>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
          Hubungi kami
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {contacts.map((c) => (
            <ContactTile key={c.title} {...c} />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
          Panduan & kebijakan
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {GUIDES.map((g) => (
            <ContactTile key={g.title} {...g} />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
          Aplikasi mobile
        </h2>
        <GetAppCard dismissible={false} />
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
          Beri dukungan
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContactTile icon={Star} title="Beri Rating" sub="Nilai Bookinaja di Google Play" href={PLAY_STORE_URL} external />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
          FAQ
        </h2>
        <div className="space-y-2">
          {FAQS.map((f) => (
            <details
              key={f.q}
              className="group rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-950"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-950 dark:text-white">
                {f.q}
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
