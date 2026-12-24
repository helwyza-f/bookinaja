import api from "@/lib/api";

// --- Types ---

export type WAAccount = {
  id: string;
  owner_type: string;
  waba_id: string;
  phone_number_id: string;
  display_phone: string;
  display_name: string;
  status: string;
  billing_mode: string;
  has_access_token: boolean;
  created_at: string;
};

export type WAContactStatus = "open" | "pending" | "resolved";

export const CONTACT_STATUSES: { key: WAContactStatus; label: string }[] = [
  { key: "open", label: "Terbuka" },
  { key: "pending", label: "Menunggu" },
  { key: "resolved", label: "Selesai" },
];

export type WAContact = {
  id: string;
  account_id: string;
  wa_phone: string;
  profile_name: string;
  status: WAContactStatus;
  assignee: string;
  tags: string[];
  unread_in: number;
  marketing_opt_out: boolean;
  source?: string; // website|ads|post|direct (chat pertama)
  source_detail?: string; // halaman (ref) / judul iklan
  last_read_at?: string;
  last_inbound_at?: string;
};

export type WAThread = {
  contact: WAContact;
  last_message: string;
  last_direction: string;
  last_at?: string;
  unread_in: number;
};

export type WANote = {
  id: string;
  contact_id: string;
  author: string;
  body: string;
  created_at: string;
};

export type WAMessage = {
  id: string;
  direction: "in" | "out";
  msg_type: string;
  body: string;
  template_name: string;
  category: string;
  status: string;
  error: string;
  media_id: string;
  media_mime: string;
  media_filename: string;
  media_url: string;
  auto_reply?: string; // ''|greeting = dikirim bot
  created_at: string;
};

// Label sumber chat untuk ditampilkan di inbox.
export function waSourceLabel(c: Pick<WAContact, "source" | "source_detail">): string {
  const d = c.source_detail ? ` · ${c.source_detail}` : "";
  switch (c.source) {
    case "website":
      return `Website${d}`;
    case "ads":
      return `Iklan${d}`;
    case "post":
      return `Postingan${d}`;
    case "direct":
      return "Chat langsung";
    case "signup":
      return "Pendaftar baru";
    case "outbound":
      return "Kita chat duluan";
    default:
      return "";
  }
}

// --- Bot balasan otomatis ---

export type WABotRule = { key: string; text: string };

export type WABotSettings = {
  greeting_enabled: boolean;
  greeting_default: string;
  greeting_by_source: WABotRule[];
  returning_after_days: number; // sapa ulang kontak lama (0 = tidak)
  call_permission_enabled?: boolean; // kirim tombol "izinkan ditelepon" setelah sapaan
  call_permission_text?: string;
  call_permission_mode?: "after_reply" | "greeting" | "off";
  missed_call_enabled?: boolean; // balas otomatis telepon yg tak terangkat
  missed_call_text?: string;
  welcome_enabled?: boolean; // sapa pendaftar baru yang belum pernah chat
  welcome_template?: string;
  welcome_since?: string;
};

export async function getWABotSettings(): Promise<WABotSettings> {
  const { data } = await api.get("/platform/wa/bot-settings");
  return data.settings;
}

export async function saveWABotSettings(s: WABotSettings): Promise<WABotSettings> {
  const { data } = await api.put("/platform/wa/bot-settings", s);
  return data.settings;
}

export type WAThreadFilter = {
  status?: WAContactStatus;
  assignee?: string;
  unread?: boolean;
  q?: string;
};

export type WATemplate = {
  name: string;
  language: string;
  status: string;
  category: string;
  body_text: string;
  param_count: number;
  param_samples?: string[];
};

export type LeadFit = "" | "high" | "medium" | "low";
export type LeadPriority = "" | "prioritize" | "research" | "nurture";
export type LeadAppMode = "" | "booking" | "pos" | "booking_pos";

