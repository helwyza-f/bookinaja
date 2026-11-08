import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { Background } from "./components/Background";
import { SceneWrap } from "./components/SceneWrap";
import {
  SceneLogo,
  SceneTagline,
  SceneFeatures,
  SceneStats,
  SceneCTA,
} from "./scenes/Scenes";

// 15 detik @ 30fps = 450 frame. Scene saling tumpang 6 frame untuk crossfade.
const S = [
  { from: 0, dur: 96, el: <SceneLogo /> },
  { from: 90, dur: 96, el: <SceneTagline /> },
  { from: 180, dur: 132, el: <SceneFeatures /> },
  { from: 306, dur: 78, el: <SceneStats /> },
  { from: 378, dur: 72, el: <SceneCTA /> },
];

export const Intro: React.FC = () => {
  return (
    <AbsoluteFill>
      <Background />
      {S.map((s, i) => (
        <Sequence key={i} from={s.from} durationInFrames={s.dur}>
          <SceneWrap durationInFrames={s.dur}>{s.el}</SceneWrap>
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
