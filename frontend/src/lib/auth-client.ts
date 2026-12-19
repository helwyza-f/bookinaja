import api from "@/lib/api";
import { setAccountAuthCookie, setAccountRefreshCookie, setAdminAuthCookie } from "@/lib/tenant-session";
import type { Attribution } from "@/lib/tracking";

type Account = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  // true = belum punya password sendiri (mis. daftar via Google).
  password_setup_required?: boolean;
};

type Workspace = {
  id: string;
  name: string;
  slug: string;
  role?: string;
  plan?: string;
  subscription_status?: string;
  subscription_period_end?: string | null;
  lifetime_deal?: boolean;
  grace_phase?: number;
  onboarding_state?: {
    current_step: string;
    is_completed: boolean;
  };
};

type AuthResponse = {
  token: string;
  refresh_token?: string;
  account: Account;
  is_new_account?: boolean;
};

export type SignupResponse = {
  account: Account;
  verification_required: boolean;
  email_sent: boolean;
  message: string;
  token?: string;
  refresh_token?: string;
};

export type EmailVerificationResponse = {
  email?: string;
  message: string;
};

export type AuthMeResponse = {
  account: Account;
  workspaces: Workspace[];
};

export async function signupAccount(input: {
  name?: string;
  email: string;
  phone?: string;
  password: string;
  referral_code?: string;
  attribution?: Attribution | null;
}) {
  const res = await api.post<SignupResponse>("/auth/signup", input);
  // Daftar = langsung masuk (verifikasi email jadi syarat Terbitkan, bukan login).
  if (res.data.token) {
    setAccountAuthCookie(res.data.token);
    setAdminAuthCookie(res.data.token);
    setAccountRefreshCookie(res.data.refresh_token);
  }
  return res.data;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}) {
  const res = await api.post<AuthResponse>("/auth/login", input);
  setAccountAuthCookie(res.data.token);
  setAdminAuthCookie(res.data.token);
  setAccountRefreshCookie(res.data.refresh_token);
  return res.data;
}

export async function googleAuthAccount(
  idToken: string,
  attribution?: Attribution | null,
) {
  const res = await api.post<AuthResponse>("/auth/google", {
    id_token: idToken,
    attribution,
  });
  setAccountAuthCookie(res.data.token);
  setAdminAuthCookie(res.data.token);
  setAccountRefreshCookie(res.data.refresh_token);
  return res.data;
}

export async function requestAccountEmailVerification(email: string) {
  const res = await api.post<EmailVerificationResponse>("/auth/email/verify/request", { email });
  return res.data;
}

export async function verifyAccountEmail(token: string) {
  const res = await api.post<EmailVerificationResponse>("/auth/email/verify", { token });
  return res.data;
}

export async function requestAccountPasswordReset(email: string) {
  await api.post("/auth/password/reset/request", { email });
}

export async function resetAccountPassword(token: string, newPassword: string) {
  await api.post("/auth/password/reset/verify", { token, new_password: newPassword });
}

export async function getAccountMe() {
  const res = await api.get<AuthMeResponse>("/auth/account/me");
  return {
    ...res.data,
    workspaces: Array.isArray(res.data?.workspaces) ? res.data.workspaces : [],
  };
}
