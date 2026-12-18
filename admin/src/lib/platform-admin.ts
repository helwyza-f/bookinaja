import api from "@/lib/api";

export type PlatformTenant = {
  id: string;
  name: string;
  slug: string;
  business_category?: string;
  business_type?: string;
  app_mode?: string; // booking_pos | booking_only | pos_only
  fnb_published?: boolean;
  plan?: string;
  subscription_status?: string;
  subscription_current_period_start?: string;
  subscription_current_period_end?: string;
  lifetime_deal?: boolean;
  address?: string;
  whatsapp_number?: string;
  instagram_url?: string;
  tiktok_url?: string;
  meta_title?: string;
  meta_description?: string;
  open_time?: string;
  close_time?: string;
  owner_name?: string;
  owner_email?: string;
  status?: "active" | "inactive" | "trial" | "suspended";
  customers_count?: number;
  bookings_count?: number;
  bookings_30d?: number;
  sales_count?: number;
  sales_30d?: number;
  resources_count?: number;
  transactions_count?: number;
  revenue?: number;
  last_activity?: string;
  created_at?: string;
  updated_at?: string;
  owner_registered_at?: string;
  is_published?: boolean;
  archived_at?: string | null;
  last_activity_at?: string | null;
  owner_workspace_count?: number;
  first_activity_at?: string;
  discovery_headline?: string;
  discovery_subheadline?: string;
  promo_label?: string;
  featured_image_url?: string;
  highlight_copy?: string;
  discovery_tags?: string[];
  discovery_badges?: string[];
  discovery_featured?: boolean;
  discovery_promoted?: boolean;
  discovery_priority?: number;
  promo_starts_at?: string | null;
  promo_ends_at?: string | null;
  discovery_impressions_30d?: number;
  discovery_clicks_30d?: number;
  discovery_ctr_30d?: number;
};

export type PlatformTenantDetail = PlatformTenant & {
  bookings_count?: number;
  subscription_revenue?: number;
  subscription_transactions_count?: number;
  booking_revenue?: number;
  booking_deductions?: number;
  booking_transactions_count?: number;
  subscription_current_period_start?: string;
  subscription_current_period_end?: string;
  lifetime_deal?: boolean;
  summary?: {
    subscription_summary?: {
      revenue?: number;
      transactions?: number;
      status?: string;
      current_period_start?: string;
      current_period_end?: string;
    };
    booking_summary?: {
      balance?: number;
      transactions?: number;
      customers?: number;
      bookings?: number;
      midtrans_logs?: number;
    };
  };
};

export type PlatformCustomer = {
  id: string;
  tenant_slug: string;
  tenant_name?: string;
  tenant_id?: string;
  name: string;
  phone?: string;
  email?: string;
  tier?: string;
  visits?: number;
  spend?: number;
  total_visits?: number;
  total_spent?: number;
  last_booking?: string;
  last_visit?: string;
  updated_at?: string;
  created_at?: string;
  account_status?: string;
  account_stage?: string;
  registration_source?: string;
  phone_verified_at?: string;
  email_verified_at?: string;
  last_login_method?: string;
  last_login_at?: string;
  profile_completed_at?: string;
  marketing_opt_in?: boolean;
  birth_date?: string;
  gender?: string;
  city?: string;
  province?: string;
  country_code?: string;
  tenant_count?: number;
  tenant_names?: string;
  interests?: string[];
  bookings_count?: number;
  orders_count?: number;
  favorites_count?: number;
};

export type PlatformCustomerTenant = {
  id: string;
  name: string;
  slug: string;
  business_category?: string;
  relationship?: string;
  last_activity?: string;
};

export type PlatformCustomerTransaction = {
  id: string;
  type: "booking" | "pos";
  tenant_id: string;
  tenant_name: string;
  status: string;
  payment_status: string;
  amount: number;
  paid_amount: number;
  created_at: string;
};

export type PlatformCustomer360 = {
  customer: PlatformCustomer;
  tenants: PlatformCustomerTenant[];
  transactions: PlatformCustomerTransaction[];
};

export type TenantDailyActivity = {
  date: string;
  bookings_count: number;
  pos_orders_count: number;
  transactions_count: number;
  booking_revenue: number;
  pos_revenue: number;
  revenue: number;
  new_customers: number;
};

export type PlatformOperationalSummary = {
  kpis: {
    active_tenants_7d: number;
    paying_tenants: number;
    mrr_month: number;
    gmv_30d: number;
    previous_gmv_30d: number;
  };
  actions: {
    follow_up_due: number;
    trials_ending: number;
    inactive_tenants: number;
    pending_payments: number;
    pending_withdrawals: number;
  };
  tenant_health: Array<{
    id: string; name: string; slug: string; plan: string;
    subscription_status: string; subscription_current_period_end?: string;
    last_activity_at?: string; transactions_7d: number; gmv_30d: number;
    customers_30d: number; health_score: number;
    health: "healthy" | "attention" | "inactive" | "not_started";
  }>;
  daily: Array<{ date: string; transactions: number; gmv: number }>;
  crm: { new_leads: number; contacted_today: number; demos: number; won_this_month: number };
};

