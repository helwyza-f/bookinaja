// Pendaftar baru yang belum mulai memakai + pengingat otomatisnya.
import api from "@/lib/api";

export type ActivationStage = "setup" | "publish" | "first_tx";

export type ActivationRow = {
  tenant_id: string;
  name: string;
  slug: string;
  app_mode: string;
  created_at: string;
  trial_end: string;
  owner_name: string;
  email: string;
  phone: string;
  chatted: boolean;
  opted_out: boolean;
  email_status: string;
  steps: string; // "d1,d4"
  stage: ActivationStage;
};

export type ActivationMessage = {
  step: string;
  subject: string;
  intro: string;
  body: string;
  button: string;
  push_title: string;
  push_body: string;
};

export type ActivationData = { items: ActivationRow[]; settings: { enabled: boolean; since?: string } };

export async function getActivation(): Promise<ActivationData> {
  const { data } = await api.get("/platform/activation");
  return { items: data.items ?? [], settings: data.settings ?? { enabled: false } };
}

export async function saveActivationEnabled(enabled: boolean): Promise<void> {
  await api.put("/platform/activation/settings", { enabled });
}

export async function getActivationPreview(stage: ActivationStage): Promise<ActivationMessage[]> {
  const { data } = await api.get("/platform/activation/preview", { params: { stage } });
  return data.messages ?? [];
}
