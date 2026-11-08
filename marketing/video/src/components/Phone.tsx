import React from "react";
import { C } from "../theme";

// Bingkai HP (bezel + notch). Konten layar dioper sebagai children. Ukuran
// screen 360x780 (rasio ~ HP), di-scale lewat prop `scale`.
export const SCREEN_W = 360;
export const SCREEN_H = 780;

export const PhoneFrame: React.FC<{
  scale: number;
  children: React.ReactNode;
}> = ({ scale, children }) => {
  const bezel = 14;
  return (
    <div
      style={{
        width: (SCREEN_W + bezel * 2) * scale,
        height: (SCREEN_H + bezel * 2) * scale,
        borderRadius: 60 * scale,
        padding: bezel * scale,
        background: "linear-gradient(160deg,#1b2436,#0b111d)",
        boxShadow: `0 ${40 * scale}px ${90 * scale}px #000a, inset 0 0 ${
          2 * scale
        }px #ffffff22`,
        border: `${1.5 * scale}px solid #2a3652`,
      }}
    >
      <div
        style={{
          position: "relative",
          width: SCREEN_W * scale,
          height: SCREEN_H * scale,
          borderRadius: 46 * scale,
          overflow: "hidden",
          background: C.white,
        }}
      >
        {/* notch */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: "50%",
            transform: "translateX(-50%)",
            width: 120 * scale,
            height: 26 * scale,
            background: "#0b111d",
            borderBottomLeftRadius: 16 * scale,
            borderBottomRightRadius: 16 * scale,
            zIndex: 20,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            width: SCREEN_W,
            height: SCREEN_H,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

// Kursor/jari yang "menekan": lingkaran + ripple saat tap.
export const Tap: React.FC<{ x: number; y: number; press: number }> = ({
  x,
  y,
  press,
}) => {
  return (
    <div style={{ position: "absolute", left: x, top: y, zIndex: 30 }}>
      <div
        style={{
          position: "absolute",
          width: 46,
          height: 46,
          marginLeft: -23,
          marginTop: -23,
          borderRadius: 999,
          border: `3px solid ${C.blue500}`,
          opacity: press * (1 - press) * 4,
          transform: `scale(${0.6 + press * 1.1})`,
        }}
      />
      <div
        style={{
          width: 26,
          height: 26,
          marginLeft: -13,
          marginTop: -13,
          borderRadius: 999,
          background: "#1b2436cc",
          border: "2px solid #fff",
          transform: `scale(${1 - press * 0.2})`,
        }}
      />
    </div>
  );
};
