"use client";

// Staff & akses — paritas mobile (staff_access_screen.dart): satu layar dua
// segmen (Tim / Peran), daftar kartu, form staff + editor peran dengan izin
// berkelompok bertoggle, preset, dan katalog yang disaring per mode workspace.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import {
  ROLE_PERMISSION_CATALOG,
  ROLE_PRESETS,
  ROLE_TOGGLE_IMPLIED_BY,
  expandPermissionKeys,
  normalizeRolePermissionKeys,
  type RolePermissionGroup,
} from "@/lib/permission-catalog";
import { isOwner } from "@/lib/admin-access";
import { cn } from "@/lib/utils";
import { ChevronRight, Eye, EyeOff, Plus, Shield, Star, Trash2, Users } from "lucide-react";

type StaffRole = {
  id: string;
  name: string;
  description?: string;
  permission_keys: string[];
  is_default: boolean;
};

type StaffMember = {
  id: string;
  name: string;
  email: string;
  role_id?: string;
  role?: string;
};

type ApiErrorLike = { response?: { data?: { error?: string } } };
const errMsg = (err: unknown, fallback: string) => (err as ApiErrorLike)?.response?.data?.error || fallback;

const CATALOG_KEYS = new Set(ROLE_PERMISSION_CATALOG.flatMap((g) => g.perms.map((p) => p.key)));

