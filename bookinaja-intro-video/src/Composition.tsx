import {loadFont} from "@remotion/fonts";
import {Audio} from "@remotion/media";
import {BookinajaMotionIntro} from "./MotionIntro";
import {AbsoluteFill, Composition, Easing, Img, Series, interpolate, staticFile, useCurrentFrame, useVideoConfig} from "remotion";

await Promise.all([
  loadFont({family: "Inter", url: staticFile("Inter-400.ttf"), weight: "400"}),
  loadFont({family: "Inter", url: staticFile("Inter-600.ttf"), weight: "600"}),
  loadFont({family: "Inter", url: staticFile("Inter-800.ttf"), weight: "800"}),
]);

const blue = "#1687f8";
const ink = "#101828";
const muted = "#667085";
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const fade = (frame: number, fps: number, start = 0) => interpolate(frame, [start * fps, (start + 0.55) * fps], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease});

const Background = ({dark = false}: {dark?: boolean}) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{backgroundColor: dark ? "#07101f" : "#f8fafc", overflow: "hidden"}}>
    <div style={{position: "absolute", inset: 0, opacity: dark ? 0.16 : 0.5, backgroundImage: `linear-gradient(${dark ? "#ffffff10" : "#0f172a09"} 1px, transparent 1px), linear-gradient(90deg, ${dark ? "#ffffff10" : "#0f172a09"} 1px, transparent 1px)`, backgroundSize: "64px 64px", translate: `${-(frame % 64)}px ${-(frame % 64)}px`}} />
    <div style={{position: "absolute", width: 760, height: 760, borderRadius: 999, left: -260, top: -360, background: "radial-gradient(circle, rgba(22,135,248,.28), rgba(22,135,248,0) 68%)"}} />
    <div style={{position: "absolute", width: 700, height: 700, borderRadius: 999, right: -260, bottom: -390, background: "radial-gradient(circle, rgba(56,189,248,.20), rgba(56,189,248,0) 68%)"}} />
  </AbsoluteFill>;
};

const MiniLogo = ({light = false}: {light?: boolean}) => <div style={{display: "flex", alignItems: "center", gap: 18}}>
  <Img src={staticFile("bookinaja-logo.webp")} style={{width: 62, height: 62, objectFit: "contain"}} />
  <div style={{fontSize: 32, fontWeight: 800, letterSpacing: -1.3, color: light ? "white" : ink}}>bookinaja</div>
</div>;

export const OpeningScene = () => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return <AbsoluteFill style={{fontFamily: "Inter"}}>
    <Background />
    <div style={{position: "absolute", left: 112, right: 112, top: 78, display: "flex", justifyContent: "space-between", alignItems: "center", opacity: fade(frame, fps)}}>
      <MiniLogo /><div style={{fontSize: 23, fontWeight: 600, color: muted, padding: "14px 22px", borderRadius: 999, background: "white", border: "1px solid #e4e7ec"}}>Platform bisnis serba terhubung</div>
    </div>
    <div style={{position: "absolute", left: 112, top: 262, width: 980}}>
      <div style={{fontSize: 92, lineHeight: 1.02, fontWeight: 800, letterSpacing: -5, color: ink, opacity: fade(frame, fps, .2), translate: `0 ${interpolate(frame, [.2 * fps, .9 * fps], [42, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease})}px`}}>Booking lebih mudah.<br /><span style={{color: blue}}>Operasional lebih rapi.</span></div>
      <div style={{marginTop: 34, fontSize: 34, lineHeight: 1.45, color: muted, width: 860, opacity: fade(frame, fps, .8)}}>Kelola reservasi, kasir, dan transaksi bisnis<br />dalam satu platform.</div>
    </div>
    <Img src={staticFile("bookinaja-mascot.webp")} style={{position: "absolute", width: 510, height: 510, objectFit: "contain", right: 72, bottom: 32, opacity: fade(frame, fps, .55), scale: interpolate(frame, [.55 * fps, 1.3 * fps], [.84, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease, output: "perceptual-scale"}), translate: `${interpolate(frame, [.55 * fps, 1.3 * fps], [80, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease})}px 0`}} />
  </AbsoluteFill>;
};

