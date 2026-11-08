import React from "react";
import {
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { C, BLUE_GRAD, FONT } from "../theme";
import { PhoneFrame, Tap, SCREEN_H } from "../components/Phone";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeOut = Easing.out(Easing.cubic);
const easeInOut = Easing.inOut(Easing.cubic);

// reveal tereasing 0..1
const estep = (f: number, a: number, b: number) =>
  interpolate(f, [a, b], [0, 1], { ...clamp, easing: easeOut });

const WEEK = [
  { d: "Sen", n: 12 },
  { d: "Sel", n: 13 },
  { d: "Rab", n: 14 },
  { d: "Kam", n: 15 },
  { d: "Jum", n: 16 },
  { d: "Sab", n: 17 },
  { d: "Min", n: 18 },
];
const TIMES = ["17:00", "18:00", "19:00", "20:00"];

// ---- Layar booking di dalam HP ----
const BookingScreen: React.FC = () => {
  const f = useCurrentFrame();
  const success = f >= 210;

  const headIn = estep(f, 8, 30);
  const dateLblIn = estep(f, 24, 40);
  const timeLblIn = estep(f, 72, 90);
  const guestIn = estep(f, 96, 116);
  const btnIn = estep(f, 122, 144);

  // pop saat terpilih (scale + elevasi), eased
  const dateSel = estep(f, 58, 76); // 0..1
  const timeSel = estep(f, 112, 130);

  // cahaya menyapu layar (sekali di awal)
  const shineX = interpolate(f, [12, 70], [-60, 160], {
    ...clamp,
    easing: easeInOut,
  });
  const shineOp = interpolate(f, [12, 40, 70], [0, 0.5, 0], clamp);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#f3f6fc",
        fontFamily: FONT,
        color: "#0b1220",
        padding: "40px 20px 20px",
        boxSizing: "border-box",
        position: "relative",
      }}
    >
      {/* header tempat */}
      <div
        style={{
          borderRadius: 20,
          overflow: "hidden",
          opacity: headIn,
          transform: `translateY(${(1 - headIn) * 18}px) scale(${
            0.98 + headIn * 0.02
          })`,
          boxShadow: "0 8px 24px #1d4ed820",
        }}
      >
        <div style={{ height: 78, background: BLUE_GRAD }} />
        <div style={{ background: "#fff", padding: "12px 16px" }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Kopi Senja</div>
          <div style={{ fontSize: 13, color: "#64748b", fontWeight: 600 }}>
            Reservasi Meja · Buka link booking
          </div>
        </div>
      </div>

      {/* pilih tanggal */}
      <div style={{ marginTop: 20 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 700,
            marginBottom: 10,
            opacity: dateLblIn,
          }}
        >
          Pilih tanggal
        </div>
        <div style={{ display: "flex", gap: 7 }}>
          {WEEK.map((w, i) => {
            const cellIn = estep(f, 28 + i * 3, 44 + i * 3); // stagger
            const on = i === 3 ? dateSel : 0;
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  borderRadius: 13,
                  padding: "10px 0",
                  textAlign: "center",
                  backgroundColor: "#fff",
                  backgroundImage: on > 0 ? BLUE_GRAD : "none",
                  color: `rgb(${11 + on * 244}, ${18 + on * 237}, ${
                    32 + on * 223
                  })`,
                  border: `1.5px solid ${on > 0.5 ? "transparent" : "#e2e8f0"}`,
                  transform: `translateY(${(1 - cellIn) * 10}px) scale(${
                    1 + on * 0.07
                  })`,
                  opacity: cellIn,
                  boxShadow: on > 0 ? `0 ${8 * on}px ${18 * on}px #1d4ed855` : "none",
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.8 }}>
                  {w.d}
                </div>
                <div style={{ fontSize: 17, fontWeight: 800 }}>{w.n}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* pilih jam */}
      <div style={{ marginTop: 22 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 700,
            marginBottom: 10,
            opacity: timeLblIn,
          }}
        >
          Pilih jam
        </div>
        <div style={{ display: "flex", gap: 9 }}>
          {TIMES.map((t, i) => {
            const chipIn = estep(f, 76 + i * 4, 92 + i * 4);
            const on = i === 2 ? timeSel : 0;
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  padding: "12px 0",
                  textAlign: "center",
                  fontSize: 14,
                  fontWeight: 700,
                  backgroundColor: "#fff",
                  backgroundImage: on > 0 ? BLUE_GRAD : "none",
                  color: `rgb(${11 + on * 244}, ${18 + on * 237}, ${
                    32 + on * 223
                  })`,
                  border: `1.5px solid ${on > 0.5 ? "transparent" : "#e2e8f0"}`,
                  transform: `translateY(${(1 - chipIn) * 10}px) scale(${
                    1 + on * 0.07
                  })`,
                  opacity: chipIn,
                  boxShadow: on > 0 ? `0 ${8 * on}px ${18 * on}px #1d4ed855` : "none",
                }}
              >
                {t}
              </div>
            );
          })}
        </div>
      </div>

      {/* jumlah tamu */}
      <div
        style={{
          marginTop: 22,
          opacity: guestIn,
          transform: `translateY(${(1 - guestIn) * 12}px)`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "#fff",
          border: "1.5px solid #e2e8f0",
          borderRadius: 14,
          padding: "12px 16px",
        }}
      >
        <span style={{ fontSize: 14, fontWeight: 700 }}>Jumlah tamu</span>
        <span style={{ fontSize: 15, fontWeight: 800, color: C.blue600 }}>
          4 orang
        </span>
      </div>

      {/* tombol konfirmasi */}
      <div
        style={{
          marginTop: 26,
          opacity: btnIn,
          borderRadius: 16,
          padding: "16px 0",
          textAlign: "center",
          color: "#fff",
          fontSize: 16,
          fontWeight: 800,
          backgroundImage: BLUE_GRAD,
          boxShadow: `0 10px ${24 + Math.sin(f / 7) * 6}px #1d4ed866`,
          transform: `translateY(${(1 - btnIn) * 14}px) scale(${btnIn})`,
        }}
      >
        Konfirmasi Booking
      </div>

      {/* cahaya menyapu */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          opacity: shineOp,
          background: `linear-gradient(105deg, transparent ${shineX - 18}%, #ffffffcc ${shineX}%, transparent ${shineX + 18}%)`,
          mixBlendMode: "overlay",
        }}
      />

      {success && <SuccessOverlay />}
    </div>
  );
};

