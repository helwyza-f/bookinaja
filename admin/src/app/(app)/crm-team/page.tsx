"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import Link from "next/link";
import { KeyRound, ListChecks, Loader2, Pencil, Plus, RefreshCw, Target, UserCheck, UsersRound } from "lucide-react";
import { archivePICMember, autoAssign, createPICMember, getPICDashboard, listPICMembers, setAutoDistribution, updatePICMember, type PICMember, type PICMemberInput, type PICRole, type PICStatus } from "@/lib/crm-team";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const PERMISSIONS = [
  ["leads.read", "Lihat leads"], ["leads.update", "Edit & follow-up"],
  ["leads.assign", "Assign PIC"], ["reports.read", "Lihat laporan"],
  ["team.manage", "Kelola tim"],
] as const;

const emptyForm: PICMemberInput = {
  name: "", email: "", role: "agent", permission_keys: ["leads.read", "leads.update"],
  status: "active", supervisor_id: undefined, monthly_target: 0, round_robin_enabled: true,
  password: "",
};

function formatMinutes(value: number) {
  if (!value) return "-";
  if (value < 60) return `${Math.round(value)} mnt`;
  return `${(value / 60).toFixed(1)} jam`;
}

export default function CRMTeamPage() {
  const { data: members = [], mutate: mutateMembers } = useSWR("crm-pic-members", listPICMembers);
  const { data: dashboard, mutate: mutateDashboard } = useSWR("crm-pic-dashboard", getPICDashboard);
  const [editing, setEditing] = useState<PICMember | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const active = members.filter((member) => member.status === "active").length;
  const totalActiveLeads = (dashboard?.members ?? []).reduce((sum, member) => sum + member.active_leads, 0);
  const wonThisMonth = (dashboard?.members ?? []).reduce((sum, member) => sum + member.won_this_month, 0);
  const averageConversion = useMemo(() => {
    const rows = (dashboard?.members ?? []).filter((member) => member.total_leads > 0);
    return rows.length ? rows.reduce((sum, member) => sum + member.conversion_rate, 0) / rows.length : 0;
  }, [dashboard]);

  function refresh() { mutateMembers(); mutateDashboard(); }

  async function toggleAuto(enabled: boolean) {
    setBusy(true);
    try { await setAutoDistribution(enabled); toast.success(enabled ? "Distribusi otomatis diaktifkan" : "Distribusi otomatis dimatikan"); refresh(); }
    catch { toast.error("Gagal mengubah pengaturan distribusi"); }
    finally { setBusy(false); }
  }

  async function distributeNow() {
    setBusy(true);
    try { const count = await autoAssign(); toast.success(count ? `${count} lead berhasil dibagikan` : "Tidak ada lead tanpa PIC"); refresh(); }
    catch { toast.error("Distribusi lead gagal"); }
    finally { setBusy(false); }
  }

  async function archive(member: PICMember) {
    if (!window.confirm(`Nonaktifkan ${member.name}? Lead aktifnya dilepas ke pool agar bisa dibagikan ulang; lead won/lost tetap tersimpan.`)) return;
    try { const released = await archivePICMember(member.id); toast.success(released ? `PIC dinonaktifkan · ${released} lead dilepas ke pool` : "PIC dinonaktifkan"); refresh(); }
    catch { toast.error("Gagal menonaktifkan PIC"); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold">Tim CRM & PIC</h1><p className="text-sm text-muted-foreground">Kelola anggota sales, target, permission, workload, dan distribusi lead.</p></div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={distributeNow} disabled={busy}><RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />Bagikan lead kosong</Button>
          <Button onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" />Tambah PIC</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={UsersRound} label="PIC aktif" value={active} />
        <Metric icon={UserCheck} label="Lead aktif" value={totalActiveLeads} />
        <Metric icon={Target} label="Won bulan ini" value={wonThisMonth} />
        <Metric icon={Target} label="Rata-rata konversi" value={`${averageConversion.toFixed(1)}%`} />
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div><div className="font-medium">Distribusi round-robin otomatis</div><p className="text-sm text-muted-foreground">Lead baru dibagikan bergiliran ke PIC aktif yang mengizinkan round-robin.</p></div>
        <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
          <input type="checkbox" className="h-5 w-5 accent-primary" checked={dashboard?.auto_distribution_enabled ?? false} disabled={busy} onChange={(event) => toggleAuto(event.target.checked)} />
          {dashboard?.auto_distribution_enabled ? "Aktif" : "Nonaktif"}
        </label>
      </Card>

      <div className="rounded-md border">
        <Table><TableHeader><TableRow>
          <TableHead>Anggota</TableHead><TableHead>Role & supervisor</TableHead><TableHead>Status</TableHead>
          <TableHead>Workload</TableHead><TableHead>Follow-up</TableHead><TableHead>Won / Target</TableHead>
          <TableHead>Konversi</TableHead><TableHead>Respons</TableHead><TableHead className="text-right">Aksi</TableHead>
        </TableRow></TableHeader><TableBody>
          {members.map((member) => {
            const stat = (dashboard?.members ?? []).find((row) => row.id === member.id);
            const progress = member.monthly_target ? Math.min(100, ((stat?.won_this_month ?? 0) / member.monthly_target) * 100) : 0;
            return <TableRow key={member.id}>
              <TableCell><div className="flex items-center gap-1.5 font-medium">{member.name}{member.has_login && <KeyRound className="h-3 w-3 text-emerald-600" aria-label="Bisa login" />}</div><div className="text-xs text-muted-foreground">{member.email}</div></TableCell>
              <TableCell><Badge variant="outline">{member.role}</Badge>{member.supervisor_name && <div className="mt-1 text-xs text-muted-foreground">Supervisor: {member.supervisor_name}</div>}</TableCell>
              <TableCell><Badge variant={member.status === "active" ? "default" : "secondary"}>{member.status === "active" ? "Aktif" : member.status === "leave" ? "Cuti" : "Nonaktif"}</Badge>{member.round_robin_enabled && member.status === "active" && <div className="mt-1 text-[10px] text-emerald-600">Round-robin</div>}</TableCell>
              <TableCell>{stat?.active_leads ?? 0}<span className="text-xs text-muted-foreground"> aktif</span></TableCell>
              <TableCell>{stat?.followups_this_month ?? 0}<span className="text-xs text-muted-foreground"> bulan ini</span></TableCell>
              <TableCell><div className="text-sm">{stat?.won_this_month ?? 0} / {member.monthly_target || "-"}</div>{member.monthly_target > 0 && <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${progress}%` }} /></div>}</TableCell>
              <TableCell>{(stat?.conversion_rate ?? 0).toFixed(1)}%</TableCell>
              <TableCell>{formatMinutes(stat?.avg_response_minutes ?? 0)}</TableCell>
              <TableCell className="text-right"><Button asChild variant="ghost" size="icon" title={`Lihat lead ${member.name}`}><Link href={`/leads?pic=${encodeURIComponent(member.email)}`}><ListChecks className="h-4 w-4" /></Link></Button><Button variant="ghost" size="icon" onClick={() => setEditing(member)}><Pencil className="h-4 w-4" /></Button>{member.status !== "inactive" && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => archive(member)}>Nonaktifkan</Button>}</TableCell>
            </TableRow>;
          })}
          {!members.length && <TableRow><TableCell colSpan={9} className="h-28 text-center text-muted-foreground">Belum ada anggota PIC. Tambahkan anggota pertama untuk mulai distribusi lead.</TableCell></TableRow>}
        </TableBody></Table>
      </div>

      <PICDialog open={creating || Boolean(editing)} member={editing} members={members} onClose={() => { setCreating(false); setEditing(null); }} onSaved={() => { setCreating(false); setEditing(null); refresh(); }} />
    </div>
  );
}

function Metric({ icon: Icon, label, value }: { icon: typeof Target; label: string; value: string | number }) {
  return <Card className="p-4"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="h-4 w-4" />{label}</div><div className="mt-2 text-2xl font-semibold">{value}</div></Card>;
}

function PICDialog({ open, member, members, onClose, onSaved }: { open: boolean; member: PICMember | null; members: PICMember[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<PICMemberInput>(emptyForm);
  const [saving, setSaving] = useState(false);
  const key = member?.id ?? "new";

  return <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent key={key} className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" onOpenAutoFocus={() => setForm(member ? { name: member.name, email: member.email, role: member.role, permission_keys: member.permission_keys, status: member.status, supervisor_id: member.supervisor_id, monthly_target: member.monthly_target, round_robin_enabled: member.round_robin_enabled, password: "" } : emptyForm)}>
      <DialogHeader><DialogTitle>{member ? "Edit anggota PIC" : "Tambah anggota PIC"}</DialogTitle><DialogDescription>Email menjadi identitas assignment yang dipakai bersama oleh Leads dan WhatsApp Inbox.</DialogDescription></DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Nama" value={form.name} onChange={(name) => setForm((old) => ({ ...old, name }))} /><Field label="Email" type="email" value={form.email} onChange={(email) => setForm((old) => ({ ...old, email }))} /></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Choice label="Role" value={form.role} options={[["agent","Agent"],["supervisor","Supervisor"],["admin","Admin"]]} onChange={(role) => setForm((old) => ({ ...old, role: role as PICRole }))} />
          <Choice label="Status" value={form.status} options={[["active","Aktif"],["leave","Cuti"],["inactive","Nonaktif"]]} onChange={(status) => setForm((old) => ({ ...old, status: status as PICStatus }))} />
          <Field label="Target won/bulan" type="number" value={String(form.monthly_target)} onChange={(monthly_target) => setForm((old) => ({ ...old, monthly_target: Math.max(0, Number(monthly_target) || 0) }))} />
        </div>
        <Choice label="Supervisor" value={form.supervisor_id || "none"} options={[["none","Tanpa supervisor"], ...members.filter((row) => row.id !== member?.id && row.status !== "inactive").map((row) => [row.id,row.name] as [string,string])]} onChange={(supervisor_id) => setForm((old) => ({ ...old, supervisor_id: supervisor_id === "none" ? undefined : supervisor_id }))} />
        <div><Label className="text-xs">Permission</Label><div className="mt-2 grid gap-2 sm:grid-cols-2">{PERMISSIONS.map(([key,label]) => <label key={key} className="flex items-center gap-2 rounded-md border p-2 text-sm"><input type="checkbox" className="accent-primary" checked={form.permission_keys.includes(key)} onChange={(event) => setForm((old) => ({ ...old, permission_keys: event.target.checked ? [...old.permission_keys,key] : old.permission_keys.filter((item) => item !== key) }))} />{label}</label>)}</div></div>
        <label className="flex items-center gap-2 rounded-md border p-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={form.round_robin_enabled} onChange={(event) => setForm((old) => ({ ...old, round_robin_enabled: event.target.checked }))} />Ikut distribusi lead round-robin saat status aktif</label>
        <div className="grid gap-1">
          <Label className="text-xs">Password login {member?.has_login && <span className="text-emerald-600">· login aktif</span>}</Label>
          <Input type="password" autoComplete="new-password" value={form.password ?? ""} placeholder={member ? "Kosongkan jika tidak diubah" : "Min. 6 karakter (opsional)"} onChange={(event) => setForm((old) => ({ ...old, password: event.target.value }))} />
          <p className="text-[11px] text-muted-foreground">Isi untuk memberi akses login ke dev-admin bagi PIC ini (login pakai email di atas). Kosong = tanpa login.</p>
        </div>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={saving || !form.name.trim() || !form.email.trim()} onClick={async () => { setSaving(true); try { if (member) await updatePICMember(member.id,form); else await createPICMember(form); toast.success(member ? "PIC diperbarui" : "PIC ditambahkan"); onSaved(); } catch { toast.error("Gagal menyimpan PIC. Pastikan email belum dipakai."); } finally { setSaving(false); } }}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) { return <div className="grid gap-1"><Label className="text-xs">{label}</Label><Input type={type} value={value} onChange={(event) => onChange(event.target.value)} /></div>; }
function Choice({ label, value, options, onChange }: { label: string; value: string; options: readonly (readonly [string,string])[]; onChange: (value: string) => void }) { return <div className="grid gap-1"><Label className="text-xs">{label}</Label><Select value={value} onValueChange={onChange}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{options.map(([key,text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}</SelectContent></Select></div>; }
