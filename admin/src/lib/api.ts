import axios from "axios";
import { getCookie, deleteCookie } from "cookies-next";

// Nama cookie sengaja dibedakan dari webapp (auth_token) agar tidak bentrok
// saat berbagi domain induk .bookinaja.com.
export const PLATFORM_TOKEN_COOKIE = "platform_token";
// Email admin yang login - dipakai sebagai label PIC ("Saya" / filter "Lead saya").
// Bukan data sensitif; token yang sebenarnya mengotorisasi request.
export const PLATFORM_EMAIL_COOKIE = "platform_email";
// Peran akun yang login: "platform_admin" (owner) atau "crm_pic" (anggota CRM).
export const PLATFORM_ROLE_COOKIE = "platform_role";
// Permission PIC (CSV) untuk menyembunyikan menu/aksi yang tak diizinkan.
// Bukan batas keamanan - enforcement sebenarnya ada di backend per-rute.
export const PLATFORM_PERMS_COOKIE = "platform_perms";

const baseURL =
  process.env.NEXT_PUBLIC_API_URL || "https://bookinaja.com/api/v1";

const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = getCookie(PLATFORM_TOKEN_COOKIE);
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err?.response?.status === 401 && typeof window !== "undefined") {
      deleteCookie(PLATFORM_TOKEN_COOKIE);
      const path = window.location.pathname;
      if (path !== "/login") {
        const next = encodeURIComponent(path + window.location.search);
        window.location.replace(`/login?next=${next}`);
      }
    }
    return Promise.reject(err);
  },
);

export default api;