export type PlatformTransaction = {
  db_id?: string;
  id: string;
  tenant_id?: string;
  tenant_slug: string;
  tenant_name?: string;
  source_type?: "subscription" | "booking" | "unknown";
  code?: string;
  order_id?: string;
  plan?: string;
  billing_interval?: string;
  amount: number;
  currency?: string;
  status: string;
  transaction_status?: string;
  created_at: string;
  updated_at?: string;
};

export type PlatformTenantBalance = {
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  owner_name: string;
  owner_email: string;
  balance: number;
  pending_credit: number;
  pending_debit: number;
  ledger_entries: number;
  last_ledger_at?: string;
};

export type MidtransNotificationLog = {
  id: string;
  tenant_id?: string;
  booking_id?: string;
  tenant_slug?: string;
  tenant_name?: string;
  source_type?: "subscription" | "booking" | "unknown";
  order_id: string;
  transaction_id?: string;
  transaction_status?: string;
  fraud_status?: string;
  payment_type?: string;
  gross_amount: number;
  signature_valid: boolean;
  processing_status: string;
  error_message?: string;
  received_at: string;
  processed_at?: string;
};

export type PlatformEmailLog = {
  id: string;
  provider: string;
  provider_message_id?: string;
  source?: string;
  event_key: string;
  template_key?: string;
  recipient: string;
  subject: string;
  status: string;
  error_message?: string;
  request_payload?: {
    to?: string[];
    subject?: string;
    html?: string;
    text?: string;
    reply_to?: string[];
    tags?: Record<string, string>;
  };
  tags?: Record<string, string>;
  sent_at?: string;
  created_at: string;
  updated_at?: string;
};

export type PaginatedResponse<T> = {
  items: T[];
  page: number;
  page_size: number;
  total: number;
};

export type PlatformRevenueBreakdown = {
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  owner_name: string;
  owner_email: string;
  revenue: number;
  paid_orders: number;
  pending_orders: number;
};

export type PlatformRevenuePoint = {
  period: string;
  revenue: number;
  cashflow: number;
  orders: number;
};

export type DiscoveryAnalyticsBucket = {
  bucket: string;
  impressions_30d: number;
  clicks_30d: number;
  ctr_30d: number;
};

export type DiscoveryAnalyticsSpotlight = {
  tenant_id?: string;
  tenant_name?: string;
  tenant_slug?: string;
  discovery_priority?: number;
  impressions_30d?: number;
  clicks_30d?: number;
  ctr_30d?: number;
};

export type PlatformDiscoveryAnalytics = {
  sections: DiscoveryAnalyticsBucket[];
  card_variants: DiscoveryAnalyticsBucket[];
  top_featured: DiscoveryAnalyticsSpotlight;
  underperforming_promoted: DiscoveryAnalyticsSpotlight;
};

export type PlatformDiscoveryFeedSetting = {
  enable_discovery_posts: boolean;
  updated_at?: string;
};

export type PlatformPaymentGatewaySetting = {
  active_gateway: "midtrans";
  midtrans_configured: boolean;
  updated_at?: string;
};

export type PlatformPlanFeatureSettings = {
  plans: Record<string, string[]>;
  updated_at?: string;
};

export type TenantGrowthSettings = {
  enable_discovery_posts: boolean;
};

type TenantDetailEnvelope = {
  tenant?: PlatformTenantDetail;
  summary?: PlatformTenantDetail["summary"];
};

const mockTenants: PlatformTenant[] = [
  {
    id: "tenant_001",
    name: "Bookinaja Playzone",
    slug: "playzone",
    owner_email: "owner@playzone.id",
    status: "active",
    customers_count: 428,
    transactions_count: 1842,
    revenue: 125400000,
    last_activity: "2 menit lalu",
  },
  {
    id: "tenant_002",
    name: "Mini Golf Arena",
    slug: "minigolf",
    owner_email: "admin@minigolf.id",
    status: "trial",
    customers_count: 114,
    transactions_count: 312,
    revenue: 28750000,
    last_activity: "18 menit lalu",
  },
];

const mockTransactions: PlatformTransaction[] = [
  { id: "txn_001", tenant_slug: "playzone", code: "BKJ-20260417-01", amount: 180000, status: "settlement", created_at: "2026-04-17T08:15:00Z" },
  { id: "txn_002", tenant_slug: "minigolf", code: "BKJ-20260417-02", amount: 90000, status: "pending", created_at: "2026-04-17T07:40:00Z" },
];

