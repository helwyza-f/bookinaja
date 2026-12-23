"use client";

// Telepon WhatsApp (Cloud API Calling) dari browser admin. Media WebRTC
// langsung ke Meta; sinyal (SDP) lewat backend + realtime:
//   keluar : createOffer → POST /calls → event wa.call.answer (SDP answer)
//   masuk  : event wa.call.incoming (SDP offer) → createAnswer → pre_accept → accept
// Event lain: wa.call.status (ringing/accepted/rejected), wa.call.ended.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getWACallPermission,
  requestWACallPermission,
  startWACall,
  waCallAction,
} from "@/lib/wa-crm";
import { useWAInboxRealtime, type WAInboxEvent } from "@/lib/wa-realtime";
import { enableWebPush, refreshWebPush } from "@/lib/web-push";

type Phase = "idle" | "preparing" | "ringing" | "incoming" | "connecting" | "active" | "ended";

type CallState = {
  phase: Phase;
  direction: "in" | "out";
  callId?: string;
  contactId?: string;
  name: string;
  offerSDP?: string; // panggilan masuk
  startedAt?: number;
  note?: string;
};

type Ctx = {
  /** Mulai telepon ke kontak; minta izin dulu bila belum ada. */
  callContact: (contactId: string, name: string) => Promise<void>;
  busy: boolean;
};

const WACallContext = createContext<Ctx | null>(null);

export function useWACall() {
  const c = useContext(WACallContext);
  if (!c) throw new Error("useWACall harus di dalam <WACallProvider>");
  return c;
}

// Untuk layar yang juga dibuka tim outreach (tanpa provider telepon WhatsApp).
export function useOptionalWACall() {
  return useContext(WACallContext);
}

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

// Meta menerima satu SDP utuh per request (tanpa trickle ICE) → tunggu
// pengumpulan kandidat selesai (maks 3 dtk) sebelum SDP dikirim.
function waitIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 3000);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

// Isi pesan minta izin telepon; ditampilkan di popup sebelum dikirim.
const CALL_PERMISSION_TEXT =
  "Halo kak, boleh tim Bookinaja menelepon lewat WhatsApp? Kalau berkenan, pilih izinkan di bawah ya 🙏";

function errMsg(e: unknown, fallback: string) {
  const err = e as { response?: { data?: { error?: string; code?: string } }; message?: string };
  return err?.response?.data?.error || err?.message || fallback;
}

// Nada dering sintetis (WebAudio, tanpa file): dua nada pendek tiap 2 dtk.
function startRingtone(): () => void {
  if (typeof window === "undefined") return () => {};
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  const ctx = new Ctx();
  const ring = () => {
    [0, 0.25].forEach((off) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + off);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + off + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + off);
      o.stop(ctx.currentTime + off + 0.22);
    });
  };
  void ctx.resume().catch(() => {});
  ring();
  const id = setInterval(ring, 2000);
  return () => {
    clearInterval(id);
    void ctx.close().catch(() => {});
  };
}

function notifyIncoming(name: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const n = new Notification("📞 Panggilan WhatsApp masuk", { body: name, tag: "wa-call", requireInteraction: true });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* abaikan */
  }
}