export type Lead = {
  id: string;
  contact_id?: string;
  name: string;
  phone: string;
  phone_norm?: string;
  source: string;
  stage: LeadStage;
  owner_admin: string;
  owner_pic_id?: string;
  converted_tenant_id?: string;
  note: string;
  business_category?: string;
  app_mode?: LeadAppMode;
  city?: string;
  area?: string;
  fit?: LeadFit;
  priority?: LeadPriority;
  use_case?: string;
  source_url?: string;
  import_batch_id?: string;
  last_activity_at?: string;
  last_contacted_at?: string;
  last_contact_channel?: "call" | "whatsapp" | "";
  last_contact_outcome?: string;
  next_follow_up_at?: string;
  created_at: string;
  province?: string;
  rating?: number;
  review_count?: number;
  maps_url?: string;
  website?: string;
};

export type LeadStage = "new" | "contacted" | "demo" | "trial" | "won" | "lost";

export const LEAD_STAGES: { key: LeadStage; label: string }[] = [
  { key: "new", label: "Belum dihubungi" },
  { key: "contacted", label: "Sudah dihubungi" },
  { key: "demo", label: "Tertarik / demo" },
  { key: "trial", label: "Trial" },
  { key: "won", label: "Klien" },
  { key: "lost", label: "Tidak tertarik" },
];

export const LEAD_FITS: { key: LeadFit; label: string }[] = [
  { key: "high", label: "🔥 Panas" },
  { key: "medium", label: "Hangat" },
  { key: "low", label: "Dingin" },
];

export const LEAD_PRIORITIES: { key: LeadPriority; label: string }[] = [
  { key: "prioritize", label: "Prioritize" },
  { key: "research", label: "Research" },
  { key: "nurture", label: "Nurture" },
];

export const LEAD_APP_MODES: { key: LeadAppMode; label: string }[] = [
  { key: "booking_pos", label: "Booking + POS" },
  { key: "booking", label: "Booking" },
  { key: "pos", label: "POS Only" },
];

export type LeadFilter = {
  stage?: LeadStage;
  fit?: LeadFit;
  priority?: LeadPriority;
  city?: string;
  app_mode?: LeadAppMode;
  owner?: string;
  contact_id?: string;
  province?: string;
  batch_id?: string;
  q?: string;
  stale_days?: number;
  follow_up?: "due";
  limit?: number;
  offset?: number;
};

export type LeadStats = {
  by_stage: Record<string, number>;
  by_city: Record<string, number>;
  by_province?: Record<string, number>;
  batches?: { id: string; created_at: string; total: number; cities: string }[];
  total: number;
  stale: number;
  follow_up_due: number;
};

export type LeadImportRow = {
  name?: string;
  phone?: string;
  business_category?: string;
  app_mode?: string;
  city?: string;
  area?: string;
  fit?: string;
  priority?: string;
  use_case?: string;
  source_url?: string;
  province?: string;
  rating?: string;
  review_count?: string;
  maps_url?: string;
  website?: string;
};

export type LeadImportResult = {
  batch_id: string;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  messages?: string[];
};

// --- Telepon WhatsApp ---

export type WACall = {
  id: string;
  contact_id: string;
  wa_call_id: string;
  direction: "in" | "out";
  status: string; // ringing|accepted|rejected|completed|failed|missed
  started_by: string;
  duration: number;
  error: string;
  started_at?: string;
  ended_at?: string;
  created_at: string;
};

export type WACallPermission = {
  status: "no_permission" | "temporary" | "permanent" | string;
  expires_at?: number;
  can_call: boolean;
  can_request: boolean;
  window_open: boolean;
  request_blocked?: "window_closed" | "limit";
};

export async function getWACallPermission(contactId: string): Promise<WACallPermission> {
  const { data } = await api.get(`/platform/wa/threads/${contactId}/call-permission`);
  return data.permission;
}

export async function requestWACallPermission(contactId: string, text?: string): Promise<void> {
  await api.post(`/platform/wa/threads/${contactId}/call-permission`, { text });
}

