import {Audio} from "@remotion/media";
import {TransitionSeries, springTiming} from "@remotion/transitions";
import {fade} from "@remotion/transitions/fade";
import {slide} from "@remotion/transitions/slide";
import {AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig} from "remotion";

const BLUE = "#1687f8";
const INK = "#0b1220";
const ease = Easing.bezier(0.16, 1, 0.3, 1);

const Stage = ({dark = false}: {dark?: boolean}) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{background: dark ? "radial-gradient(circle at 75% 20%,#123d70 0%,#07101f 48%,#050b15 100%)" : "linear-gradient(135deg,#f8fbff 0%,#eef6ff 50%,#ffffff 100%)", overflow: "hidden"}}>
    <div style={{position: "absolute", inset: -200, opacity: dark ? .1 : .42, backgroundImage: `linear-gradient(${dark ? "#fff" : "#60a5fa"} 1px,transparent 1px),linear-gradient(90deg,${dark ? "#fff" : "#60a5fa"} 1px,transparent 1px)`, backgroundSize: "78px 78px", translate: `${-(frame * .6) % 78}px ${-(frame * .3) % 78}px`, rotate: "-8deg", scale: 1.15}} />
    <div style={{position: "absolute", width: 820, height: 820, borderRadius: 999, left: -350 + frame * .7, top: -420, background: "radial-gradient(circle,rgba(22,135,248,.34),rgba(22,135,248,0) 67%)"}} />
    <div style={{position: "absolute", width: 650, height: 650, borderRadius: 999, right: -270 - frame * .35, bottom: -360, background: "radial-gradient(circle,rgba(56,189,248,.24),rgba(56,189,248,0) 66%)"}} />
  </AbsoluteFill>;
};

const Brand = ({light = false}: {light?: boolean}) => <div style={{display: "flex", alignItems: "center", gap: 18}}><Img src={staticFile("bookinaja-logo.webp")} style={{width: 64, height: 64, objectFit: "contain"}} /><span style={{fontSize: 33, fontWeight: 800, letterSpacing: -1.4, color: light ? "white" : INK}}>bookinaja</span></div>;

const Orbital = () => {
  const frame = useCurrentFrame();
  return <div style={{position: "absolute", left: "50%", top: "50%", width: 780, height: 780, translate: "-50% -50%", rotate: `${frame * .7}deg`}}>
    {[0,1,2].map((i) => <div key={i} style={{position: "absolute", inset: 65 + i * 80, borderRadius: 999, border: `2px solid rgba(22,135,248,${.28 - i * .06})`, rotate: `${i * 18}deg`, scale: `${1 + Math.sin((frame + i * 15) / 18) * .03}`}} />)}
    {[0,1,2,3].map((i) => <div key={i} style={{position: "absolute", width: 18 + i * 4, height: 18 + i * 4, borderRadius: 99, background: i % 2 ? "#38bdf8" : BLUE, left: 370 + Math.cos(frame / 18 + i * 1.57) * (260 - i * 22), top: 370 + Math.sin(frame / 18 + i * 1.57) * (260 - i * 22), boxShadow: "0 0 30px rgba(22,135,248,.7)"}} />)}
  </div>;
};

export const HeroMotion = () => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return <AbsoluteFill style={{fontFamily: "Inter"}}><Stage /><Orbital />
    <div style={{position: "absolute", left: 105, top: 72, opacity: interpolate(frame,[0,.4*fps],[0,1],{extrapolateRight:"clamp",easing:ease})}}><Brand /></div>
    <div style={{position: "absolute", left: 105, top: 285, width: 1260}}>
      <div style={{fontSize: 112, lineHeight: .98, fontWeight: 800, letterSpacing: -7, color: INK, clipPath: `inset(0 ${interpolate(frame,[0,.75*fps],[100,0],{extrapolateRight:"clamp",easing:ease})}% 0 0)`}}>Bisnis ramai.</div>
      <div style={{fontSize: 112, lineHeight: .98, fontWeight: 800, letterSpacing: -7, color: BLUE, marginTop: 12, translate: `${interpolate(frame,[.18*fps,.9*fps],[-100,0],{extrapolateLeft:"clamp",extrapolateRight:"clamp",easing:ease})}px 0`, opacity: interpolate(frame,[.18*fps,.65*fps],[0,1],{extrapolateLeft:"clamp",extrapolateRight:"clamp",easing:ease})}}>Tetap terkendali.</div>
    </div>
    <div style={{position: "absolute", right: 120, bottom: 74, padding: "15px 23px", borderRadius: 999, background: "rgba(255,255,255,.72)", border: "1px solid #dbeafe", color: "#475467", fontSize: 22, fontWeight: 600, backdropFilter: "blur(12px)", translate: `${interpolate(frame,[.6*fps,1.15*fps],[80,0],{extrapolateLeft:"clamp",extrapolateRight:"clamp",easing:ease})}px 0`}}>Untuk bisnis reservasi Indonesia</div>
  </AbsoluteFill>;
};

