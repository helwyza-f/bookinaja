import { getCookie } from "cookies-next";
import { PLATFORM_PERMS_COOKIE, PLATFORM_ROLE_COOKIE } from "@/lib/api";

// Anggota tim yang hanya boleh outreach (tanpa izin mengatur lead). Dipakai utk
// memilih tampilan; pembatasan sebenarnya ada di backend.
export function isLimitedMember(): boolean {
  if (getCookie(PLATFORM_ROLE_COOKIE) !== "crm_pic") return false;
  const perms = String(getCookie(PLATFORM_PERMS_COOKIE) || "").split(",");
  return !perms.includes("leads.assign");
}