export async function startWACall(contactId: string, sdp: string): Promise<WACall> {
  const { data } = await api.post(`/platform/wa/threads/${contactId}/calls`, { sdp });
  return data.call;
}

export async function waCallAction(
  waCallId: string,
  action: "pre_accept" | "accept" | "reject" | "terminate",
  sdp?: string,
): Promise<void> {
  await api.post(`/platform/wa/calls/${encodeURIComponent(waCallId)}/action`, { action, sdp });
}

// --- WhatsApp accounts ---

export async function listWAAccounts(): Promise<WAAccount[]> {
  const { data } = await api.get("/platform/wa/accounts");
  return data.accounts ?? [];
}

export async function saveWAAccount(payload: {
  waba_id: string;
  phone_number_id: string;
  display_phone?: string;
  display_name?: string;
  access_token?: string;
  app_secret?: string;
  verify_token?: string;
}): Promise<{ id: string }> {
  const { data } = await api.post("/platform/wa/accounts", payload);
  return data;
}

// --- Inbox ---

export async function listWAThreads(
  filter?: WAThreadFilter,
): Promise<WAThread[]> {
  const params: Record<string, string> = {};
  if (filter?.status) params.status = filter.status;
  if (filter?.assignee) params.assignee = filter.assignee;
  if (filter?.unread) params.unread = "1";
  if (filter?.q) params.q = filter.q;
  const { data } = await api.get("/platform/wa/threads", { params });
  return data.threads ?? [];
}

export async function getWAThread(contactId: string): Promise<{
  calls?: WACall[];
  contact: WAContact;
  messages: WAMessage[];
  notes: WANote[];
  window_open: boolean;
}> {
  const { data } = await api.get(`/platform/wa/threads/${contactId}`);
  return data;
}

export async function patchWAContact(
  contactId: string,
  payload: { status?: WAContactStatus; assignee?: string; tags?: string[] },
): Promise<void> {
  await api.patch(`/platform/wa/threads/${contactId}`, payload);
}

export async function markWAThreadRead(contactId: string): Promise<void> {
  await api.post(`/platform/wa/threads/${contactId}/read`, {});
}

export async function setWAOptOut(
  contactId: string,
  optOut: boolean,
): Promise<void> {
  await api.post(`/platform/wa/threads/${contactId}/opt-out`, {
    opt_out: optOut,
  });
}

export async function addWANote(
  contactId: string,
  body: string,
): Promise<{ note: WANote }> {
  const { data } = await api.post(`/platform/wa/threads/${contactId}/notes`, {
    body,
  });
  return data;
}

export async function replyWA(
  contactId: string,
  payload:
    | { kind?: "text"; body: string }
    | {
        kind: "template";
        template: string;
        lang?: string;
        category?: string;
        params?: string[];
      },
): Promise<{ message: WAMessage }> {
  const { data } = await api.post(
    `/platform/wa/threads/${contactId}/reply`,
    payload,
  );
  return data;
}

// fetchWAMediaObjectURL mengambil media (via Bearer auth) → object URL untuk
// dirender di <img>/<a>. Pemanggil wajib URL.revokeObjectURL saat unmount.
export async function fetchWAMediaObjectURL(mediaId: string): Promise<string> {
  const { data } = await api.get(`/platform/wa/media/${mediaId}`, {
    responseType: "blob",
  });
  return URL.createObjectURL(data as Blob);
}

// Buka percakapan ke nomor yang belum pernah chat. Belum mengirim apa pun.
export async function openWAThread(phone: string, name?: string): Promise<string> {
  const { data } = await api.post("/platform/wa/threads/open", { phone, name });
  return data.contact_id;
}

export async function listWATemplates(): Promise<WATemplate[]> {
  const { data } = await api.get("/platform/wa/templates");
  return data.templates ?? [];
}

export async function createWATemplate(payload: {
  name: string;
  language?: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  body: string;
  examples: string[];
}): Promise<{ id: string; status: string }> {
  const { data } = await api.post("/platform/wa/templates", payload);
  return data;
}

// --- Broadcast ---

