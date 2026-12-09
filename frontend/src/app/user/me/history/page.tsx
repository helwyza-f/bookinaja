"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { EmptyState } from "@/components/customer/customer-kit";
import type { CustomerPortalItem } from "@/lib/customer-portal";
import {
  getCustomerPortalCached,
  peekCustomerPortalCache,
  primeCustomerPortalCache,
} from "@/lib/customer-portal-cache";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { customerBookingsChannel, customerOrdersChannel } from "@/lib/realtime/channels";
import { BOOKING_EVENT_PREFIXES, matchesRealtimePrefix } from "@/lib/realtime/event-types";
import { ActivityTabs } from "@/components/customer/activity-tabs";
import { ActivityList, ActivitySkeleton, sortEntries } from "@/components/customer/activity-list";

const REALTIME_REFRESH_THROTTLE_MS = 1200;

export default function UserHistoryPage() {
  const router = useRouter();
  const cached = peekCustomerPortalCache<{
    customer_id?: string;
    past_history?: CustomerPortalItem[];
    past_orders?: CustomerPortalItem[];
  }>("customer-history");
  const [loading, setLoading] = useState(!cached);
  const [customerID, setCustomerID] = useState(String(cached?.customer_id || ""));
  const [history, setHistory] = useState<CustomerPortalItem[]>(cached?.past_history || []);
  const [orders, setOrders] = useState<CustomerPortalItem[]>(cached?.past_orders || []);
  const lastBackgroundRefreshRef = useRef(0);

  const load = useCallback(async (mode: "initial" | "background" = "initial") => {
    try {
      const data =
        mode === "background"
          ? (await api.get("/user/me/history")).data
          : await getCustomerPortalCached("customer-history", async () => {
              const res = await api.get("/user/me/history");
              return res.data;
            });
      setCustomerID(String(data?.customer_id || ""));
      setHistory(data?.past_history || []);
      setOrders(data?.past_orders || []);
      primeCustomerPortalCache("customer-history", data);
    } catch (error) {
      if (isTenantAuthError(error)) {
        clearTenantSession({ keepTenantSlug: true });
      }
      router.replace("/user/login");
    } finally {
      if (mode === "initial") setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load("initial");
  }, [load]);

  useRealtime({
    enabled: Boolean(customerID),
    channels: customerID ? [customerBookingsChannel(customerID), customerOrdersChannel(customerID)] : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      const now = Date.now();
      if (now - lastBackgroundRefreshRef.current < REALTIME_REFRESH_THROTTLE_MS) return;
      lastBackgroundRefreshRef.current = now;
      void load("background");
    },
    onReconnect: () => {
      void load("background");
    },
  });

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl">
        <ActivityTabs />
        <ActivitySkeleton />
      </div>
    );
  }

  const entries = sortEntries(
    [
      ...orders.map((item) => ({ kind: "order" as const, item })),
      ...history.map((item) => ({ kind: "booking" as const, item })),
    ],
    "desc",
  );

  return (
    <div className="mx-auto max-w-2xl">
      <ActivityTabs />
      {entries.length ? (
        <>
          <p className="mb-2 px-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            {entries.length} transaksi
          </p>
          <ActivityList entries={entries} withYear />
        </>
      ) : (
        <EmptyState title="Belum ada riwayat transaksi." />
      )}
    </div>
  );
}