const BookingCard = ({index}: {index: number}) => {
  const frame = useCurrentFrame();
  return <div style={{position: "absolute", width: 630, height: 390, borderRadius: 28, background: "rgba(255,255,255,.94)", border: "1px solid #e4e7ec", boxShadow: "0 42px 90px rgba(2,12,27,.28)", padding: 30, transform: `perspective(1200px) rotateY(-13deg) rotateX(6deg) translate3d(${index * 105}px,${index * 82}px,${-index * 100}px)`, opacity: 1-index*.19, left: 1040-index*85, top: 210-index*48 + Math.sin((frame+index*8)/14)*7}}>
    <div style={{display: "flex", justifyContent: "space-between", alignItems: "center"}}><b style={{fontSize: 25, color: INK}}>Hari ini</b><span style={{padding: "9px 14px", borderRadius: 10, color: "#b42318", background: "#fef3f2", fontSize: 17, fontWeight: 700}}>+12 chat</span></div>
    <div style={{display: "grid", gridTemplateColumns: "90px repeat(3,1fr)", gap: 11, marginTop: 28}}>{["09.00","Lap. 1","Cek ulang","Menunggu","10.00","Lap. 2","Berubah","Menunggu","11.00","Studio","Cek ulang","Masuk"].map((x,i)=><div key={i} style={{height: 57, display:"grid",placeItems:"center",borderRadius:11,fontSize:16,color:i%4>1?(x==="Berubah"?"#b42318":"#475467"):"#475467",background:x==="Berubah"?"#fef3f2":i%4>1?"#f9fafb":"#f2f4f7",fontWeight:i%4===1?600:400}}>{x}</div>)}</div>
  </div>;
};

export const BookingMotion = () => {
  const frame = useCurrentFrame(); const {fps}=useVideoConfig();
  return <AbsoluteFill style={{fontFamily:"Inter"}}><Stage dark />
    <div style={{position:"absolute",left:105,top:72}}><Brand light /></div>
    <div style={{position:"absolute",left:105,top:270,width:790,color:"white"}}><div style={{fontSize:26,fontWeight:800,letterSpacing:3,color:"#60a5fa"}}>SAAT SEMUA DATANG BERSAMA</div><div style={{fontSize:86,lineHeight:1.02,fontWeight:800,letterSpacing:-5,marginTop:24,translate:`0 ${interpolate(frame,[0,.55*fps],[70,0],{extrapolateRight:"clamp",easing:ease})}px`,opacity:interpolate(frame,[0,.4*fps],[0,1],{extrapolateRight:"clamp"})}}>Chat menumpuk.<br/>Jadwal berubah.</div><div style={{fontSize:29,color:"#a9b4c8",marginTop:28}}>Satu perubahan kecil bisa mengganggu seluruh alur.</div></div>
    {[2,1,0].map((i)=><BookingCard key={i} index={i} />)}
  </AbsoluteFill>;
};