export type BroadcastStatus =
  | "queued"
  | "running"
  | "done"
  | "canceled"
  | "failed";

export type WABroadcast = {
  id: string;
  name: string;
  template_name: string;
  template_lang: string;
  category: string;
  params: string[];
  status: BroadcastStatus;
  total: number;
  sent: number;
  failed: number;
  created_by: string;
  created_at: string;
  started_at?: string;
  finished_at?: string;
};

export type WABroadcastRecipient = {
  id: string;
  contact_id: string;
  wa_phone: string;
  status: "queued" | "sent" | "failed";
  wa_message_id: string;
  error: string;
  updated_at: string;
};

export type BroadcastAudience = { status?: WAContactStatus; tags?: string[] };

export async function listWABroadcasts(): Promise<WABroadcast[]> {
  const { data } = await api.get("/platform/wa/broadcasts");
  return data.broadcasts ?? [];
}

export async function getWABroadcast(id: string): Promise<{
  broadcast: WABroadcast;
  recipients: WABroadcastRecipient[];
}> {
  const { data } = await api.get(`/platform/wa/broadcasts/${id}`);
  return data;
}

export async function audienceCount(a: BroadcastAudience): Promise<number> {
  const params: Record<string, string> = {};
  if (a.status) params.status = a.status;
  if (a.tags?.length) params.tags = a.tags.join(",");
  const { data } = await api.get("/platform/wa/audience-count", { params });
  return data.count ?? 0;
}

export async function createWABroadcast(payload: {
  name?: string;
  template_name: string;
  template_lang?: string;
  category?: string;
  params?: string[];
  audience: BroadcastAudience;
}): Promise<{ id: string }> {
  const { data } = await api.post("/platform/wa/broadcasts", payload);
  return data;
}

export async function cancelWABroadcast(id: string): Promise<void> {
  await api.post(`/platform/wa/broadcasts/${id}/cancel`, {});
}

// --- Leads ---

export async function listLeadsPage(filter: LeadFilter = {}): Promise<{ leads: Lead[]; total: number }> {
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(filter)) {
    if (v !== undefined && v !== null && v !== "") params[k] = v as string | number;
  }
  const { data } = await api.get("/platform/leads", { params });
  return { leads: data.leads ?? [], total: data.total ?? 0 };
}

export async function listLeads(filter: LeadFilter = {}): Promise<Lead[]> {
  return (await listLeadsPage(filter)).leads;
}

export async function getLeadByContact(contactId: string): Promise<Lead | null> {
  const leads = await listLeads({ contact_id: contactId, limit: 1 });
  return leads[0] ?? null;
}

// --- Kaitan kontak WA ↔ lead ↔ tenant ---

export type LinkedTenant = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: "active" | "trial" | "suspended" | "inactive";
  period_end?: string;
};

export type LinkedLead = {
  lead_id: string;
  lead_name: string;
  source: string;
  stage: LeadStage;
  lead_created_at?: string;
  contact_id?: string;
  phone: string;
  unread_in: number;
  last_inbound_at?: string;
  linked: boolean; // false = baru cocok nomornya, belum ditautkan
};

export async function getContactTenants(contactId: string): Promise<LinkedTenant[]> {
  const { data } = await api.get("/platform/leads/links", { params: { contact_id: contactId } });
  return data.tenants ?? [];
}

export async function getTenantLeads(tenantId: string): Promise<LinkedLead[]> {
  const { data } = await api.get("/platform/leads/links", { params: { tenant_id: tenantId } });
  return data.leads ?? [];
}

export async function getLeadStats(): Promise<LeadStats> {
  const { data } = await api.get("/platform/leads/stats");
  return data;
}

export type LeadActivityType =
  | "assigned"
  | "stage_changed"
  | "outreach"
  | "note"
  | "converted";

export type LeadActivity = {
  id: string;
  event_type: LeadActivityType;
  from_value: string;
  to_value: string;
  actor_email: string;
  pic_name: string;
  created_at: string;
};

