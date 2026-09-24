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

export type WAContact = {
  id: string;
  account_id: string;
  wa_phone: string;
  profile_name: string;
  last_inbound_at?: string;
};

export type WAThread = {
  contact: WAContact;
  last_message: string;
  last_direction: string;
  last_at?: string;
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
  created_at: string;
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

export async function listWAThreads(): Promise<WAThread[]> {
  const { data } = await api.get("/platform/wa/threads");
  return data.threads ?? [];
}

export async function getWAThread(
  contactId: string,
): Promise<{ contact: WAContact; messages: WAMessage[]; window_open: boolean }> {
  const { data } = await api.get(`/platform/wa/threads/${contactId}`);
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

export async function listWATemplates(): Promise<WATemplate[]> {
  const { data } = await api.get("/platform/wa/templates");
  return data.templates ?? [];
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
