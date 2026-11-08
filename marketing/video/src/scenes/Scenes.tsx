import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { C, BLUE_GRAD, FONT } from "../theme";

// Satuan responsif: skala relatif sisi terpendek (vertikal vs wide sama-sama enak).
const useUnit = () => {
  const { width, height } = useVideoConfig();
  return Math.min(width, height) / 100; // ~ "vmin"
};

const pop = (frame: number, fps: number, delay = 0) =>
  spring({ frame: frame - delay, fps, config: { damping: 16, mass: 0.7 } });

// ---------- Scene 1: Logo reveal (pakai logo asli) ----------
export const SceneLogo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = useUnit();
  const mark = pop(frame, fps, 2);
  // reveal logo dari bawah ke atas (seperti "digambar")
  const reveal = interpolate(frame, [4, 40], [100, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const glow = 0.5 + Math.sin(frame / 8) * 0.5;
  const word = pop(frame, fps, 42);
  const tag = pop(frame, fps, 58);
  return (
    <div style={{ textAlign: "center", fontFamily: FONT }}>
      <Img
        src={staticFile("logo-frameless.webp")}
        style={{
          width: u * 30,
          opacity: mark,
          transform: `scale(${0.82 + mark * 0.18})`,
          filter: `drop-shadow(0 0 ${u * (2 + glow * 2)}px ${C.blue500}aa)`,
          WebkitMaskImage: `linear-gradient(to top, #000 ${100 - reveal}%, transparent ${100 - reveal + 2}%)`,
          maskImage: `linear-gradient(to top, #000 ${100 - reveal}%, transparent ${100 - reveal + 2}%)`,
        }}
      />
      <div
        style={{
          marginTop: u * 3,
          fontSize: u * 11,
          fontWeight: 800,
          letterSpacing: -u * 0.3,
          color: C.white,
          opacity: word,
          transform: `translateY(${(1 - word) * u * 3}px)`,
        }}
      >
        Bookinaja
      </div>
      <div
        style={{
          marginTop: u * 1.6,
          fontSize: u * 3.4,
          fontWeight: 600,
          letterSpacing: u * 0.4,
          color: C.blue300,
          opacity: tag,
        }}
      >
        KASIR · BOOKING · PEMBAYARAN
      </div>
    </div>
  );
};

// ---------- Scene 2: Positioning line ----------
export const SceneTagline: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = useUnit();
  const lines = [
    { t: "Satu aplikasi", grad: false, d: 0 },
    { t: "untuk kelola usahamu", grad: false, d: 8 },
    { t: "dari HP.", grad: true, d: 16 },
  ];
  return (
    <div style={{ fontFamily: FONT, width: "100%" }}>
      {lines.map((l, i) => {
        const s = pop(frame, fps, l.d);
        return (
          <div
            key={i}
            style={{
              fontSize: u * 9,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: -u * 0.2,
              color: l.grad ? "transparent" : C.white,
              background: l.grad ? BLUE_GRAD : undefined,
              WebkitBackgroundClip: l.grad ? "text" : undefined,
              backgroundClip: l.grad ? "text" : undefined,
              opacity: s,
              transform: `translateY(${(1 - s) * u * 4}px)`,
            }}
          >
            {l.t}
          </div>
        );
      })}
    </div>
  );
};

// ---------- Scene 3: Feature cards ----------
const FEATURES = [
  { icon: "🧾", title: "Kasir & Open Bill", desc: "Cetak nota, kelola meja, laporan harian otomatis." },
  { icon: "📅", title: "Booking Online", desc: "Pelanggan pesan tempat & jadwal langsung dari link." },
  { icon: "⚡", title: "QRIS & Bookinaja Pay", desc: "Terima pembayaran instan, saldo cair cepat." },
];

export const SceneFeatures: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = useUnit();
  return (
    <div
      style={{
        fontFamily: FONT,
        display: "flex",
        flexDirection: "column",
        gap: u * 2.4,
        width: "100%",
        maxWidth: u * 86,
      }}
    >
      {FEATURES.map((f, i) => {
        const s = pop(frame, fps, i * 10);
        return (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "center",
              gap: u * 2.6,
              padding: `${u * 2.6}px ${u * 3}px`,
              borderRadius: u * 3,
              background: "rgba(255,255,255,0.045)",
              border: `1px solid ${C.blue500}2e`,
              boxShadow: `0 ${u}px ${u * 4}px #0008`,
              opacity: s,
              transform: `translateX(${(1 - s) * -u * 6}px)`,
            }}
          >
            <div
              style={{
                width: u * 10,
                height: u * 10,
                flexShrink: 0,
                borderRadius: u * 2.4,
                background: BLUE_GRAD,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: u * 5,
              }}
            >
              {f.icon}
            </div>
            <div>
              <div style={{ fontSize: u * 4.2, fontWeight: 700, color: C.white }}>
                {f.title}
              </div>
              <div
                style={{
                  fontSize: u * 3,
                  fontWeight: 500,
                  color: C.mutedWhite,
                  marginTop: u * 0.6,
                }}
              >
                {f.desc}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ---------- Scene 4: Stat punch ----------
const Stat: React.FC<{ value: string; label: string; delay: number }> = ({
  value,
  label,
  delay,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = useUnit();
  const s = pop(frame, fps, delay);
  return (
    <div
      style={{
        textAlign: "center",
        opacity: s,
        transform: `scale(${0.8 + s * 0.2})`,
      }}
    >
      <div
        style={{
          fontSize: u * 11,
          fontWeight: 900,
          background: BLUE_GRAD,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          letterSpacing: -u * 0.3,
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: u * 3, fontWeight: 600, color: C.mutedWhite }}>
        {label}
      </div>
    </div>
  );
};

export const SceneStats: React.FC = () => {
  const u = useUnit();
  return (
    <div
      style={{
        fontFamily: FONT,
        display: "flex",
        gap: u * 6,
        flexWrap: "wrap",
        justifyContent: "center",
      }}
    >
      <Stat value="100%" label="Dari HP" delay={0} />
      <Stat value="0" label="Ribet setup" delay={8} />
      <Stat value="24/7" label="Terima order" delay={16} />
    </div>
  );
};

// ---------- Scene 5: CTA ----------
export const SceneCTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = useUnit();
  const logo = pop(frame, fps, 0);
  const btn = pop(frame, fps, 14);
  const pulse = 1 + Math.sin(frame / 6) * 0.015;
  return (
    <div style={{ textAlign: "center", fontFamily: FONT }}>
      <Img
        src={staticFile("logo-frameless.webp")}
        style={{
          width: u * 34,
          opacity: logo,
          transform: `scale(${0.85 + logo * 0.15})`,
          filter: `drop-shadow(0 0 ${u * 3}px ${C.blue500}88)`,
        }}
      />
      <div
        style={{
          marginTop: u * 3,
          fontSize: u * 5.4,
          fontWeight: 700,
          color: C.white,
          opacity: btn,
        }}
      >
        Mulai gratis hari ini
      </div>
      <div
        style={{
          marginTop: u * 3.4,
          display: "inline-block",
          padding: `${u * 2.4}px ${u * 6}px`,
          borderRadius: u * 10,
          background: BLUE_GRAD,
          color: C.white,
          fontSize: u * 4,
          fontWeight: 800,
          opacity: btn,
          transform: `scale(${btn * pulse})`,
          boxShadow: `0 ${u}px ${u * 5}px ${C.blue600}66`,
        }}
      >
        bookinaja.com
      </div>
    </div>
  );
};
