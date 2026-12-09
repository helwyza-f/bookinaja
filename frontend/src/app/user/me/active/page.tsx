"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { Button } from "@/components/ui/button";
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

export default function UserActiveBookingsPage() {
  const router = useRouter();
  const cached = peekCustomerPortalCache<{
    customer_id?: string;
    active_bookings?: CustomerPortalItem[];
    active_orders?: CustomerPortalItem[];
  }>("customer-active");
  const [loading, setLoading] = useState(!cached);
  const [customerID, setCustomerID] = useState(String(cached?.customer_id || ""));
  const [bookings, setBookings] = useState<CustomerPortalItem[]>(cached?.active_bookings || []);
  const [orders, setOrders] = useState<CustomerPortalItem[]>(cached?.active_orders || []);
  const lastBackgroundRefreshRef = useRef(0);

  const load = useCallback(async (mode: "initial" | "background" = "initial") => {
    try {
      const data =
        mode === "background"
          ? (await api.get("/user/me/active")).data
          : await getCustomerPortalCached("customer-active", async () => {
              const res = await api.get("/user/me/active");
              return res.data;
            });

      setCustomerID(String(data?.customer_id || ""));
      setBookings(data?.active_bookings || []);
      setOrders(data?.active_orders || []);
      primeCustomerPortalCache("customer-active", data);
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
      ...bookings.map((item) => ({ kind: "booking" as const, item })),
    ],
    "asc",
  );

  return (
    <div className="mx-auto max-w-2xl">
      <ActivityTabs />
      {entries.length ? (
        <>
          <p className="mb-2 px-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            {entries.length} transaksi berjalan
          </p>
          <ActivityList entries={entries} />
        </>
      ) : (
        <EmptyState
          title="Belum ada transaksi aktif."
          action={
            <Button onClick={() => router.push("/user/me")} variant="outline" className="h-10 rounded-xl px-4">
              Jelajahi tempat
            </Button>
          }
        />
      )}
    </div>
  );
}
