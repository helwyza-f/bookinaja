"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BusinessForm } from "@/components/onboarding/business-form";
import { getAccountMe } from "@/lib/auth-client";

// Tambah bisnis berikutnya (akun yang sudah punya bisnis). Akun yang belum
// punya bisnis sama sekali dialihkan ke wizard /signup (pendaftaran pertama).
export default function NewWorkspacePage() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    getAccountMe()
      .then((me) => {
        if (!alive) return;
        if (me.workspaces.length === 0) {
          window.location.replace(`/signup${window.location.search}`);
          return;
        }
        setReady(true);
      })
      .catch(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-5 py-8">
      <Button asChild variant="ghost" className="mb-6 h-9 px-0">
        <Link href="/app/workspaces">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Kembali
        </Link>
      </Button>
      <h1 className="text-2xl font-semibold tracking-tight">Tambah bisnis</h1>
      <p className="mt-2 text-sm text-slate-500">
        Isi nama dan bidang usahanya, lalu lanjut setup di dashboard.
      </p>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {ready ? (
          <Suspense fallback={null}>
            <BusinessForm submitLabel="Buat bisnis" />
          </Suspense>
        ) : (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        )}
      </section>
    </main>
  );
}