export const OperationsMotion = () => {
  const frame=useCurrentFrame(); const {fps}=useVideoConfig();
  return <AbsoluteFill style={{fontFamily:"Inter"}}><Stage />
    <div style={{position:"absolute",left:105,top:72}}><Brand /></div>
    <div style={{position:"absolute",left:105,top:270,width:710}}><div style={{fontSize:26,fontWeight:800,letterSpacing:3,color:BLUE}}>ALUR YANG LEBIH RINGKAS</div><div style={{fontSize:87,lineHeight:1.03,fontWeight:800,letterSpacing:-5,color:INK,marginTop:24}}>Booking. Kasir.<br/><span style={{color:BLUE}}>Laporan.</span></div><div style={{fontSize:29,color:"#667085",marginTop:28}}>Bergerak bersama dalam satu dashboard.</div></div>
    <div style={{position:"absolute",right:105,top:205,width:760,height:610,borderRadius:34,background:"white",border:"1px solid #e4e7ec",boxShadow:"0 40px 100px rgba(15,23,42,.18)",padding:38,rotate:`${interpolate(frame,[0,.7*fps],[3,0],{extrapolateRight:"clamp",easing:ease})}deg`,scale:interpolate(frame,[0,.7*fps],[.84,1],{extrapolateRight:"clamp",easing:ease,output:"perceptual-scale"})}}>
      <div style={{fontSize:20,color:"#667085"}}>Omzet hari ini</div><div style={{fontSize:48,fontWeight:800,color:INK,marginTop:7}}>Rp 8.420.000</div><div style={{height:270,display:"flex",alignItems:"flex-end",gap:18,borderBottom:"1px solid #d0d5dd",marginTop:28}}>{[56,90,72,128,106,168,202].map((h,i)=><div key={i} style={{height:h+Math.sin((frame+i*4)/9)*8,flex:1,borderRadius:"11px 11px 0 0",background:i>4?BLUE:"#d1e9ff"}} />)}</div><div style={{display:"flex",gap:15,marginTop:30}}>{["Booking","POS Kasir","Laporan"].map((x,i)=><div key={x} style={{flex:1,padding:17,borderRadius:14,textAlign:"center",fontWeight:700,fontSize:18,background:i===2?"#eff8ff":"#f9fafb",color:i===2?BLUE:INK}}>{x}</div>)}</div>
    </div>
  </AbsoluteFill>;
};

export const MascotIntroMotion = () => {
  const frame=useCurrentFrame(); const {fps}=useVideoConfig();
  return <AbsoluteFill style={{fontFamily:"Inter"}}><Stage />
    <div style={{position:"absolute",left:105,top:72}}><Brand /></div>
    <div style={{position:"absolute",left:120,top:270,width:840}}><div style={{fontSize:29,fontWeight:800,letterSpacing:3,color:BLUE}}>DI BALIK BISNIS YANG RAMAI</div><div style={{fontSize:91,lineHeight:1.02,fontWeight:800,letterSpacing:-5,color:INK,marginTop:24,opacity:interpolate(frame,[0,.35*fps],[0,1],{extrapolateRight:"clamp"}),translate:`0 ${interpolate(frame,[0,.5*fps],[55,0],{extrapolateRight:"clamp",easing:ease})}px`}}>Ada cara yang<br/><span style={{color:BLUE}}>lebih ringan.</span></div></div>
    <div style={{position:"absolute",right:145,bottom:-20,width:620,height:720}}><div style={{position:"absolute",width:500,height:500,borderRadius:999,background:"radial-gradient(circle,rgba(22,135,248,.22),rgba(22,135,248,0) 68%)",left:70,top:110,scale:1+Math.sin(frame/7)*.035}}/><Img src={staticFile("mascot-happy.webp")} style={{position:"absolute",width:580,height:680,objectFit:"contain",bottom:0,right:0,scale:interpolate(frame,[0,.55*fps],[.68,1],{extrapolateRight:"clamp",easing:Easing.spring({damping:13}),output:"perceptual-scale"}),rotate:`${interpolate(frame,[0,.5*fps],[8,0],{extrapolateRight:"clamp",easing:ease})}deg`,filter:"drop-shadow(0 28px 32px rgba(15,23,42,.22))"}} /></div>
  </AbsoluteFill>;
};

export const MascotFlowMotion = () => {
  const frame=useCurrentFrame(); const {fps}=useVideoConfig();
  return <AbsoluteFill style={{fontFamily:"Inter"}}><Stage dark />
    <div style={{position:"absolute",left:105,top:72}}><Brand light /></div>
    <Img src={staticFile("mascot-working.webp")} style={{position:"absolute",width:610,height:690,objectFit:"contain",left:150,bottom:-25,translate:`${interpolate(frame,[0,.55*fps],[-100,0],{extrapolateRight:"clamp",easing:ease})}px 0`,scale:interpolate(frame,[0,.55*fps],[.82,1],{extrapolateRight:"clamp",easing:ease,output:"perceptual-scale"}),filter:"drop-shadow(0 30px 38px rgba(0,0,0,.36))"}} />
    <div style={{position:"absolute",right:125,top:255,width:860,color:"white"}}><div style={{fontSize:28,fontWeight:800,letterSpacing:3,color:"#60a5fa"}}>KETIKA SEMUANYA TERHUBUNG</div><div style={{fontSize:88,lineHeight:1.02,fontWeight:800,letterSpacing:-5,marginTop:24}}>Alur kerja mulai<br/><span style={{color:"#60a5fa"}}>terasa sederhana.</span></div><div style={{display:"flex",gap:16,marginTop:34}}>{["Booking","Kasir","Laporan"].map((x,i)=><div key={x} style={{padding:"15px 23px",borderRadius:999,border:"1px solid #334155",background:i===0?"rgba(22,135,248,.18)":"rgba(255,255,255,.04)",fontSize:20,color:"#dbeafe",translate:`0 ${interpolate(frame,[i*.1*fps,(.35+i*.1)*fps],[30,0],{extrapolateLeft:"clamp",extrapolateRight:"clamp",easing:ease})}px`,opacity:interpolate(frame,[i*.1*fps,(.3+i*.1)*fps],[0,1],{extrapolateLeft:"clamp",extrapolateRight:"clamp"})}}>{x}</div>)}</div></div>
  </AbsoluteFill>;
};