export default function StaffSettingsPage() {
  const { user, appMode } = useAdminSession();
  const [tab, setTab] = useState<"team" | "roles">("team");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [roles, setRoles] = useState<StaffRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [staffEditor, setStaffEditor] = useState<{ open: boolean; item: StaffMember | null }>({ open: false, item: null });
  const [roleEditor, setRoleEditor] = useState<{ open: boolean; item: StaffRole | null }>({ open: false, item: null });

  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: ["staff_accounts", "role_permissions"] }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const load = useCallback(async () => {
    if (featureLocked) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [s, r] = await Promise.all([
        api.get<{ items?: StaffMember[] }>("/admin/settings/staff"),
        api.get<{ items?: StaffRole[] }>("/admin/settings/roles"),
      ]);
      setStaff(s.data?.items ?? []);
      setRoles(r.data?.items ?? []);
    } catch (err) {
      setError(errMsg(err, "Gagal memuat data staff"));
    } finally {
      setLoading(false);
    }
  }, [featureLocked]);

  useEffect(() => {
    void load();
  }, [load]);

  // Katalog disaring mode workspace (paritas permissionCatalogFor mobile) +
  // anti-eskalasi: non-owner hanya bisa memberi izin yang ia miliki.
  const catalog = useMemo<RolePermissionGroup[]>(() => {
    const booking = appMode !== "pos_only";
    const kasir = appMode !== "booking_only";
    const inScope = (s?: string) => (s === "booking" ? booking : s === "kasir" ? kasir : true);
    let cat = ROLE_PERMISSION_CATALOG.filter((g) => inScope(g.scope))
      .map((g) => ({ ...g, perms: g.perms.filter((x) => inScope(x.scope)) }))
      .filter((g) => g.perms.length > 0);
    if (!isOwner(user)) {
      const own = new Set(expandPermissionKeys(user?.permission_keys));
      cat = cat.map((g) => ({ ...g, perms: g.perms.filter((p) => own.has(p.key)) })).filter((g) => g.perms.length > 0);
    }
    return cat;
  }, [appMode, user]);

  const onAdd = () => {
    if (tab === "team") {
      if (roles.length === 0) {
        toast.info("Buat peran dulu", { description: "Staff harus punya peran sebelum ditambahkan." });
        setTab("roles");
        return;
      }
      setStaffEditor({ open: true, item: null });
    } else {
      setRoleEditor({ open: true, item: null });
    }
  };

  const roleName = (s: StaffMember) => roles.find((r) => r.id === s.role_id)?.name || s.role || "";

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <PlanFeatureCallout
        input={user || {}}
        title="Kelola tim & akses"
        description="Tambah akun staff dengan peran & hak akses masing-masing."
        requirement={{ anyFeatures: ["staff_accounts", "role_permissions"] }}
      />

      {!featureLocked && (
        <>
          <div className="flex items-center gap-3">
            <Segmented tab={tab} onChange={setTab} />
            <Button
              onClick={onAdd}
              disabled={loading || !!error}
              className="shrink-0 gap-2 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
            >
              <Plus className="h-4 w-4" />
              {tab === "team" ? "Tambah staff" : "Peran baru"}
            </Button>
          </div>

          {error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-200">
              <p className="font-semibold">Gagal memuat</p>
              <p className="mt-1">{error}</p>
              <Button variant="outline" className="mt-3 rounded-xl" onClick={() => void load()}>
                Coba lagi
              </Button>
            </div>
          ) : loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-[74px] w-full rounded-2xl" />
              ))}
            </div>
          ) : tab === "team" ? (
            staff.length === 0 ? (
              <EmptyState icon={<Users className="h-7 w-7" />} title="Belum ada staff" hint="Tambahkan anggota tim dan beri peran aksesnya." />
            ) : (
              <div className="space-y-2.5">
                {staff.map((s) => {
                  const owner = (s.role || "").toLowerCase() === "owner";
                  const rn = roleName(s);
                  return (
                    <ListCard key={s.id} onClick={owner ? undefined : () => setStaffEditor({ open: true, item: s })}>
                      <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--bookinaja-600)] to-[var(--bookinaja-400)] text-[17px] font-bold text-white">
                        {(s.name || "?").trim().charAt(0).toUpperCase() || "?"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14.5px] font-semibold text-slate-950 dark:text-white">{s.name || "(tanpa nama)"}</p>
                        <p className="truncate text-xs text-slate-500">{s.email}</p>
                        <Pill accent={owner}>{owner ? "Owner" : rn || "Tanpa peran"}</Pill>
                      </div>
                      {!owner && <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />}
                    </ListCard>
                  );
                })}
              </div>
            )
          ) : roles.length === 0 ? (
            <EmptyState icon={<Shield className="h-7 w-7" />} title="Belum ada peran" hint='Buat peran seperti "Kasir" atau "Manajer" lalu atur izinnya.' />
          ) : (
            <div className="space-y-2.5">
              {roles.map((r) => {
                const count = r.permission_keys.filter((k) => !k.includes(".manage") && k !== "bookings.write").length;
                return (
                  <ListCard key={r.id} onClick={() => setRoleEditor({ open: true, item: r })}>
                    <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15">
                      <Shield className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[14.5px] font-semibold text-slate-950 dark:text-white">{r.name || "(tanpa nama)"}</p>
                        {r.is_default && <Pill accent>Default</Pill>}
                      </div>
                      <p className="truncate text-xs text-slate-500">{r.description || `${count} izin diaktifkan`}</p>
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                  </ListCard>
                );
              })}
            </div>
          )}
        </>
      )}

      <StaffFormDialog
        open={staffEditor.open}
        existing={staffEditor.item}
        roles={roles}
        onClose={() => setStaffEditor({ open: false, item: null })}
        onSaved={load}
      />
      <RoleEditorDialog
        open={roleEditor.open}
        existing={roleEditor.item}
        catalog={catalog}
        onClose={() => setRoleEditor({ open: false, item: null })}
        onSaved={load}
      />
    </div>
  );
}