async function safeGet<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await api.get(url);
    const body = res.data;
    // API kadang membungkus payload dalam { data: ... } dan mengirim
    // { "data": null } saat kosong. Unwrap lalu jatuh ke fallback bila null,
    // supaya pemanggil yang mengharapkan array/objek tidak menerima envelope.
    const payload =
      body && typeof body === "object" && !Array.isArray(body) && "data" in body
        ? (body as { data: unknown }).data
        : body;
    return (payload ?? fallback) as T;
  } catch {
    return fallback;
  }
}

async function safeGetPage<T>(url: string, fallback: PaginatedResponse<T>): Promise<PaginatedResponse<T>> {
  try {
    const res = await api.get(url);
    const payload = res.data?.data ?? res.data ?? {};
    const meta = res.data?.meta ?? {};
    if (Array.isArray(payload)) {
      return {
        items: payload as T[],
        page: Number(meta.page || fallback.page),
        page_size: Number(meta.page_size || fallback.page_size),
        total: Number(meta.total || fallback.total),
      };
    }
    if (payload && typeof payload === "object" && "items" in payload) {
      return payload as PaginatedResponse<T>;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export async function getPlatformSummary() {
  const res = await api.get("/platform/summary");
  return (res.data?.data ?? res.data) as PlatformOperationalSummary;
}

export function getPlatformTenants() {
  return safeGet<PlatformTenant[]>("/platform/tenants", mockTenants);
}

export function updatePlatformTenantDiscovery(
  tenantId: string,
  payload: Partial<PlatformTenant>,
) {
  return api.patch(`/platform/tenants/${tenantId}/discovery`, payload);
}

export function getPlatformDiscoveryAnalytics() {
  return safeGet<PlatformDiscoveryAnalytics>("/platform/discovery/analytics", {
    sections: [],
    card_variants: [],
    top_featured: {},
    underperforming_promoted: {},
  });
}

export function getPlatformDiscoveryFeedSetting() {
  return safeGet<PlatformDiscoveryFeedSetting>("/platform/discovery-feed/settings", {
    enable_discovery_posts: false,
  });
}

export function updatePlatformDiscoveryFeedSetting(enableDiscoveryPosts: boolean) {
  return api.patch("/platform/discovery-feed/settings", {
    enable_discovery_posts: enableDiscoveryPosts,
  });
}

// Workspace dianggap "tidak aktif" bila belum publish & tak ada aktivitas
// (booking/transaksi) dalam DORMANT_DAYS hari, atau namanya kosong.
export const DORMANT_DAYS = 14;

export function tenantFlags(t: PlatformTenant) {
  const archived = Boolean(t.archived_at);
  const last = t.last_activity_at || t.created_at;
  const idleDays = last ? (Date.now() - new Date(last).getTime()) / 86_400_000 : Infinity;
  const nameless = !String(t.name || "").trim();
  const dormant = !archived && !t.is_published && (nameless || idleDays >= DORMANT_DAYS);
  return { archived, dormant, nameless, duplicateOwner: (t.owner_workspace_count ?? 0) > 1 };
}

export function unarchivePlatformTenant(tenantId: string) {
  return api.post(`/platform/tenants/${tenantId}/unarchive`);
}

export type TenantSubscriptionHistory = {
  orders: {
    order_id: string;
    plan: string;
    billing_interval: string;
    amount: number;
    status: string;
    payment_method: string;
    payment_type: string;
    created_at: string;
    reviewed_at?: string | null;
  }[];
  admin_changes: { action: string; metadata?: Record<string, unknown>; created_at: string }[];
};

export async function getPlatformTenantSubscriptions(tenantId: string) {
  const res = await api.get<{ data: TenantSubscriptionHistory }>(`/platform/tenants/${tenantId}/subscriptions`);
  return res.data.data;
}

/** periodEnd = "YYYY-MM-DD" (akhir hari WIB). */
export function setPlatformTenantPeriodEnd(tenantId: string, periodEnd: string) {
  return api.patch(`/platform/tenants/${tenantId}/subscription/period`, { period_end: periodEnd });
}

export function setPlatformTenantPlan(
  tenantId: string,
  plan: "free" | "trial" | "starter" | "pro" | "lifetime",
) {
  return api.patch(`/platform/tenants/${tenantId}/subscription`, { plan });
}

export function getPlatformPaymentGateway() {
  return safeGet<PlatformPaymentGatewaySetting>("/platform/payment-gateway", {
    active_gateway: "midtrans",
    midtrans_configured: false,
  });
}

export function updatePlatformPaymentGateway(activeGateway: "midtrans") {
  return api.patch("/platform/payment-gateway", {
    active_gateway: activeGateway,
  });
}

export type SupportSetting = { support_whatsapp: string };

export function getPlatformSupportSetting() {
  return safeGet<SupportSetting>("/platform/support-settings", {
    support_whatsapp: "",
  });
}

export async function updatePlatformSupportSetting(supportWhatsapp: string) {
  const res = await api.put("/platform/support-settings", {
    support_whatsapp: supportWhatsapp,
  });
  return res.data as SupportSetting;
}

export type MasterKeyStatus = { enabled: boolean; updated_at: string };

export function getPlatformMasterKey() {
  return safeGet<MasterKeyStatus>("/platform/master-key", {
    enabled: false,
    updated_at: "",
  });
}

export async function setPlatformMasterKey(key: string) {
  const res = await api.put("/platform/master-key", { key });
  return (res.data?.status ?? res.data) as MasterKeyStatus;
}

export async function disablePlatformMasterKey() {
  await api.delete("/platform/master-key");
}

// Upload aset platform (gambar) → mengembalikan URL publik.
export async function uploadPlatformImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const res = await api.post("/platform/upload", form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return String(res.data?.url || "");
}

export function getPlatformPlanFeatures() {
  return safeGet<PlatformPlanFeatureSettings>("/platform/plan-features", {
    plans: {
      trial: [],
      starter: [],
      pro: [],
      scale: [],
    },
  });
}

export function updatePlatformPlanFeatures(plans: Record<string, string[]>) {
  return api.patch("/platform/plan-features", { plans });
}

export function getTenantGrowthSettings() {
  return safeGet<TenantGrowthSettings>("/admin/growth/settings", {
    enable_discovery_posts: false,
  });
}

export function getPlatformTenantDetail(tenantId: string) {
  return safeGet<PlatformTenantDetail>(`/platform/tenants/${tenantId}`, {
    id: tenantId,
    name: "",
    slug: "",
  }).then((res) => {
    const envelope = res as PlatformTenantDetail & TenantDetailEnvelope;
    const tenant = envelope.tenant ?? envelope;
    const summary = envelope.summary;
    // Endpoint detail mengirim tenant_id/tenant_name/tenant_slug; petakan ke
    // id/name/slug agar seragam dengan tipe PlatformTenant.
    const alias = tenant as unknown as {
      tenant_id?: string;
      tenant_name?: string;
      tenant_slug?: string;
    };
    return {
      ...tenant,
      id: tenant.id ?? alias.tenant_id ?? tenantId,
      name: tenant.name ?? alias.tenant_name ?? "",
      slug: tenant.slug ?? alias.tenant_slug ?? "",
      summary,
      subscription_revenue:
        summary?.subscription_summary?.revenue ?? tenant.subscription_revenue,
      subscription_transactions_count:
        summary?.subscription_summary?.transactions ?? tenant.subscription_transactions_count,
      booking_revenue: summary?.booking_summary?.balance ?? tenant.booking_revenue,
      booking_transactions_count:
        summary?.booking_summary?.transactions ?? tenant.booking_transactions_count,
      bookings_count: summary?.booking_summary?.bookings ?? tenant.bookings_count,
    } as PlatformTenantDetail;
  });
}

export function getPlatformTenantCustomers(tenantId: string) {
  return safeGet<PlatformCustomer[]>(`/platform/tenants/${tenantId}/customers`, []);
}

export function getPlatformTenantDailyActivity(tenantId: string, days: 30 | 90 = 30) {
  return safeGet<TenantDailyActivity[]>(
    `/platform/tenants/${tenantId}/activity/daily?days=${days}`,
    [],
  );
}

export function getPlatformTenantTransactions(tenantId: string) {
  return safeGet<PaginatedResponse<PlatformTransaction>>(
    `/platform/tenants/${tenantId}/transactions?page=1&page_size=25`,
    { items: [], page: 1, page_size: 25, total: 0 },
  ).then((res) => res.items ?? res);
}

export function getPlatformTenantTransactionsPage(tenantId: string, page = 1, pageSize = 25) {
  const search = new URLSearchParams();
  search.set("page", String(page));
  search.set("page_size", String(pageSize));
  return safeGetPage<PlatformTransaction>(
    `/platform/tenants/${tenantId}/transactions?${search.toString()}`,
    { items: [], page, page_size: pageSize, total: 0 },
  );
}

export function getPlatformTenantNotifications(tenantId: string, limit = 100) {
  return safeGet<PaginatedResponse<MidtransNotificationLog>>(
    `/platform/tenants/${tenantId}/notif-history?page=1&page_size=${limit}`,
    { items: [], page: 1, page_size: limit, total: 0 },
  ).then((res) => res.items ?? res);
}

export function getPlatformTenantNotificationsPage(tenantId: string, page = 1, pageSize = 25) {
  const search = new URLSearchParams();
  search.set("page", String(page));
  search.set("page_size", String(pageSize));
  return safeGetPage<MidtransNotificationLog>(
    `/platform/tenants/${tenantId}/notif-history?${search.toString()}`,
    { items: [], page, page_size: pageSize, total: 0 },
  );
}

export function getPlatformCustomers() {
  return safeGet<PlatformCustomer[]>("/platform/customers", []).then((items) =>
    (Array.isArray(items) ? items : []).map((item) => ({
      ...item,
      visits: item.visits ?? item.total_visits ?? 0,
      spend: item.spend ?? item.total_spent ?? 0,
    })),
  );
}

export function getPlatformCustomerDetail(customerId: string) {
  return safeGet<PlatformCustomer360>(`/platform/customers/${customerId}`, {
    customer: { id: customerId, tenant_slug: "", name: "" },
    tenants: [],
    transactions: [],
  });
}

export function getPlatformTransactions() {
  return safeGet<PaginatedResponse<PlatformTransaction>>("/platform/transactions", {
    items: mockTransactions,
    page: 1,
    page_size: mockTransactions.length,
    total: mockTransactions.length,
  }).then((res) => {
    const items = (res as PaginatedResponse<PlatformTransaction>)?.items ?? res;
    return Array.isArray(items) ? items : [];
  });
}

export function getPlatformTransactionsPage(page = 1, pageSize = 25) {
  const search = new URLSearchParams();
  search.set("page", String(page));
  search.set("page_size", String(pageSize));
  return safeGetPage<PlatformTransaction>(
    `/platform/transactions?${search.toString()}`,
    { items: mockTransactions, page, page_size: pageSize, total: mockTransactions.length },
  );
}

export function getPlatformRevenue(params?: { tenant?: string; from?: string; to?: string }) {
  const search = new URLSearchParams();
  if (params?.tenant) search.set("tenant", params.tenant);
  if (params?.from) search.set("from", params.from);
  if (params?.to) search.set("to", params.to);
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return safeGet<Record<string, number>>(`/platform/revenue${suffix}`, {
    revenue: 0,
    pending_cashflow: 0,
    transactions: 0,
    paid_transactions: 0,
    pending_transactions: 0,
  });
}

export function getPlatformRevenueBreakdown(params?: { from?: string; to?: string }) {
  const search = new URLSearchParams();
  if (params?.from) search.set("from", params.from);
  if (params?.to) search.set("to", params.to);
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return safeGet<PlatformRevenueBreakdown[]>(`/platform/revenue/breakdown${suffix}`, []);
}

export function getPlatformRevenueTimeseries(params?: {
  tenant?: string;
  interval?: "week" | "month";
  from?: string;
  to?: string;
}) {
  const search = new URLSearchParams();
  if (params?.tenant) search.set("tenant", params.tenant);
  if (params?.interval) search.set("interval", params.interval);
  if (params?.from) search.set("from", params.from);
  if (params?.to) search.set("to", params.to);
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return safeGet<PlatformRevenuePoint[]>(`/platform/revenue/timeseries${suffix}`, []);
}

export function getPlatformRevenueCSVUrl(params?: { tenant?: string; from?: string; to?: string }) {
  const search = new URLSearchParams();
  if (params?.tenant) search.set("tenant", params.tenant);
  if (params?.from) search.set("from", params.from);
  if (params?.to) search.set("to", params.to);
  return `/platform/revenue/export${search.toString() ? `?${search.toString()}` : ""}`;
}

export function getPlatformTenantBalances() {
  return safeGet<PlatformTenantBalance[]>("/platform/tenants/balances", []);
}

export function getPlatformTenantBalance(tenantId: string) {
  return safeGet<PlatformTenantBalance>(`/platform/tenants/${tenantId}/balance`, {
    tenant_id: tenantId,
    tenant_slug: "",
    tenant_name: "",
    owner_name: "",
    owner_email: "",
    balance: 0,
    pending_credit: 0,
    pending_debit: 0,
    ledger_entries: 0,
  });
}

export function getMidtransNotificationLogs(params?: { tenant?: string; limit?: number }) {
  const search = new URLSearchParams();
  if (params?.tenant) search.set("tenant", params.tenant);
  if (params?.limit) search.set("limit", String(params.limit));
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return safeGet<MidtransNotificationLog[]>(`/platform/midtrans-notifications${suffix}`, []);
}

export function getPlatformEmailLogsPage(params?: {
  page?: number;
  pageSize?: number;
  eventKey?: string;
  status?: string;
  q?: string;
}) {
  const page = params?.page ?? 1;
  const pageSize = params?.pageSize ?? 25;
  const search = new URLSearchParams();
  search.set("page", String(page));
  search.set("page_size", String(pageSize));
  if (params?.eventKey && params.eventKey !== "all") search.set("event_key", params.eventKey);
  if (params?.status && params.status !== "all") search.set("status", params.status);
  if (params?.q) search.set("q", params.q);
  return safeGetPage<PlatformEmailLog>(
    `/platform/emails/logs?${search.toString()}`,
    { items: [], page, page_size: pageSize, total: 0 },
  );
}

export function sendPlatformEmail(payload: {
  to: string[];
  subject: string;
  html?: string;
  text?: string;
  event_key?: string;
  template_key?: string;
  source?: string;
  tags?: Record<string, string>;
}) {
  return api.post("/platform/emails/send", payload);
}

export type PlatformWithdrawal = {
  id?: string;
  tenant_slug?: string;
  tenant_name?: string;
  amount?: number;
  status?: string;
  note?: string;
  created_at?: string;
};

export function getReferralWithdrawals(status = "pending") {
  return safeGet<PlatformWithdrawal[]>(
    `/platform/referral-withdrawals?status=${encodeURIComponent(status)}`,
    [],
  );
}

export function updateReferralWithdrawal(id: string, status: string) {
  return api.patch(`/platform/referral-withdrawals/${id}`, { status });
}

// =============================================================================
// REFERRAL V2 (bonus bulan langganan dua arah)
// =============================================================================

export type ReferralProgramSettings = {
  enabled: boolean;
  referrer_months: number;
  referred_months: number;
  yearly_cap: number;
};

export type PlatformReferralItem = {
  referred_id: string;
  referred_name: string;
  referred_slug: string;
  referrer_id: string;
  referrer_name: string;
  referrer_code: string;
  source: "signup" | "claim" | "admin" | string;
  assigned_by: string | null;
  created_at: string;
  subscription_status: string;
  credit_status: "applied" | "pending" | "capped" | "repeat" | null;
  credit_months: number | null;
  rewarded_at: string | null;
};

export type PlatformReferralList = {
  items: PlatformReferralItem[];
  stats: { attributed: number; paid: number; months_applied: number; months_pending: number; capped: number };
  settings: ReferralProgramSettings;
};

export async function getPlatformReferrals(q = "", status = "") {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  const res = await api.get(`/platform/referrals?${params.toString()}`);
  return res.data as PlatformReferralList;
}

export function assignPlatformReferral(tenantId: string, code: string) {
  return api.post("/platform/referrals/assign", { tenant_id: tenantId, code });
}

export async function updateReferralProgramSettings(input: ReferralProgramSettings) {
  const res = await api.put("/platform/referrals/settings", input);
  return res.data as ReferralProgramSettings;
}

// =============================================================================
// PLAN PRICING (harga langganan bulanan/tahunan)
// =============================================================================

export type PlanPricingEntry = { monthly: number; annual: number };
export type PlanPricing = {
  plans: Record<string, PlanPricingEntry>;
  updated_at?: string;
};

export function getPlanPricing() {
  return safeGet<PlanPricing>("/platform/plan-pricing", { plans: {} });
}

export function updatePlanPricing(plans: Record<string, PlanPricingEntry>) {
  return api.patch("/platform/plan-pricing", { plans });
}

// =============================================================================
// BILLING LIFECYCLE - durasi trial & ambang eskalasi grace (period/phase)
// =============================================================================
export type BillingLifecycle = {
  trial_days: number;
  grace_friction_day: number;
  grace_lock_day: number;
  updated_at?: string;
};

export function getBillingLifecycle() {
  return safeGet<BillingLifecycle>("/platform/billing-lifecycle", {
    trial_days: 60,
    grace_friction_day: 8,
    grace_lock_day: 15,
  });
}

export function updateBillingLifecycle(payload: {
  trial_days: number;
  grace_friction_day: number;
  grace_lock_day: number;
}) {
  return api.patch("/platform/billing-lifecycle", payload);
}

// =============================================================================
// OTP LOGS
// =============================================================================

export type OtpLog = {
  id: string;
  channel: string;
  scope: string;
  phone: string;
  recipient: string;
  status: string;
  error_message: string;
  created_at: string;
};

export function getOtpLogsPage(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
  q?: string;
}) {
  const page = params?.page ?? 1;
  const pageSize = params?.pageSize ?? 25;
  const search = new URLSearchParams();
  search.set("page", String(page));
  search.set("page_size", String(pageSize));
  if (params?.status && params.status !== "all") search.set("status", params.status);
  if (params?.q) search.set("q", params.q);
  return safeGetPage<OtpLog>(`/platform/otp-logs?${search.toString()}`, {
    items: [],
    page,
    page_size: pageSize,
    total: 0,
  });
}

// =============================================================================
// BROADCAST NOTIFIKASI
// =============================================================================

export type BroadcastTarget =
  | "all_staff"
  | "tenant_staff"
  | "tenant_customers"
  | "customer";

export function broadcastNotification(payload: {
  target: BroadcastTarget;
  title: string;
  body?: string;
  tenant_id?: string;
  customer_id?: string;
  link?: string;
  image_url?: string;
}) {
  return api.post("/platform/notifications/broadcast", payload);
}

// =============================================================================
// EMAIL LOG DETAIL + RESEND
// =============================================================================

export function getEmailLog(id: string) {
  return safeGet<PlatformEmailLog | null>(`/platform/emails/logs/${id}`, null);
}

// =============================================================================
// APP VERSION (kontrol update mobile)
// =============================================================================

export type AppPlatformVersion = {
  latest_version: string;
  min_version: string;
  latest_build: number;
  min_build: number;
  store_url: string;
};
export type AppVersionConfig = {
  android: AppPlatformVersion;
  ios: AppPlatformVersion;
  message: string;
  updated_at?: string;
};

const emptyPlatform: AppPlatformVersion = {
  latest_version: "",
  min_version: "",
  latest_build: 0,
  min_build: 0,
  store_url: "",
};

export function getAppVersion() {
  return safeGet<AppVersionConfig>("/platform/app-version", {
    android: { ...emptyPlatform },
    ios: { ...emptyPlatform },
    message: "",
  });
}

export function updateAppVersion(cfg: AppVersionConfig) {
  return api.patch("/platform/app-version", cfg);
}

export type SubscriptionPaymentConfig = {
  gateway_enabled: boolean;
  gateway_is_sandbox: boolean;
};

export async function getSubscriptionPaymentConfig() {
  const res = await api.get<SubscriptionPaymentConfig>(
    "/platform/subscription-payment-config",
  );
  return res.data;
}

export async function updateSubscriptionPaymentConfig(
  cfg: SubscriptionPaymentConfig,
) {
  const res = await api.put<SubscriptionPaymentConfig>(
    "/platform/subscription-payment-config",
    cfg,
  );
  return res.data;
}

// --- Midtrans akun platform (tagihan langganan) ---
export type MidtransEnvView = {
  configured: boolean;
  server_key_masked: string;
  client_key: string;
};

export type PlatformMidtransSetting = {
  mode: "sandbox" | "production";
  sandbox: MidtransEnvView;
  production: MidtransEnvView;
  active_source: "db" | "env" | "none";
  env_fallback_set: boolean;
  encryption_ready: boolean;
};

export type MidtransKeyInput = {
  server_key?: string;
  client_key?: string;
  clear?: boolean;
};

export function getPlatformMidtrans() {
  return safeGet<PlatformMidtransSetting | null>("/platform/payment-gateway/midtrans", null);
}

export async function updatePlatformMidtrans(input: {
  mode?: "sandbox" | "production";
  sandbox?: MidtransKeyInput;
  production?: MidtransKeyInput;
}) {
  const res = await api.put("/platform/payment-gateway/midtrans", input);
  return (res.data?.data ?? res.data) as PlatformMidtransSetting;
}

export async function testPlatformMidtrans(mode: "sandbox" | "production") {
  const res = await api.post("/platform/payment-gateway/midtrans/test", { mode });
  return (res.data?.data ?? res.data) as { ok: boolean; message: string };
}

// --- Akun owner (accounts) ---
export type OwnerWorkspace = {
  workspace_id: string;
  tenant_id: string;
  name: string;
  slug: string;
  role: string;
  plan: string;
  subscription_status: string;
  subscription_current_period_end?: string | null;
  lifetime_deal?: boolean;
  archived_at?: string | null;
  sole_owner?: boolean;
  staff?: TenantStaff[];
};

export type OwnerAccount = {
  id: string;
  name: string;
  email: string;
  phone: string;
  google_linked: boolean;
  email_verified_at?: string | null;
  created_at: string;
  utm_source?: string;
  owned_count: number;
  member_count: number;
  workspaces: OwnerWorkspace[];
};

export function getPlatformOwners() {
  return safeGet<OwnerAccount[]>("/platform/owners", []);
}

export async function getPlatformOwner(accountId: string) {
  const res = await api.get(`/platform/owners/${accountId}`);
  return res.data?.data as OwnerAccount;
}

// Hapus PERMANEN. confirm = slug tenant.
export function deletePlatformTenant(tenantId: string, confirm: string) {
  return api.delete(`/platform/tenants/${tenantId}`, { data: { confirm } });
}

// Hapus akun + tenant yang ia miliki sendirian. confirm = email akun.
export async function deletePlatformOwner(accountId: string, confirm: string) {
  const res = await api.delete(`/platform/owners/${accountId}`, { data: { confirm } });
  return (res.data?.deleted_tenants ?? []) as string[];
}

export type TenantStaff = {
  id: string;
  name: string;
  email: string;
  role: string;
  role_name: string;
  google_linked: boolean;
  email_verified_at?: string | null;
  created_at: string;
  account_id?: string | null;
  phone?: string;
};

export function getPlatformTenantStaff(tenantId: string) {
  return safeGet<TenantStaff[]>(`/platform/tenants/${tenantId}/staff`, []);
}

export type TenantHealthStatus = "sticky" | "aktif" | "menurun" | "pasif" | "tidur" | "belum_pakai";

export type TenantHealthRow = {
  id: string;
  name: string;
  slug: string;
  plan?: string | null;
  subscription_state: string;
  app_mode: string;
  created_at: string;
  age_days: number;
  archived_at?: string | null;
  owner_name?: string | null;
  staff_count: number;
  active_staff_7d: number;
  tx_7d: number;
  tx_prev_7d: number;
  tx_28d: number;
  active_days_14: number;
  window_days_14: number;
  last_activity_at?: string | null;
  health: TenantHealthStatus;
};

export function getPlatformTenantHealth() {
  return safeGet<TenantHealthRow[]>("/platform/tenants/health", []);
}

export type TenantInsightPeriod = {
  key: string;
  bookings: number;
  bookings_cancelled: number;
  bookings_deleted: number;
  booking_value: number;
  customers: number;
  pos_orders: number;
  revenue_paid: number;
  transactions: number;
  active_days: number;
};

export type TenantInsight = {
  periods: Partial<Record<"today" | "d7" | "prev7" | "d30", TenantInsightPeriod>>;
  booking_sources: { online: number; admin: number; unknown?: number };
  staff: {
    id: string;
    name: string;
    role: string;
    actions_7d: number;
    actions_30d: number;
    last_active_at?: string | null;
  }[];
};

export function getPlatformTenantInsight(tenantId: string) {
  return safeGet<TenantInsight | null>(`/platform/tenants/${tenantId}/insight`, null);
}

// Notifikasi grup WhatsApp tim (Fonnte): registrasi, tenant baru, chat WABA.
export type OpsNotifyEvent = "register" | "tenant" | "waba_inbound" | "server_alert" | "referral";
export type OpsNotifySettings = {
  enabled: boolean;
  group_id: string;
  events: Record<OpsNotifyEvent, boolean>;
  waba_cooldown_minutes: number;
};

export function getOpsNotifySettings() {
  return safeGet<OpsNotifySettings>("/platform/ops-notify", {
    enabled: false,
    group_id: "",
    events: { register: true, tenant: true, waba_inbound: true, server_alert: true, referral: true },
    waba_cooldown_minutes: 30,
  });
}

export async function updateOpsNotifySettings(payload: OpsNotifySettings) {
  const res = await api.put("/platform/ops-notify", payload);
  return res.data as { message: string; settings: OpsNotifySettings };
}

export async function testOpsNotify(groupId: string) {
  const res = await api.post("/platform/ops-notify/test", { group_id: groupId });
  return res.data as { message: string };
}

// Pemantauan VPS (servermon): sampel tiap 5 menit, ambang peringatan → grup ops.
export type ServerSample = {
  bucket: string;
  sampled_at: string;
  cpu_count: number;
  cpu_pct: number;
  load1: number;
  load5: number;
  mem_total_mb: number;
  mem_available_mb: number;
  swap_used_mb: number;
  disk_total_gb: number;
  disk_used_pct: number;
};
export type ServerAlert = {
  id: number;
  metric: "mem_available" | "disk_used" | "load5" | "swap_used" | string;
  value: number;
  threshold: number;
  message: string;
  created_at: string;
};
export type ServerMonitorSettings = {
  alerts_enabled: boolean;
  mem_available_min_mb: number;
  disk_used_max_pct: number;
  load5_max: number;
  swap_used_max_mb: number;
  alert_cooldown_minutes: number;
  retention_days: number;
};
export type ServerMonitorOverview = {
  settings: ServerMonitorSettings;
  latest: ServerSample | null;
  series: ServerSample[];
  alerts: ServerAlert[];
  interval_minutes: number;
};
export type ServerRange = "24h" | "7d" | "30d";

export async function getServerMonitor(range: ServerRange) {
  const res = await api.get(`/platform/server-monitor?range=${range}`);
  return res.data as ServerMonitorOverview;
}

export async function updateServerMonitorSettings(payload: ServerMonitorSettings) {
  const res = await api.put("/platform/server-monitor/settings", payload);
  return res.data as { message: string; settings: ServerMonitorSettings };
}
