import React from "react";
import { Composition } from "remotion";
import { Intro } from "./Intro";
import { ShotDemo, SHOT_DEMO_DURATION } from "./ShotDemo";

// Vertical (9:16) saja — untuk IG/TikTok/Status/WA.
export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="IntroVertical"
        component={Intro}
        durationInFrames={450}
        fps={30}
        width={1080}
        height={1920}
      />
      {/* Demo booking pakai screenshot app asli (Playdate Station) */}
      <Composition
        id="ShotDemoVertical"
        component={ShotDemo}
        durationInFrames={SHOT_DEMO_DURATION}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
