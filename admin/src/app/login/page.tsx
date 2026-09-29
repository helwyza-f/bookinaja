"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { setCookie } from "cookies-next";
import { toast } from "sonner";
import api, { PLATFORM_TOKEN_COOKIE, PLATFORM_EMAIL_COOKIE } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Loader2, ShieldCheck } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.post("/platform/login", { email, password });
      const token = res.data?.token;
      const role = res.data?.user?.role;
      if (!token || role !== "platform_admin") {
        throw new Error("Bukan akun platform admin");
      }
      setCookie(PLATFORM_TOKEN_COOKIE, token, {
        maxAge: 60 * 60 * 24 * 3,
        path: "/",
        sameSite: "lax",
      });
      const adminEmail = res.data?.user?.email || email;
      if (adminEmail) {
        setCookie(PLATFORM_EMAIL_COOKIE, adminEmail, {
          maxAge: 60 * 60 * 24 * 3,
          path: "/",
          sameSite: "lax",
        });
      }
      const next = search.get("next") || "/";
      router.replace(next);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Email atau password salah.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      {/* Aksen biru tipis di latar */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(60rem 40rem at 50% -10%, color-mix(in oklch, var(--primary) 14%, transparent), transparent 70%)",
        }}
      />
      <Card className="relative w-full max-w-sm shadow-lg">
        <CardHeader className="space-y-2 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-sm ring-1 ring-inset ring-white/15"
            style={{
              backgroundImage:
                "linear-gradient(135deg, var(--brand-500), var(--brand-600))",
            }}
          >
            <ShieldCheck className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">Bookinaja Admin</CardTitle>
          <CardDescription>Platform admin console</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Masuk
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LoginForm />
    </Suspense>
  );
}
