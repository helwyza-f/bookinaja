import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "./components/Background";
import { SceneWrap } from "./components/SceneWrap";
import { SceneCTA } from "./scenes/Scenes";
import { PhoneFrame, Tap, SCREEN_W, SCREEN_H } from "./components/Phone";
import { C, FONT } from "./theme";
import { VOICEOVER_FILE } from "./config";

// Demo booking Playdate Station: screenshot asli digeser horizontal (strip
// kontinu ala navigasi app) + kursor tap. TEMPO per-layar bisa diatur lewat
// `hold` (frame diam; 30 = 1 detik). Layar padat = hold lebih besar.
const TRANS = 20; // durasi geser antar-layar (konsisten utk semua)

type Beat = { src: string; cap: string; tap: [number, number]; hold: number };
const BEATS: Beat[] = [
  { src: "shots/01-landing.png", cap: "Pelanggan buka link booking-mu", tap: [180, 452], hold: 52 },
  { src: "shots/02-rooms.png", cap: "Pilih room — Deluxe, VIP, VVIP", tap: [320, 432], hold: 58 },
  { src: "shots/03-detail.png", cap: "Cek paket & ketersediaan", tap: [250, 740], hold: 74 },
  { src: "shots/04-slot.png", cap: "Pilih jam & durasi main", tap: [70, 560], hold: 92 },
  { src: "shots/05-form.png", cap: "Isi WhatsApp & nama", tap: [180, 740], hold: 86 },
  { src: "shots/06-confirm.png", cap: "Konfirmasi booking", tap: [180, 750], hold: 74 },
  { src: "shots/07-activity.png", cap: "Pantau status & lanjut bayar", tap: [250, 745], hold: 80 },
  { src: "shots/08-pay.png", cap: "Bayar — QRIS atau transfer", tap: [180, 300], hold: 100 },
];
const N = BEATS.length;

// Segmen waktu tiap beat: start + hold (+TRANS kecuali beat terakhir)
const SEG: { start: number; hold: number }[] = [];
{
  let t = 0;
  BEATS.forEach((b, i) => {
    SEG.push({ start: t, hold: b.hold });
    t += b.hold + (i < N - 1 ? TRANS : 0);
  });
}
const PHONE_END = SEG[N - 1].start + SEG[N - 1].hold;
const CTA_FROM = PHONE_END - 4;
const CTA_DUR = 96;
export const SHOT_DEMO_DURATION = CTA_FROM + CTA_DUR;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeInOut = Easing.inOut(Easing.cubic);

// keyframe posisi strip (satuan: indeks layar)
const KF = (() => {
  const times = [0];
  const xs = [0];
  for (let i = 0; i < N - 1; i++) {
    times.push(SEG[i].start + SEG[i].hold, SEG[i + 1].start);
    xs.push(-i, -(i + 1));
  }
  return { times, xs };
})();

// beat aktif pada frame f
const activeBeat = (f: number) => {
  for (let i = N - 1; i >= 0; i--) if (f >= SEG[i].start) {
    const local = f - SEG[i].start;
    return { i, local, inTrans: local >= SEG[i].hold, hold: SEG[i].hold };
  }
  return { i: 0, local: f, inTrans: false, hold: SEG[0].hold };
};

const PhoneStrip: React.FC = () => {
  const f = useCurrentFrame();
  const stripX = interpolate(f, KF.times, KF.xs, { ...clamp, easing: easeInOut }) * SCREEN_W;

  const { i, local, inTrans, hold } = activeBeat(f);
  const tp = inTrans ? (local - hold) / TRANS : 0;
  const dip = 1 - 0.03 * Math.sin(tp * Math.PI); // dorongan halus saat transisi

  const showCursor = !inTrans && f < PHONE_END - 6;
  const press = interpolate(local, [hold - 22, hold - 11, hold - 2], [0, 1, 0], clamp);
  const curOp = interpolate(local, [6, 16, hold - 2, hold], [0, 1, 1, 0], clamp);
  const tap = BEATS[i].tap;

  return (
    <>
      <div
        style={{
          display: "flex",
          width: SCREEN_W * N,
          height: SCREEN_H,
          transform: `translateX(${stripX}px) scale(${dip})`,
        }}
      >
        {BEATS.map((b, idx) => (
          <Img
            key={idx}
            src={staticFile(b.src)}
            style={{
              width: SCREEN_W,
              height: SCREEN_H,
              objectFit: "cover",
              objectPosition: "top center",
              flexShrink: 0,
            }}
          />
        ))}
      </div>
      {showCursor && (
        <div style={{ position: "absolute", left: 0, top: 0, opacity: curOp }}>
          <Tap x={tap[0]} y={tap[1]} press={press} />
        </div>
      )}
    </>
  );
};

const Caption: React.FC<{ u: number }> = ({ u }) => {
  const f = useCurrentFrame();
  if (f >= PHONE_END - 8) return null;
  const { i } = activeBeat(f);
  const start = SEG[i].start;
  const p = interpolate(f, [start + 4, start + 18], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  return (
    <div
      style={{
        fontSize: u * 4.6,
        fontWeight: 800,
        color: C.white,
        textAlign: "center",
        fontFamily: FONT,
        opacity: p,
        filter: `blur(${(1 - p) * 8}px)`,
        transform: `translateY(${(1 - p) * u * 1.6}px)`,
        maxWidth: u * 82,
        minHeight: u * 6,
      }}
    >
      {BEATS[i].cap}
    </div>
  );
};

// Bar progres tipis biar ritme terasa disengaja (langkah i/N)
const Progress: React.FC<{ u: number }> = ({ u }) => {
  const f = useCurrentFrame();
  if (f >= PHONE_END - 8) return null;
  const { i } = activeBeat(f);
  return (
    <div style={{ display: "flex", gap: u * 0.9 }}>
      {BEATS.map((_, idx) => (
        <div
          key={idx}
          style={{
            width: idx === i ? u * 3.4 : u * 1.4,
            height: u * 0.7,
            borderRadius: 999,
            background: idx === i ? C.blue400 : "rgba(255,255,255,0.25)",
            transition: "all 0.2s",
          }}
        />
      ))}
    </div>
  );
};

export const ShotDemo: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const u = Math.min(width, height) / 100;
  const phoneScale = (height * 0.6) / (SCREEN_H + 28);

  const enter = spring({ frame: f, fps, config: { damping: 20, mass: 1 } });
  const floatY = Math.sin(f / 22) * u * 0.6;
  const tilt = Math.sin(f / 30) * 0.5;
  const phoneFade = interpolate(f, [PHONE_END - 16, PHONE_END], [1, 0], clamp);

  return (
    <AbsoluteFill>
      <Background />
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          flexDirection: "column",
          gap: u * 2.6,
          opacity: phoneFade,
        }}
      >
        <Caption u={u} />
        <div
          style={{
            transform: `translateY(${(1 - enter) * height * 0.4 + floatY}px) rotateZ(${tilt}deg)`,
          }}
        >
          <PhoneFrame scale={phoneScale}>
            <PhoneStrip />
          </PhoneFrame>
        </div>
        <Progress u={u} />
      </AbsoluteFill>

      <Sequence from={CTA_FROM} durationInFrames={CTA_DUR}>
        <SceneWrap durationInFrames={CTA_DUR}>
          <SceneCTA />
        </SceneWrap>
      </Sequence>

      {VOICEOVER_FILE && <Audio src={staticFile(VOICEOVER_FILE)} />}
    </AbsoluteFill>
  );
};