const SuccessOverlay: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const local = f - 210;
  const fade = estep(f, 210, 228);
  const pop = spring({ frame: local - 4, fps, config: { damping: 11, mass: 0.8 } });
  const card = estep(f, 240, 264);
  const ring = interpolate(local, [0, 26], [0, 1], clamp);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "#f3f6fcf5",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        opacity: fade,
        padding: 24,
        boxSizing: "border-box",
      }}
    >
      <div style={{ position: "relative" }}>
        {/* ring menyebar */}
        <div
          style={{
            position: "absolute",
            inset: -14,
            borderRadius: 999,
            border: `3px solid ${C.green}`,
            opacity: (1 - ring) * 0.8,
            transform: `scale(${0.8 + ring * 0.9})`,
          }}
        />
        <div
          style={{
            width: 108,
            height: 108,
            borderRadius: 999,
            background: C.green,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${pop})`,
            boxShadow: `0 12px 30px ${C.green}66`,
          }}
        >
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none">
            <path
              d="M4 12.5l5 5L20 6.5"
              stroke="#fff"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={30}
              strokeDashoffset={interpolate(local, [6, 26], [30, 0], {
                ...clamp,
                easing: easeOut,
              })}
            />
          </svg>
        </div>
      </div>
      <div style={{ marginTop: 20, fontSize: 24, fontWeight: 900 }}>
        Booking berhasil!
      </div>
      <div
        style={{
          marginTop: 22,
          width: "100%",
          background: "#fff",
          borderRadius: 16,
          padding: 18,
          boxShadow: "0 10px 24px #1d4ed820",
          opacity: card,
          transform: `translateY(${(1 - card) * 18}px)`,
          fontFamily: FONT,
        }}
      >
        {[
          ["Tempat", "Kopi Senja"],
          ["Tanggal", "Kam, 15 Nov"],
          ["Jam", "19:00 WIB"],
          ["Tamu", "4 orang"],
        ].map(([k, v], i) => {
          const rowIn = estep(f, 248 + i * 5, 264 + i * 5);
          return (
            <div
              key={k}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "7px 0",
                fontSize: 15,
                opacity: rowIn,
                transform: `translateX(${(1 - rowIn) * 10}px)`,
              }}
            >
              <span style={{ color: "#64748b", fontWeight: 600 }}>{k}</span>
              <span style={{ fontWeight: 800 }}>{v}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ---- Scene lengkap: HP mengambang + kursor mulus + caption blur-in ----
export const ScenePhoneBooking: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const u = Math.min(width, height) / 100;
  const phoneScale = (height * 0.6) / (SCREEN_H + 28);

  const enter = spring({ frame: f, fps, config: { damping: 20, mass: 1 } });
  // HP mengambang + miring tipis (idle)
  const floatY = Math.sin(f / 22) * u * 0.7;
  const tilt = Math.sin(f / 30) * 0.7;

  // kursor bergerak mulus antar target (koordinat layar-HP)
  const pf = [38, 60, 90, 112, 150, 196];
  const xs = [180, 180, 200, 200, 180, 180];
  const ys = [250, 250, 430, 430, 650, 650];
  const cx = interpolate(f, pf, xs, { ...clamp, easing: easeInOut });
  const cy = interpolate(f, pf, ys, { ...clamp, easing: easeInOut });
  const tapDate = interpolate(f, [48, 60, 72], [0, 1, 0], clamp);
  const tapTime = interpolate(f, [100, 112, 124], [0, 1, 0], clamp);
  const tapBtn = interpolate(f, [182, 194, 206], [0, 1, 0], clamp);
  const cursorOp = interpolate(f, [24, 36, 200, 210], [0, 1, 1, 0], clamp);

  const captions = [
    { a: 0, b: 90, t: "Pelanggan buka link booking-mu" },
    { a: 90, b: 170, t: "Pilih tanggal & jam sendiri" },
    { a: 170, b: 210, t: "Konfirmasi — tanpa telpon, tanpa ribet" },
    { a: 210, b: 999, t: "Booking langsung masuk ke dashboard" },
  ];
  const cap = captions.find((c) => f >= c.a && f < c.b) ?? captions[0];
  const capProg = estep(f, cap.a + 2, cap.a + 16);
  const capBlur = (1 - capProg) * 8;

  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: u * 3,
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          fontSize: u * 4.6,
          fontWeight: 800,
          color: C.white,
          textAlign: "center",
          opacity: capProg,
          filter: `blur(${capBlur}px)`,
          transform: `translateY(${(1 - capProg) * u * 1.6}px)`,
          minHeight: u * 6,
          maxWidth: u * 80,
        }}
      >
        {cap.t}
      </div>

      <div
        style={{
          position: "relative",
          transform: `translateY(${
            (1 - enter) * height * 0.45 + floatY
          }px) rotateZ(${tilt}deg)`,
        }}
      >
        <PhoneFrame scale={phoneScale}>
          <BookingScreen />
        </PhoneFrame>
        <div
          style={{
            position: "absolute",
            left: 14 * phoneScale,
            top: 14 * phoneScale,
            opacity: cursorOp,
          }}
        >
          <div
            style={{
              transform: `scale(${phoneScale})`,
              transformOrigin: "top left",
            }}
          >
            <Tap x={cx} y={cy} press={Math.max(tapDate, tapTime, tapBtn)} />
          </div>
        </div>
      </div>
    </div>
  );
};
