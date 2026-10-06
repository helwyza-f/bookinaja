import api from "@/lib/api";

export type PICRole = "agent" | "supervisor" | "admin";
export type PICStatus = "active" | "leave" | "inactive";

export type PICMember = {
  id: string;
  name: string;
  email: string;
  role: PICRole;
  permission_keys: string[];
  status: PICStatus;
  supervisor_id?: string;
  supervisor_name?: string;
  monthly_target: number;
  round_robin_enabled: boolean;
  has_login?: boolean;
  last_assigned_at?: string;
};

export type PICMemberInput = Omit<
  PICMember,
  "id" | "supervisor_name" | "last_assigned_at" | "has_login"
> & { password?: string };

export type PICPerformance = {
  id: string;
  name: string;
  email: string;
  role: PICRole;
  status: PICStatus;
  monthly_target: number;
  active_leads: number;
  total_leads: number;
  won_this_month: number;
  lost_this_month: number;
  followups_this_month: number;
  conversion_rate: number;
  avg_response_minutes: number;
};

export async function listPICMembers(): Promise<PICMember[]> {
  const { data } = await api.get("/platform/crm/pic-members");
  return data.members ?? [];
}

export async function createPICMember(payload: PICMemberInput): Promise<void> {
  await api.post("/platform/crm/pic-members", payload);
}

export async function updatePICMember(id: string, payload: PICMemberInput): Promise<void> {
  await api.put(`/platform/crm/pic-members/${id}`, payload);
}

export async function archivePICMember(id: string): Promise<number> {
  const { data } = await api.delete(`/platform/crm/pic-members/${id}`);
  return data.released ?? 0;
}

export async function getPICDashboard(): Promise<{ members: PICPerformance[]; auto_distribution_enabled: boolean }> {
  const { data } = await api.get("/platform/crm/pic-dashboard");
  return {
    members: data?.members ?? [],
    auto_distribution_enabled: data?.auto_distribution_enabled ?? false,
  };
}

export async function setAutoDistribution(enabled: boolean): Promise<void> {
  await api.put("/platform/crm/pic-settings", { enabled });
}

export async function autoAssign(limit = 100): Promise<number> {
  const { data } = await api.post("/platform/crm/auto-assign", { limit });
  return data.assigned ?? 0;
}
