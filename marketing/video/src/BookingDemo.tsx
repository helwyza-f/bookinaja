import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { Background } from "./components/Background";
import { SceneWrap } from "./components/SceneWrap";
import { SceneCTA } from "./scenes/Scenes";
import { ScenePhoneBooking } from "./scenes/PhoneBooking";
import { VOICEOVER_FILE } from "./config";

// Demo produk (tanpa intro): langsung alur booking online di HP → CTA.
const S = [
  { from: 0, dur: 456, el: <ScenePhoneBooking /> },
  { from: 450, dur: 78, el: <SceneCTA /> },
];

export const BookingDemo: React.FC = () => {
  return (
    <AbsoluteFill>
      <Background />
      {S.map((s, i) => (
        <Sequence key={i} from={s.from} durationInFrames={s.dur}>
          <SceneWrap durationInFrames={s.dur}>{s.el}</SceneWrap>
        </Sequence>
      ))}
      {/* Voiceover otomatis ikut begitu VOICEOVER_FILE di-set (lihat config.ts) */}
      {VOICEOVER_FILE && <Audio src={staticFile(VOICEOVER_FILE)} />}
    </AbsoluteFill>
  );
};