const CalendarMock = () => <div style={{width: 760, height: 600, background: "white", border: "1px solid #e4e7ec", borderRadius: 28, boxShadow: "0 40px 90px rgba(15,23,42,.15)", overflow: "hidden"}}>
  <div style={{height: 78, borderBottom: "1px solid #eaecf0", padding: "0 28px", display: "flex", alignItems: "center", justifyContent: "space-between"}}><b style={{fontSize: 24, color: ink}}>Kalender Booking</b><span style={{fontSize: 18, color: blue, background: "#eff8ff", padding: "10px 16px", borderRadius: 12, fontWeight: 600}}>Hari ini</span></div>
  <div style={{display: "grid", gridTemplateColumns: "150px repeat(4, 1fr)", padding: 22, gap: 10, fontSize: 17, color: muted}}>{[["Waktu","09.00","10.00","11.00","12.00"],["Lapangan 1","Tersedia","Dipesan","Dipesan","Tersedia"],["Lapangan 2","Dipesan","Tersedia","Tersedia","Dipesan"],["Studio A","Tersedia","Tersedia","Dipesan","Tersedia"]].flatMap((row, ri) => row.map((cell, ci) => <div key={`${ri}-${ci}`} style={{height: ri === 0 ? 46 : 88, display: "flex", alignItems: "center", justifyContent: ci === 0 ? "flex-start" : "center", padding: "0 12px", borderRadius: 12, background: ri === 0 ? "transparent" : ci === 0 ? "#f9fafb" : cell === "Dipesan" ? "#eff8ff" : "#f2f4f7", color: cell === "Dipesan" ? "#1570ef" : ci === 0 ? ink : muted, fontWeight: ci === 0 || ri === 0 ? 600 : 400}}>{cell}</div>))}</div>
</div>;

export const BookingScene = () => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return <AbsoluteFill style={{fontFamily: "Inter"}}><Background dark />
    <div style={{position: "absolute", left: 112, top: 80}}><MiniLogo light /></div>
    <div style={{position: "absolute", left: 112, top: 250, width: 680}}><div style={{fontSize: 28, fontWeight: 600, color: "#60a5fa", letterSpacing: 1.5, textTransform: "uppercase"}}>Reservasi real-time</div><div style={{fontSize: 82, lineHeight: 1.05, fontWeight: 800, letterSpacing: -4, color: "white", marginTop: 22}}>Pilih slot.<br />Langsung beres.</div><div style={{fontSize: 31, lineHeight: 1.5, color: "#a9b4c8", marginTop: 28}}>Tanpa chat bolak-balik.<br />Tanpa risiko bentrok jadwal.</div></div>
    <div style={{position: "absolute", right: 100, top: 230, rotate: `${interpolate(frame, [0, .8 * fps], [-3, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease})}deg`, translate: `${interpolate(frame, [0, .8 * fps], [120, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease})}px 0`, opacity: fade(frame, fps)}}><CalendarMock /></div>
    <div style={{position: "absolute", left: 112, bottom: 92, display: "flex", gap: 18}}>{["Ketersediaan live", "Anti overbooking", "Harga fleksibel"].map((label, i) => <div key={label} style={{padding: "14px 20px", border: "1px solid #334155", borderRadius: 999, color: "#dbeafe", fontSize: 20, opacity: fade(frame, fps, .65 + i * .14)}}>✓ {label}</div>)}</div>
  </AbsoluteFill>;
};

const PosMock = () => <div style={{width: 720, height: 560, borderRadius: 30, background: "white", border: "1px solid #e4e7ec", boxShadow: "0 38px 80px rgba(15,23,42,.18)", padding: 34}}>
  <div style={{display: "flex", justifyContent: "space-between", alignItems: "center"}}><div><div style={{fontSize: 20, color: muted}}>Penjualan hari ini</div><div style={{fontSize: 45, fontWeight: 800, color: ink, marginTop: 8}}>Rp 8.420.000</div></div><div style={{fontSize: 20, color: "#067647", background: "#ecfdf3", padding: "12px 16px", borderRadius: 14, fontWeight: 600}}>↗ 18,4%</div></div>
  <div style={{height: 230, marginTop: 34, display: "flex", alignItems: "flex-end", gap: 20, padding: "0 10px", borderBottom: "1px solid #d0d5dd"}}>{[42,70,55,92,76,118,138,165].map((h, i) => <div key={i} style={{flex: 1, height: h, borderRadius: "10px 10px 0 0", background: i > 5 ? blue : "#d1e9ff"}} />)}</div>
  <div style={{display: "flex", gap: 18, marginTop: 34}}>{["Booking", "POS Kasir", "Laporan"].map((x, i) => <div key={x} style={{flex: 1, padding: 18, borderRadius: 16, background: i === 1 ? "#eff8ff" : "#f9fafb", color: i === 1 ? "#1570ef" : ink, fontSize: 19, fontWeight: 600, textAlign: "center"}}>{x}</div>)}</div>
