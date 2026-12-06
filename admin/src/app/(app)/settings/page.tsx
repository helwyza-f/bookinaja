"use client";

import { AppVersionCard } from "@/components/app-version-card";
import { SupportSettingsCard } from "@/components/support-settings-card";
import { MidtransSettingsCard } from "@/components/midtrans-settings-card";
import { MasterKeyCard } from "@/components/master-key-card";
import { OpsNotifyCard } from "@/components/ops-notify-card";

// Gateway langganan kini hanya Midtrans (Xendit dipensiunkan 2026-11), jadi
// pemilih gateway dihapus — cukup atur key & mode Midtrans.
export default function SettingsPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <MidtransSettingsCard />

      <AppVersionCard />

      <SupportSettingsCard />

      <OpsNotifyCard />

      <MasterKeyCard />
    </div>
  );
}
