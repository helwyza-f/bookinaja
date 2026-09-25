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
  created_at: string;
};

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

export type Lead = {
  id: string;
  contact_id?: string;
  name: string;
  phone: string;
  source: string;
  stage: LeadStage;
  owner_admin: string;
  converted_tenant_id?: string;
  note: string;
  last_activity_at?: string;
  created_at: string;
};

export type LeadStage = "new" | "contacted" | "demo" | "trial" | "won" | "lost";

export const LEAD_STAGES: { key: LeadStage; label: string }[] = [
  { key: "new", label: "Baru" },
  { key: "contacted", label: "Dihubungi" },
  { key: "demo", label: "Demo" },
  { key: "trial", label: "Trial" },
  { key: "won", label: "Menang" },
  { key: "lost", label: "Kalah" },
];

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

export async function listLeads(stage?: LeadStage): Promise<Lead[]> {
  const { data } = await api.get("/platform/leads", {
    params: stage ? { stage } : {},
  });
  return data.leads ?? [];
}

export async function createLead(payload: {
  name?: string;
  phone?: string;
  source?: string;
  note?: string;
  owner_admin?: string;
}): Promise<{ id: string }> {
  const { data } = await api.post("/platform/leads", payload);
  return data;
}

export async function patchLead(
  id: string,
  payload: { stage?: LeadStage; owner_admin?: string; note?: string },
): Promise<void> {
  await api.patch(`/platform/leads/${id}`, payload);
}

export async function convertLead(
  id: string,
  tenantId: string,
): Promise<void> {
  await api.post(`/platform/leads/${id}/convert`, { tenant_id: tenantId });
}