export const FinalMotion = () => {
  const frame=useCurrentFrame(); const {fps}=useVideoConfig();
  const pulse=1+Math.sin(frame/8)*.018;
  return <AbsoluteFill style={{fontFamily:"Inter",background:"radial-gradient(circle at 50% 42%,#144a87 0%,#0b2342 42%,#050b15 100%)",color:"white",alignItems:"center",justifyContent:"center",overflow:"hidden"}}>
    <div style={{position:"absolute",width:900,height:900,borderRadius:999,border:"2px solid rgba(96,165,250,.18)",scale:pulse,boxShadow:"0 0 140px rgba(22,135,248,.16) inset"}} />
    <div style={{position:"absolute",width:670,height:670,borderRadius:999,border:"1px solid rgba(96,165,250,.28)",rotate:`${frame*.8}deg`}} />
    <Img src={staticFile("bookinaja-logo.webp")} style={{width:210,height:210,objectFit:"contain",scale:interpolate(frame,[0,.65*fps],[.2,1],{extrapolateRight:"clamp",easing:Easing.spring({damping:12}),output:"perceptual-scale"}),filter:"drop-shadow(0 20px 35px rgba(0,0,0,.35))"}} />
    <div style={{fontSize:78,fontWeight:800,letterSpacing:-4,marginTop:22,opacity:interpolate(frame,[.25*fps,.7*fps],[0,1],{extrapolateRight:"clamp"})}}>bookinaja</div>
    <div style={{fontSize:36,color:"#bfdbfe",marginTop:18,opacity:interpolate(frame,[.5*fps,.95*fps],[0,1],{extrapolateRight:"clamp"})}}>Cara kerja yang terasa lebih ringan.</div>
    <div style={{fontSize:22,fontWeight:700,letterSpacing:.5,background:"white",color:"#0b4d8c",padding:"17px 30px",borderRadius:999,marginTop:38,boxShadow:"0 16px 38px rgba(0,0,0,.25)",translate:`0 ${interpolate(frame,[.7*fps,1.1*fps],[36,0],{extrapolateLeft:"clamp",extrapolateRight:"clamp",easing:ease})}px`,opacity:interpolate(frame,[.7*fps,1.05*fps],[0,1],{extrapolateLeft:"clamp",extrapolateRight:"clamp"})}}>Kenal lebih dekat</div>
  </AbsoluteFill>;
};

export const BookinajaMotionIntro = () => <>
  <Audio src={staticFile("bookinaja-motion-bed.wav")} volume={0.72} />
  <TransitionSeries>
    <TransitionSeries.Sequence name="Hero" durationInFrames={50}><HeroMotion /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={slide({direction:"from-right"})} timing={springTiming({durationInFrames:6,config:{damping:200}})} />
    <TransitionSeries.Sequence name="Mascot-Intro" durationInFrames={50}><MascotIntroMotion /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={fade()} timing={springTiming({durationInFrames:6,config:{damping:200}})} />
    <TransitionSeries.Sequence name="Problem" durationInFrames={50}><BookingMotion /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={slide({direction:"from-left"})} timing={springTiming({durationInFrames:6,config:{damping:200}})} />
    <TransitionSeries.Sequence name="Mascot-Flow" durationInFrames={50}><MascotFlowMotion /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={fade()} timing={springTiming({durationInFrames:6,config:{damping:200}})} />
    <TransitionSeries.Sequence name="Use-Case" durationInFrames={50}><OperationsMotion /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={slide({direction:"from-bottom"})} timing={springTiming({durationInFrames:6,config:{damping:200}})} />
    <TransitionSeries.Sequence name="CTA" durationInFrames={50}><FinalMotion /></TransitionSeries.Sequence>
  </TransitionSeries>
</>;