function fmtDur(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function WACallProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CallState>({ phase: "idle", direction: "out", name: "" });
  const stateRef = useRef(state);
  stateRef.current = state;
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingAnswer = useRef<Record<string, string>>({}); // answer yg tiba sebelum POST selesai
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(Date.now());

  // Notifikasi push (FCM): telepon masuk tetap sampai walau panel tertutup.
  // Status izin ditampilkan sebagai bar kecil sampai notifikasi aktif.
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported" | "">("");
  const [notifHidden, setNotifHidden] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPerm("unsupported");
      return;
    }
    setNotifPerm(Notification.permission);
    setNotifHidden(window.localStorage.getItem("wa_call_notif_hidden") === "1");
    if (Notification.permission === "granted") void refreshWebPush();
  }, []);
  const turnOnNotif = useCallback(async () => {
    const ok = await enableWebPush();
    setNotifPerm(Notification.permission);
    if (ok) toast.success("Notifikasi telepon aktif di perangkat ini");
    else if (Notification.permission === "denied")
      toast.error("Notifikasi diblokir browser", {
        description: "Klik ikon di kiri alamat situs → Site settings → Notifications → Allow, lalu muat ulang.",
      });
    else toast.error("Gagal mengaktifkan notifikasi");
  }, []);

  // Dering selama ada panggilan masuk.
  useEffect(() => {
    if (state.phase !== "incoming") return;
    const stop = startRingtone();
    notifyIncoming(state.name);
    const prevTitle = document.title;
    document.title = "📞 Panggilan masuk…";
    return () => {
      stop();
      document.title = prevTitle;
    };
  }, [state.phase, state.name]);

  useEffect(() => {
    if (state.phase !== "active") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [state.phase]);

  const cleanup = useCallback((note?: string) => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setMuted(false);
    if (note) {
      setState((s) => ({ ...s, phase: "ended", note }));
      setTimeout(() => setState((s) => (s.phase === "ended" ? { phase: "idle", direction: "out", name: "" } : s)), 2500);
    } else {
      setState({ phase: "idle", direction: "out", name: "" });
    }
  }, []);

  const newPeer = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.ontrack = (ev) => {
      if (audioRef.current) {
        audioRef.current.srcObject = ev.streams[0];
        void audioRef.current.play().catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setState((s) => (s.phase === "active" ? s : { ...s, phase: "active", startedAt: Date.now() }));
      }
      if (pc.connectionState === "failed") {
        toast.error("Koneksi audio gagal");
        const id = stateRef.current.callId;
        if (id) void waCallAction(id, "terminate").catch(() => {});
        cleanup("Koneksi gagal");
      }
    };
    pcRef.current = pc;
    return pc;
  }, [cleanup]);

  const applyAnswer = useCallback(async (sdp: string) => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState !== "have-local-offer") return;
    await pc.setRemoteDescription({ type: "answer", sdp });
    setState((s) => ({ ...s, phase: s.phase === "active" ? "active" : "connecting" }));
  }, []);

  const startCall = useCallback(
    async (contactId: string, name: string) => {
      setState({ phase: "preparing", direction: "out", contactId, name });
      try {
        const pc = await newPeer();
        await pc.setLocalDescription(await pc.createOffer());
        await waitIce(pc);
        const call = await startWACall(contactId, pc.localDescription!.sdp);
        setState((s) => ({ ...s, phase: "ringing", callId: call.wa_call_id }));
        const early = pendingAnswer.current[call.wa_call_id];
        if (early) {
          delete pendingAnswer.current[call.wa_call_id];
          await applyAnswer(early);
        }
      } catch (e) {
        toast.error(errMsg(e, "Gagal memulai panggilan"));
        cleanup();
      }
    },
    [newPeer, applyAnswer, cleanup],
  );

  const callContact = useCallback(
    async (contactId: string, name: string) => {
      if (stateRef.current.phase !== "idle") {
        toast.error("Masih ada panggilan berjalan");
        return;
      }
      let perm;
      try {
        perm = await getWACallPermission(contactId);
      } catch (e) {
        toast.error(errMsg(e, "Gagal cek izin telepon"));
        return;
      }
      if (perm.can_call) {
        await startCall(contactId, name);
        return;
      }
      if (perm.request_blocked === "window_closed") {
        toast.error("Belum ada izin telepon dan pelanggan belum chat dalam 24 jam terakhir.", {
          description: "Minta pelanggan chat dulu, atau tunggu dia menelepon.",
        });
        return;
      }
      if (perm.request_blocked === "limit") {
        toast.error("Belum ada izin telepon, dan batas permintaan izin (1/hari, 2/minggu) sudah tercapai.");
        return;
      }
      toast("Pelanggan belum mengizinkan ditelepon", {
        description: `Kirim permintaan izin ini? “${CALL_PERMISSION_TEXT}”`,
        duration: 15000,
        action: {
          label: "Kirim",
          onClick: async () => {
            try {
              await requestWACallPermission(contactId, CALL_PERMISSION_TEXT);
              toast.success("Permintaan izin terkirim. Tombol Telepon aktif setelah pelanggan mengizinkan.");
            } catch (e) {
              toast.error(errMsg(e, "Gagal mengirim permintaan izin"));
            }
          },
        },
      });
    },
    [startCall],
  );

  const accept = useCallback(async () => {
    const s = stateRef.current;
    if (!s.callId || !s.offerSDP) return;
    setState((x) => ({ ...x, phase: "connecting" }));
    try {
      const pc = await newPeer();
      await pc.setRemoteDescription({ type: "offer", sdp: s.offerSDP });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitIce(pc);
      const sdp = pc.localDescription!.sdp;
      await waCallAction(s.callId, "pre_accept", sdp);
      await waCallAction(s.callId, "accept", sdp);
    } catch (e) {
      toast.error(errMsg(e, "Gagal mengangkat panggilan"));
      cleanup();
    }
  }, [newPeer, cleanup]);

  const reject = useCallback(async () => {
    const id = stateRef.current.callId;
    if (id) await waCallAction(id, "reject").catch(() => {});
    cleanup();
  }, [cleanup]);

  const hangup = useCallback(async () => {
    const id = stateRef.current.callId;
    if (id) await waCallAction(id, "terminate").catch(() => {});
    cleanup("Panggilan diakhiri");
  }, [cleanup]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  const handleEvent = useCallback(
    (e: WAInboxEvent) => {
      const s = e.summary;
      if (!s?.call_id || !e.type.startsWith("wa.call.")) return;
      const cur = stateRef.current;
      const mine = cur.callId === s.call_id;
      switch (e.type) {
        case "wa.call.incoming":
          if (cur.phase !== "idle") return; // sedang menelepon: biarkan berdering di admin lain
          setState({
            phase: "incoming",
            direction: "in",
            callId: s.call_id,
            contactId: s.contact_id,
            name: s.profile_name || s.wa_phone || "Pelanggan",
            offerSDP: s.sdp,
          });
          break;
        case "wa.call.answer":
          if (mine) void applyAnswer(s.sdp || "");
          else if (cur.phase === "preparing" && s.sdp) pendingAnswer.current[s.call_id] = s.sdp;
          break;
        case "wa.call.status":
          // Panggilan masuk diangkat/ditolak admin lain → hentikan dering di sini.
          if (mine && cur.phase === "incoming") cleanup();
          else if (mine && s.status === "rejected") cleanup("Panggilan ditolak");
          break;
        case "wa.call.ended":
          if (mine) {
            const label =
              s.status === "missed" ? "Tidak dijawab" : s.status === "failed" ? "Panggilan gagal" : "Panggilan selesai";
            cleanup(cur.phase === "incoming" ? undefined : label);
          }
          break;
      }
    },
    [applyAnswer, cleanup],
  );

  // Langganan realtime sendiri → kartu dering muncul di halaman admin mana pun.
  useWAInboxRealtime(handleEvent);

  const elapsed = state.startedAt ? Math.max(0, Math.floor((now - state.startedAt) / 1000)) : 0;
  const statusText: Record<Phase, string> = {
    idle: "",
    preparing: "Menyiapkan mikrofon…",
    ringing: "Memanggil…",
    incoming: "Panggilan WhatsApp masuk",
    connecting: "Menyambungkan…",
    active: fmtDur(elapsed),
    ended: state.note || "Selesai",
  };

  return (
    <WACallContext.Provider value={{ callContact, busy: state.phase !== "idle" }}>
      {children}
      <audio ref={audioRef} autoPlay className="hidden" />
      {notifPerm !== "" && notifPerm !== "granted" && notifPerm !== "unsupported" && !notifHidden && state.phase === "idle" && (
        <div className="fixed bottom-3 left-3 z-40 flex max-w-sm items-center gap-2 rounded-xl border bg-background p-3 text-sm shadow-lg">
          <PhoneIncoming className="h-4 w-4 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            {notifPerm === "denied" ? (
              <>
                Notifikasi telepon <b>diblokir</b>. Klik ikon di kiri alamat situs → Site settings → Notifications →
                Allow, lalu muat ulang.
              </>
            ) : (
              <>Aktifkan notifikasi agar telepon WhatsApp masuk tetap terdengar walau panel tertutup.</>
            )}
          </div>
          {notifPerm === "default" && (
            <Button size="sm" className="shrink-0" onClick={turnOnNotif}>
              Aktifkan
            </Button>
          )}
          <button
            className="shrink-0 px-1 text-muted-foreground hover:text-foreground"
            title="Tutup"
            onClick={() => {
              window.localStorage.setItem("wa_call_notif_hidden", "1");
              setNotifHidden(true);
            }}
          >
            ×
          </button>
        </div>
      )}
      {state.phase !== "idle" && (
        <div className="fixed inset-x-2 bottom-2 z-50 mx-auto max-w-md rounded-2xl border bg-background p-4 shadow-2xl md:inset-x-auto md:right-6 md:bottom-6">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                state.phase === "incoming" ? "animate-pulse bg-emerald-500 text-white" : "bg-primary/10 text-primary"
              }`}
            >
              {state.phase === "incoming" ? <PhoneIncoming className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{state.name}</div>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                {(state.phase === "preparing" || state.phase === "connecting") && (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {statusText[state.phase]}
              </div>
            </div>
            {state.phase === "incoming" ? (
              <div className="flex gap-2">
                <Button size="icon" variant="destructive" onClick={reject} title="Tolak">
                  <PhoneOff className="h-4 w-4" />
                </Button>
                <Button size="icon" className="bg-emerald-600 hover:bg-emerald-700" onClick={accept} title="Angkat">
                  <Phone className="h-4 w-4" />
                </Button>
              </div>
            ) : state.phase !== "ended" ? (
              <div className="flex gap-2">
                <Button size="icon" variant="outline" onClick={toggleMute} title={muted ? "Nyalakan mic" : "Bisukan"}>
                  {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="destructive" onClick={hangup} title="Tutup">
                  <PhoneOff className="h-4 w-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </WACallContext.Provider>
  );
}