export async function listLeadActivities(
  leadId: string,
): Promise<LeadActivity[]> {
  const { data } = await api.get(`/platform/leads/${leadId}/activities`);
  return data.activities ?? [];
}

export async function importLeads(
  rows: LeadImportRow[],
  batchId?: string,
): Promise<LeadImportResult> {
  const { data } = await api.post("/platform/leads/import", { rows, batch_id: batchId });
  return data;
}

export async function createLead(payload: {
  name?: string;
  phone?: string;
  source?: string;
  note?: string;
  owner_admin?: string;
  business_category?: string;
  app_mode?: string;
  city?: string;
  area?: string;
  fit?: string;
  priority?: string;
  use_case?: string;
  source_url?: string;
}): Promise<{ id: string }> {
  const { data } = await api.post("/platform/leads", payload);
  return data;
}

export async function patchLead(
  id: string,
  payload: {
    stage?: LeadStage;
    owner_admin?: string;
    owner_pic_id?: string;
    note?: string;
    fit?: LeadFit;
    priority?: LeadPriority;
    business_category?: string;
    app_mode?: LeadAppMode;
    city?: string;
    area?: string;
    use_case?: string;
    source_url?: string;
  },
): Promise<void> {
  await api.patch(`/platform/leads/${id}`, payload);
}

export type OutreachOutcome =
  | "connected" | "no_answer" | "busy" | "callback"
  | "interested" | "not_interested" | "wrong_number";

export async function recordLeadOutreach(
  leadId: string,
  payload: {
    channel: "call" | "whatsapp";
    outcome: OutreachOutcome;
    remark?: string;
    next_follow_up_at?: string;
  },
): Promise<void> {
  await api.post(`/platform/leads/${leadId}/outreach`, payload);
}

// --- Tabel leads: satu status per lead, dihitung server ---

export type LeadStatus =
  | "reply"
  | "follow_up"
  | "interested"
  | "new"
  | "contacted"
  | "no_phone"
  | "trial"
  | "client"
  | "lost";

export type TableLead = Lead & {
  status: LeadStatus;
  category_group: string;
  handler: string;
  handler_name: string;
  last_remark: string;
  last_inbound_at?: string;
  last_inbound_text: string;
};

export type LeadTableFilter = {
  status?: LeadStatus;
  q?: string;
  city?: string;
  group?: string;
  handler?: string;
  fit?: LeadFit;
  batch_id?: string;
  contact_id?: string;
  limit?: number;
  offset?: number;
};

export type LeadTable = {
  leads: TableLead[];
  total: number;
  counts: Partial<Record<LeadStatus, number>>;
  cities: string[];
  groups: { name: string; types: string[] }[];
  handlers: { key: string; name: string }[];
  quota: number;
  done_today: number;
  ready_left: number;
  template: string;
};

export async function getLeadTable(filter: LeadTableFilter): Promise<LeadTable> {
  const params = Object.fromEntries(
    Object.entries(filter).filter(([, v]) => v !== undefined && v !== ""),
  );
  const { data } = await api.get("/platform/leads/table", { params });
  return data;
}

export async function setLeadPhone(id: string, phone: string): Promise<void> {
  await api.post(`/platform/leads/${id}/phone`, { phone });
}

export async function saveOutreachTemplate(template: string): Promise<void> {
  await api.put("/platform/leads/outreach-template", { template });
}

type SummaryCounts = {
  contacted: number;
  replied: number;
  interested: number;
  trial: number;
};

export type OutreachSummary = SummaryCounts & {
  days: number;
  ready_left: number;
  members: (SummaryCounts & { email: string; name: string })[];
};

export async function getOutreachSummary(
  days: number,
): Promise<OutreachSummary> {
  const { data } = await api.get("/platform/leads/outreach-summary", {
    params: { days },
  });
  return data;
}

export async function convertLead(
  id: string,
  tenantId: string,
): Promise<void> {
  await api.post(`/platform/leads/${id}/convert`, { tenant_id: tenantId });
}
