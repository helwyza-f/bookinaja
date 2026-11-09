import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { BG_GRAD, C } from "../theme";

// Latar bergerak halus: gradient navy + 2 glow biru yang pelan melayang.
export const Background: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / 30;
  const g1x = 25 + Math.sin(t * 0.6) * 8;
  const g1y = 20 + Math.cos(t * 0.5) * 6;
  const g2x = 78 + Math.cos(t * 0.4) * 7;
  const g2y = 75 + Math.sin(t * 0.45) * 6;
  return (
    <AbsoluteFill style={{ background: BG_GRAD }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(40% 40% at ${g1x}% ${g1y}%, ${C.blue600}55 0%, transparent 70%)`,
          filter: "blur(10px)",
        }}
      />
      <AbsoluteFill
        style={{
          background: `radial-gradient(38% 38% at ${g2x}% ${g2y}%, ${C.blue500}40 0%, transparent 70%)`,
          filter: "blur(10px)",
        }}
      />
      {/* grid tipis */}
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${C.blue400}0d 1px, transparent 1px), linear-gradient(90deg, ${C.blue400}0d 1px, transparent 1px)`,
          backgroundSize: "64px 64px",
          maskImage:
            "radial-gradient(70% 60% at 50% 40%, black 0%, transparent 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