</div>;

export const OperationsScene = () => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return <AbsoluteFill style={{fontFamily: "Inter"}}><Background />
    <div style={{position: "absolute", left: 112, top: 80}}><MiniLogo /></div>
    <div style={{position: "absolute", left: 112, top: 260, width: 700}}><div style={{fontSize: 28, fontWeight: 600, color: blue, letterSpacing: 1.5, textTransform: "uppercase"}}>Satu sistem</div><div style={{fontSize: 80, lineHeight: 1.07, fontWeight: 800, letterSpacing: -4, color: ink, marginTop: 22}}>Booking, kasir,<br />dan laporan.</div><div style={{fontSize: 31, lineHeight: 1.5, color: muted, marginTop: 28}}>Semua transaksi tercatat.<br />Bisnis lebih mudah dipantau.</div></div>
    <div style={{position: "absolute", right: 110, top: 255, opacity: fade(frame, fps), scale: interpolate(frame, [0, .7 * fps], [.88, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease, output: "perceptual-scale"})}}><PosMock /></div>
  </AbsoluteFill>;
};

export const ClosingScene = () => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return <AbsoluteFill style={{fontFamily: "Inter", background: "linear-gradient(135deg,#07101f 0%,#0b2447 55%,#0a4a88 100%)", alignItems: "center", justifyContent: "center", color: "white"}}>
    <div style={{position: "absolute", width: 820, height: 820, borderRadius: 999, background: "radial-gradient(circle,rgba(22,135,248,.32),rgba(22,135,248,0) 66%)"}} />
    <Img src={staticFile("bookinaja-logo.webp")} style={{width: 170, height: 170, objectFit: "contain", opacity: fade(frame, fps), scale: interpolate(frame, [0, .7 * fps], [.72, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease, output: "perceptual-scale"})}} />
    <div style={{fontSize: 72, fontWeight: 800, letterSpacing: -3.5, marginTop: 26, opacity: fade(frame, fps, .25)}}>bookinaja</div>
    <div style={{fontSize: 36, color: "#bfdbfe", marginTop: 20, opacity: fade(frame, fps, .55)}}>Bisnis jalan. Kamu tetap tenang.</div>
    <div style={{fontSize: 24, fontWeight: 600, background: "white", color: "#0b4d8c", padding: "17px 30px", borderRadius: 999, marginTop: 42, opacity: fade(frame, fps, .85)}}>Mulai kelola bisnis dengan lebih mudah</div>
  </AbsoluteFill>;
};

export const BookinajaIntro = () => <>
  <Audio from={8} src={staticFile("ui-tick.wav")} volume={0.32} />
  <Audio from={60} src={staticFile("ui-tick.wav")} volume={0.48} />
  <Audio from={120} src={staticFile("ui-tick.wav")} volume={0.42} />
  <Audio from={180} src={staticFile("logo-chime.wav")} volume={0.75} />
  <Series>
    <Series.Sequence name="Pembuka" durationInFrames={60}><OpeningScene /></Series.Sequence>
    <Series.Sequence name="Booking" durationInFrames={60}><BookingScene /></Series.Sequence>
    <Series.Sequence name="Operasional" durationInFrames={60}><OperationsScene /></Series.Sequence>
    <Series.Sequence name="Penutup" durationInFrames={60}><ClosingScene /></Series.Sequence>
  </Series>
</>;

export const MyComposition = () => <>
  <Composition id="BookinajaIntro" component={BookinajaMotionIntro} durationInFrames={270} fps={30} width={1920} height={1080} />
</>;
