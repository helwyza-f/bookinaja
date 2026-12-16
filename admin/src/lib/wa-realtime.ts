import { useEffect, useRef } from "react";
import { getCookie } from "cookies-next";
import { PLATFORM_TOKEN_COOKIE } from "@/lib/api";

export type WAInboxEvent = {
  type: string;
  summary?: {
    contact_id?: string;
    profile_name?: string;
    wa_phone?: string;
    preview?: string;
    unread_in?: number;
    // event panggilan (wa.call.*)
    call_id?: string;
    direction?: "in" | "out" | "";
    status?: string;
    sdp?: string;
    duration?: number;
  };
};

// wsURL menurunkan endpoint WS dari base API (http→ws, https→wss).
function wsURL(token: string): string {
  const base =
    process.env.NEXT_PUBLIC_API_URL || "https://bookinaja.com/api/v1";
  const u = new URL(base.replace(/^http/, "ws"));
  // base sudah termasuk /api/v1 → route WS: /api/v1/realtime/ws
  u.pathname = u.pathname.replace(/\/$/, "") + "/realtime/ws";
  u.searchParams.set("token", token);
  return u.toString();
}

// useWAInboxRealtime membuka WS ke channel platform:wa:inbox dan memanggil
// onEvent tiap event WA (pesan masuk wa.message.in & panggilan wa.call.*). Auto-reconnect dengan backoff sederhana.
// Fallback tetap ada: SWR polling di halaman inbox jalan walau WS gagal.
export function useWAInboxRealtime(onEvent: (e: WAInboxEvent) => void) {
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    const token = getCookie(PLATFORM_TOKEN_COOKIE);
    if (!token || typeof window === "undefined") return;

    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (closed) return;
      try {
        ws = new WebSocket(wsURL(String(token)));
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        retry = 0;
        ws?.send(
          JSON.stringify({
            action: "subscribe",
            channels: ["platform:wa:inbox"],
          }),
        );
      };

      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data) as WAInboxEvent;
          if (data?.type?.startsWith("wa.")) cbRef.current(data);
        } catch {
          /* abaikan frame non-JSON (mis. system welcome) */
        }
      };

      ws.onclose = () => scheduleReconnect();
      ws.onerror = () => ws?.close();
    }

    function scheduleReconnect() {
      if (closed) return;
      retry = Math.min(retry + 1, 6);
      const delay = Math.min(1000 * 2 ** retry, 30000);
      reconnectTimer = setTimeout(connect, delay);
    }

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);
}