// ── Segmented Tim / Peran (pil meluncur, paritas mobile) ─────────────────────
function Segmented({ tab, onChange }: { tab: "team" | "roles"; onChange: (t: "team" | "roles") => void }) {
  const items = [
    { key: "team" as const, label: "Tim", icon: Users },
    { key: "roles" as const, label: "Peran", icon: Shield },
  ];
  return (
    <div className="relative grid h-[42px] flex-1 grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
      <span
        className={cn(
          "absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-lg bg-white shadow-sm transition-transform duration-200 ease-out dark:bg-slate-800",
          tab === "roles" ? "translate-x-[calc(100%+0px)]" : "translate-x-0",
        )}
        style={{ left: 4 }}
      />
      {items.map(({ key, label, icon: Icon }) => {
        const on = tab === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            className={cn(
              "relative z-10 flex items-center justify-center gap-1.5 text-sm font-medium",
              on ? "text-slate-950 dark:text-white" : "text-slate-400",
            )}
          >
            <Icon className={cn("h-4 w-4", on && "text-[var(--bookinaja-600)]")} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

function ListCard({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  const cls =
    "flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm dark:border-white/10 dark:bg-slate-950";
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition hover:border-slate-300 hover:bg-slate-50 dark:hover:bg-white/5")}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}

function Pill({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={cn(
        "mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
        accent
          ? "bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]"
          : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
      )}
    >
      {children}
    </span>
  );
}

function EmptyState({ icon, title, hint }: { icon: ReactNode; title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-slate-100 text-slate-400 dark:bg-white/5">{icon}</div>
      <p className="mt-3.5 text-base font-bold text-slate-950 dark:text-white">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">{hint}</p>
    </div>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-slate-400">{children}</p>;
}

const dialogShell =
  "left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[88vh] sm:w-full sm:max-w-xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[1.75rem] sm:border";

function EditorHeader({ title, desc, onDelete, busy }: { title: string; desc: string; onDelete?: () => void; busy: boolean }) {
  return (
    <DialogHeader className="shrink-0 flex-row items-center justify-between gap-3 space-y-0 border-b border-slate-200 px-4 py-4 text-left dark:border-white/10 sm:px-6">
      <div>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{desc}</DialogDescription>
      </div>
      {onDelete && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onDelete}
          disabled={busy}
          className="mr-8 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/30"
          aria-label="Hapus"
        >
          <Trash2 className="h-5 w-5" />
        </Button>
      )}
    </DialogHeader>
  );
}

function ConfirmDelete({
  open,
  title,
  body,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 text-white hover:bg-red-700">
            Hapus
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ── Form staff (tambah / ubah) ───────────────────────────────────────────────
function StaffFormDialog({
  open,
  existing,
  roles,
  onClose,
  onSaved,
}: {
  open: boolean;
  existing: StaffMember | null;
  roles: StaffRole[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = !!existing;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleId, setRoleId] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(existing?.name ?? "");
    setEmail(existing?.email ?? "");
    setPassword("");
    setShowPw(false);
    setRoleId(
      existing?.role_id ||
        roles.find((r) => r.name === existing?.role)?.id ||
        (existing ? "" : roles.find((r) => r.is_default)?.id || ""),
    );
  }, [open, existing, roles]);

  const save = async () => {
    if (!name.trim()) return toast.error("Nama wajib diisi");
    if (!email.includes("@")) return toast.error("Email tidak valid");
    if (!roleId) return toast.error("Pilih peran");
    if (!isEdit && password.length < 6) return toast.error("Password minimal 6 karakter");
    setBusy(true);
    try {
      if (existing) {
        await api.put(`/admin/settings/staff/${existing.id}`, { name: name.trim(), email: email.trim(), role_id: roleId });
      } else {
        await api.post("/admin/settings/staff", { name: name.trim(), email: email.trim(), password, role_id: roleId });
      }
      toast.success(isEdit ? "Staff diperbarui" : "Staff ditambahkan");
      onClose();
      await onSaved();
    } catch (err) {
      toast.error("Gagal menyimpan", { description: errMsg(err, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setConfirm(false);
    setBusy(true);
    try {
      await api.delete(`/admin/settings/staff/${existing.id}`);
      toast.info("Staff dihapus");
      onClose();
      await onSaved();
    } catch (err) {
      toast.error("Gagal menghapus", { description: errMsg(err, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialogShell}>
        <EditorHeader
          title={isEdit ? "Ubah staff" : "Tambah staff"}
          desc="Identitas dan peran akses staff."
          onDelete={isEdit ? () => setConfirm(true) : undefined}
          busy={busy}
        />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div>
            <FieldLabel>Nama</FieldLabel>
            <Input className="h-12 rounded-xl" placeholder="Nama lengkap" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <FieldLabel>Email</FieldLabel>
            <Input
              className="h-12 rounded-xl"
              type="email"
              placeholder="email@contoh.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {!isEdit && (
            <div>
              <FieldLabel>Password</FieldLabel>
              <div className="relative">
                <Input
                  className="h-12 rounded-xl pr-11"
                  type={showPw ? "text" : "password"}
                  placeholder="Minimal 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-label={showPw ? "Sembunyikan password" : "Tampilkan password"}
                >
                  {showPw ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
                </button>
              </div>
            </div>
          )}
          <div>
            <FieldLabel>Peran</FieldLabel>
            <div className="space-y-2">
              {roles.map((r) => {
                const on = roleId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRoleId(r.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition",
                      on
                        ? "border-[1.5px] border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/15"
                        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={cn("font-extrabold", on ? "text-[var(--bookinaja-600)]" : "text-slate-950 dark:text-white")}>{r.name}</p>
                      {r.description && <p className="mt-0.5 text-xs text-slate-500">{r.description}</p>}
                    </div>
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                        on ? "border-[var(--bookinaja-600)]" : "border-slate-300",
                      )}
                    >
                      {on && <span className="h-2.5 w-2.5 rounded-full bg-[var(--bookinaja-600)]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <DialogFooter className="m-0 shrink-0 rounded-none border-t border-slate-200 px-4 py-4 dark:border-white/10 sm:px-6">
          <Button
            onClick={save}
            disabled={busy}
            className="h-12 w-full rounded-[14px] bg-[var(--bookinaja-600)] text-base font-bold text-white hover:bg-[var(--bookinaja-700)]"
          >
            {busy ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Tambah staff"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <ConfirmDelete
        open={confirm}
        title="Hapus staff?"
        body={`${existing?.name ?? "Staff ini"} tak akan bisa login lagi. Tindakan ini tak bisa dibatalkan.`}
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      />
    </Dialog>
  );
}

// ── Editor peran (tambah / ubah) — izin berkelompok bertoggle ────────────────
function RoleEditorDialog({
  open,
  existing,
  catalog,
  onClose,
  onSaved,
}: {
  open: boolean;
  existing: StaffRole | null;
  catalog: RolePermissionGroup[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = !!existing;
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(existing?.name ?? "");
    setDesc(existing?.description ?? "");
    setPerms(new Set(normalizeRolePermissionKeys(existing?.permission_keys ?? [])));
    setIsDefault(existing?.is_default ?? false);
  }, [open, existing]);

  const catKeys = useMemo(() => new Set(catalog.flatMap((g) => g.perms.map((p) => p.key))), [catalog]);
  // Toggle yang tercakup izin lain (mis. laporan keuangan ⇒ penjualan booking &
  // kasir): tampil menyala + terkunci, tak perlu disimpan terpisah.
  const impliedBy = (key: string) => {
    const parent = ROLE_TOGGLE_IMPLIED_BY[key];
    return parent && perms.has(parent) ? parent : null;
  };
  const isOn = (key: string) => perms.has(key) || Boolean(impliedBy(key));
  const selected = [...catKeys].filter((k) => isOn(k)).length;

  const toggle = (key: string, on: boolean) =>
    setPerms((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const toggleGroup = (g: RolePermissionGroup) =>
    setPerms((prev) => {
      const next = new Set(prev);
      const keys = g.perms.map((p) => p.key);
      const allOn = keys.every((k) => next.has(k) || (ROLE_TOGGLE_IMPLIED_BY[k] && next.has(ROLE_TOGGLE_IMPLIED_BY[k])));
      keys.forEach((k) => (allOn ? next.delete(k) : next.add(k)));
      return next;
    });

  const applyPreset = (label: string, keys: readonly string[]) => {
    if (!name.trim()) setName(label);
    setPerms(new Set(keys.filter((k) => catKeys.has(k))));
  };

  const save = async () => {
    if (!name.trim()) return toast.error("Nama peran wajib diisi");
    // Kirim hanya key katalog penuh (buang legacy), tetap pertahankan izin
    // lintas-mode yang sudah ada walau grupnya tak tampil (paritas mobile).
    const payload = {
      name: name.trim(),
      description: desc.trim(),
      permission_keys: [...perms].filter((k) => CATALOG_KEYS.has(k)),
      is_default: isDefault,
    };
    setBusy(true);
    try {
      if (existing) await api.put(`/admin/settings/roles/${existing.id}`, payload);
      else await api.post("/admin/settings/roles", payload);
      toast.success(isEdit ? "Peran diperbarui" : "Peran dibuat");
      onClose();
      await onSaved();
    } catch (err) {
      toast.error("Gagal menyimpan", { description: errMsg(err, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setConfirm(false);
    setBusy(true);
    try {
      await api.delete(`/admin/settings/roles/${existing.id}`);
      toast.info("Peran dihapus");
      onClose();
      await onSaved();
    } catch (err) {
      toast.error("Gagal menghapus", { description: errMsg(err, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialogShell}>
        <EditorHeader
          title={isEdit ? "Ubah peran" : "Peran baru"}
          desc="Nama peran dan izin aksesnya."
          onDelete={isEdit ? () => setConfirm(true) : undefined}
          busy={busy}
        />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div>
            <FieldLabel>Nama peran</FieldLabel>
            <Input className="h-12 rounded-xl" placeholder="Contoh: Kasir" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <FieldLabel>Deskripsi (opsional)</FieldLabel>
            <Input className="h-12 rounded-xl" placeholder="Ringkas tugas peran ini" value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-slate-950">
            <Star className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-950 dark:text-white">Jadikan peran default</p>
              <p className="text-xs text-slate-500">Dipilih otomatis saat menambah staff baru</p>
            </div>
            <Switch checked={isDefault} onCheckedChange={setIsDefault} />
          </label>

          {!isEdit && (
            <div>
              <FieldLabel>Mulai dari preset</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {ROLE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p.label, p.keys)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 transition hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:text-white"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <FieldLabel>Izin akses</FieldLabel>
              <span className="mb-2 text-xs font-extrabold text-slate-500">
                {selected}/{catKeys.size}
              </span>
            </div>
            <div className="space-y-3">
              {catalog.map((g) => {
                const Icon = g.icon;
                const allOn = g.perms.every((p) => isOn(p.key));
                return (
                  <div key={g.title} className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => toggleGroup(g)}
                      className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/5"
                    >
                      <Icon className="h-[18px] w-[18px] text-[var(--bookinaja-600)]" />
                      <span className="flex-1 text-sm font-extrabold text-slate-950 dark:text-white">{g.title}</span>
                      <span className={cn("text-xs font-bold", allOn ? "text-[var(--bookinaja-600)]" : "text-slate-400")}>
                        {allOn ? "Semua" : "Pilih semua"}
                      </span>
                    </button>
                    <div className="border-t border-slate-200 dark:border-white/10">
                      {g.perms.map((p) => {
                        const locked = Boolean(impliedBy(p.key));
                        return (
                          <label
                            key={p.key}
                            className={cn(
                              "flex items-center gap-3 px-3.5 py-2.5 transition",
                              locked ? "cursor-default" : "cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5",
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm text-slate-700 dark:text-slate-200">{p.label}</span>
                              {locked && (
                                <span className="block text-[11px] text-slate-400">Termasuk dalam laporan keuangan & operasional</span>
                              )}
                            </span>
                            <Switch checked={isOn(p.key)} disabled={locked} onCheckedChange={(v) => toggle(p.key, v)} />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <DialogFooter className="m-0 shrink-0 rounded-none border-t border-slate-200 px-4 py-4 dark:border-white/10 sm:px-6">
          <Button
            onClick={save}
            disabled={busy}
            className="h-12 w-full rounded-[14px] bg-[var(--bookinaja-600)] text-base font-bold text-white hover:bg-[var(--bookinaja-700)]"
          >
            {busy ? "Menyimpan…" : isEdit ? "Simpan peran" : "Buat peran"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <ConfirmDelete
        open={confirm}
        title="Hapus peran?"
        body={`Peran "${existing?.name ?? ""}" akan dihapus. Staff dengan peran ini bisa kehilangan akses.`}
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      />
    </Dialog>
  );
}
