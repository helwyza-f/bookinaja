"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import {
  archivePICMember,
  createPICMember,
  listPICMembers,
  updatePICMember,
  type PICMember,
  type PICMemberInput,
} from "@/lib/crm-team";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MIN_PASSWORD = 8;

function toInput(m: PICMember): PICMemberInput {
  return {
    name: m.name,
    email: m.email,
    role: m.role,
    permission_keys: m.permission_keys,
    status: m.status,
    supervisor_id: m.supervisor_id,
    monthly_target: m.monthly_target,
    round_robin_enabled: m.round_robin_enabled,
    password: "",
  };
}

function errorText(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data
      ?.error || fallback
  );
}

export default function OutreachTeamPage() {
  const { data: members, error, mutate } = useSWR(
    "crm-pic-members",
    listPICMembers,
  );
  const [form, setForm] = useState<{ member: PICMember | null } | null>(null);
  const [closing, setClosing] = useState<PICMember | null>(null);

  async function reactivate(member: PICMember) {
    try {
      await updatePICMember(member.id, { ...toInput(member), status: "active" });
      toast.success(`Akses ${member.name} dibuka lagi`);
      mutate();
    } catch (err) {
      toast.error(errorText(err, "Gagal membuka akses"));
    }
  }

  async function deactivate() {
    if (!closing) return;
    try {
      await archivePICMember(closing.id);
      toast.success(`Akses ${closing.name} ditutup`);
      mutate();
    } catch (err) {
      toast.error(errorText(err, "Gagal menutup akses"));
    } finally {
      setClosing(null);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Tim Outreach</h1>
          <p className="text-sm text-muted-foreground">
            Mereka login di halaman yang sama denganmu, dan bisa
            melihat serta mengelola semua lead. Tenant dan keuangan tidak terlihat.
          </p>
        </div>
        <Button onClick={() => setForm({ member: null })}>
          <Plus className="h-4 w-4" /> Tambah orang
        </Button>
      </div>

      {error && !members ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm">
          Daftar tim gagal dimuat. Muat ulang halaman ini.
        </div>
      ) : !members ? (
        <div className="text-sm text-muted-foreground">Memuat…</div>
      ) : members.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada orang di tim. Tambahkan dengan nama, email, dan password
          untuk login.
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {members.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {m.name}
                  {m.status !== "active" ? (
                    <Badge variant="secondary">Akses ditutup</Badge>
                  ) : (
                    !m.has_login && (
                      <Badge variant="outline">Belum ada password</Badge>
                    )
                  )}
                </div>
                <div className="truncate text-sm text-muted-foreground">
                  {m.email}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setForm({ member: m })}
                >
                  <Pencil className="h-4 w-4" /> Ubah
                </Button>
                {m.status === "active" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    onClick={() => setClosing(m)}
                  >
                    Tutup akses
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => reactivate(m)}>
                    Buka akses
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <MemberDialog
          member={form.member}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            mutate();
          }}
        />
      )}

      <AlertDialog
        open={Boolean(closing)}
        onOpenChange={(open) => {
          if (!open) setClosing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tutup akses {closing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Akunnya langsung tidak bisa dipakai. Riwayat kontaknya tetap
              tersimpan dan aksesnya bisa dibuka lagi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={deactivate}>
              Tutup akses
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MemberDialog({
  member,
  onClose,
  onSaved,
}: {
  member: PICMember | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(member?.name ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  // Password wajib saat membuat akun; saat mengubah boleh kosong.
  const needsPassword = !member?.has_login;
  const passwordOk =
    password.length >= MIN_PASSWORD || (!needsPassword && password === "");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const base: PICMemberInput = member
        ? toInput(member)
        : {
            name: "",
            email: "",
            role: "agent",
            permission_keys: ["leads.read", "leads.update"],
            status: "active",
            monthly_target: 0,
            round_robin_enabled: false,
          };
      const input = { ...base, name: name.trim(), email: email.trim(), password };
      if (member) await updatePICMember(member.id, input);
      else await createPICMember(input);
      toast.success(member ? "Perubahan tersimpan" : `${input.name} ditambahkan`);
      onSaved();
    } catch (err) {
      toast.error(
        errorText(err, "Gagal menyimpan. Pastikan email belum dipakai."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{member ? `Ubah ${member.name}` : "Tambah orang"}</DialogTitle>
            <DialogDescription>
              Berikan email dan password ini ke orangnya untuk login.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="member-name">Nama</Label>
            <Input
              id="member-name"
              value={name}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="member-email">Email</Label>
            <Input
              id="member-email"
              type="email"
              value={email}
              required
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="member-password">Password</Label>
            <Input
              id="member-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-sm text-muted-foreground">
              {needsPassword
                ? `Minimal ${MIN_PASSWORD} karakter.`
                : "Kosongkan kalau tidak diganti."}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Batal
            </Button>
            <Button
              type="submit"
              disabled={saving || !name.trim() || !email.trim() || !passwordOk}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
