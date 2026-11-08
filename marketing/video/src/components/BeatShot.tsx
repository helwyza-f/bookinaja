import React from "react";
import { Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Tap } from "./Phone";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeInOut = Easing.inOut(Easing.cubic);

// Satu "beat": screenshot asli yang slide-in dari kanan, Ken Burns zoom halus,
// kursor nge-tap di titik aksi, lalu slide-out ke kiri. Koordinat tap dalam
// ruang layar HP 360x780. Dipakai di dalam PhoneFrame (overflow hidden).
export const BeatShot: React.FC<{
  src: string;
  dur: number;
  tap: [number, number];
}> = ({ src, dur, tap }) => {
  const f = useCurrentFrame();
  const enter = interpolate(f, [0, 14], [0, 1], { ...clamp, easing: easeInOut });
  const exit = interpolate(f, [dur - 14, dur], [0, 1], {
    ...clamp,
    easing: easeInOut,
  });
  const x = (1 - enter) * 70 - exit * 70; // px slide
  const opacity = enter * (1 - exit);
  const prog = f / dur;
  const scale = 1.03 + prog * 0.05; // Ken Burns
  const panY = -prog * 14;

  // kursor muncul & menekan sebelum transisi
  const press = interpolate(f, [dur - 36, dur - 24, dur - 14], [0, 1, 0], clamp);
  const curOp = interpolate(
    f,
    [dur - 46, dur - 38, dur - 14, dur - 8],
    [0, 1, 1, 0],
    clamp
  );

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity,
        transform: `translateX(${x}px)`,
      }}
    >
      <Img
        src={staticFile(src)}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 360,
          height: 780,
          objectFit: "cover",
          objectPosition: "top center",
          transform: `scale(${scale}) translateY(${panY}px)`,
        }}
      />
      <div style={{ position: "absolute", left: 0, top: 0, opacity: curOp }}>
        <Tap x={tap[0]} y={tap[1]} press={press} />
      </div>
    </div>
  );
};
