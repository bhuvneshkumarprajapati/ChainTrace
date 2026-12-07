import { useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { journeyCamera } from "../../lib/journeyProgress";

const dark="#123238", metal="#296268", top="#558f8c", mint="#54f5cf", light="#b4f8e6";
function Box({ p=[0,0,0], s=[1,1,1], c=metal, glow=false, opacity=1, rotation=[0,0,0] }) {
  return <mesh position={p} rotation={rotation}><boxGeometry args={s}/><meshStandardMaterial color={c} roughness={.37} metalness={.45} emissive={glow?c:"#000000"} emissiveIntensity={glow?1.25:0} transparent={opacity<1} opacity={opacity}/></mesh>;
}
function Cylinder({ p, r=.3, h=1, c=metal, glow=false, rotation=[0,0,0] }) {
  return <mesh position={p} rotation={rotation}><cylinderGeometry args={[r,r,h,32]}/><meshStandardMaterial color={c} metalness={.55} roughness={.3} emissive={glow?c:"#000000"} emissiveIntensity={glow?1.5:0}/></mesh>;
}
function Ring({ p, r=1, c={mint} }) {
  return <mesh position={p} rotation={[-Math.PI/2,0,0]}><torusGeometry args={[r,.018,8,80]}/><meshBasicMaterial color={c}/></mesh>;
}
function Platform({ children }) {
  return <group><Box p={[0,-.17,0]} s={[7.5,.34,6.6]} c="#102a2f"/><Box p={[0,.02,0]} s={[7.2,.035,6.3]} c="#1b4146"/>
    {[-3.62,3.62].map(x=><Box key={x} p={[x,.04,0]} s={[.04,.025,6.3]} c={mint} glow/>)}
    {[-3.17,3.17].map(z=><Box key={z} p={[0,.04,z]} s={[7.25,.025,.04]} c={mint} glow/>)}
    {children}</group>;
}
function QR({ p=[0,0,0], scale=.75 }) {
  // Decorative finder pattern only; not a real product identifier or verification result.
  const cells=[];
  for(let x=0;x<9;x++) for(let y=0;y<9;y++) {
    const finder=(x<3&&y<3)||(x>5&&y<3)||(x<3&&y>5);
    if(finder || (x*7+y*11+x*y)%5<2) cells.push([x,y]);
  }
  return <group position={p} scale={scale}><Box s={[1.04,1.04,.025]} c={light}/>{cells.map(([x,y])=><Box key={x+":"+y} p={[(x-4)*.105,(y-4)*.105,.024]} s={[.092,.092,.012]} c="#05272a"/>)}</group>;
}
function Product({ p, scale=1 }) {
  return <group position={p} scale={scale}><Box p={[0,.5,0]} s={[.82,1,.64]} c={metal}/><Box p={[0,1.03,0]} s={[.86,.06,.68]} c={top}/><QR p={[0,.52,.33]} scale={.49}/><Box p={[0,.14,.33]} s={[.61,.05,.02]} c={mint} glow/></group>;
}
function Factory({ roof, belt }) {
  return <Platform>
    <Box p={[-1.3,.23,-.4]} s={[3.7,.46,3.4]} c={dark}/>
    <Box p={[-3,1.2,-.4]} s={[.18,2,3.4]}/>
    <Box p={[-1.3,1.2,-2.05]} s={[3.7,2,.18]}/>
    {[-2.65,-1.5,-.35].map(x=><Box key={x} p={[x,1.25,-1.91]} s={[.78,.66,.04]} c={mint} glow/>)}
    <group ref={roof}><Box p={[-1.3,2.32,-.4]} s={[3.95,.22,3.65]} c={top}/>{[-2.4,-1.6].map(x=><group key={x}><Cylinder p={[x,2.92,-1.2]} r={.17} h={1.05}/><Cylinder p={[x,3.48,-1.2]} r={.23} h={.12} c={mint}/></group>)}</group>
    <Box p={[.95,.46,1.12]} s={[4.25,.56,.95]} c={dark}/>
    {Array.from({length:12},(_,i)=><Cylinder key={i} p={[-1+i*.35,.79,1.12]} r={.105} h={.93} rotation={[Math.PI/2,0,0]} c={top}/>)}
    <group ref={belt}>{[-.5,.65,1.8].map(x=><Product key={x} p={[x,.86,1.12]} scale={.56}/>)}</group>
    <Cylinder p={[2.15,.32,-.7]} r={.4} h={.62} c={metal}/><Cylinder p={[2.15,1.25,-.7]} r={.14} h={1.5} c={mint}/>
    <Box p={[1.75,2.02,-.7]} s={[1.1,.2,.22]} rotation={[0,0,-.4]} c={top}/><Box p={[1.15,1.63,-.7]} s={[.18,.78,.19]} rotation={[0,0,.4]} c={metal}/>
  </Platform>;
}
function Register({ stack }) {
  return <Platform><Product p={[-2,0,1.15]} scale={1.6}/><Ring p={[-2,.05,1.15]} r={1.15}/>
    <group ref={stack}>{[0,1,2].map(i=><group key={i}><Cylinder p={[1.25,.65+i*.65,-.7]} r={1.26} h={.52} c={metal}/><Cylinder p={[1.25,.94+i*.65,-.7]} r={1.28} h={.07} c={mint} glow/></group>)}</group>
    <Box p={[1.3,2.9,-.7]} s={[2.3,.12,1.5]} c={mint} glow opacity={.55}/>
    <Box p={[0,1.15,.45]} s={[2.7,.05,.045]} c={mint} glow rotation={[0,.55,0]}/><Ring p={[1.25,.05,-.7]} r={1.6}/>
    {[0,1,2].map(i=><Box key={i} p={[-1.1+i*.6,2.15,.45]} s={[.15,.15,.15]} c={mint} glow/>)}
  </Platform>;
}
function Proof({ blocks }) {
  return <Platform><group ref={blocks}>
    {[-2.2,0,2.2].map((x,i)=><group key={x} position={[x,1.25,i===1?-.3:.15]} rotation={[0,.18+i*.12,0]}>
      <Box s={[1.48,1.48,1.48]} c="#1b5f58" opacity={.65}/><Box s={[.86,.86,.86]} c={mint} glow opacity={.85}/>
      {[-.76,.76].map(a=>[-.76,.76].map(b=><group key={a+":"+b}><Box p={[0,a,b]} s={[1.55,.035,.035]} c={mint} glow/><Box p={[a,0,b]} s={[.035,1.55,.035]} c={mint} glow/><Box p={[a,b,0]} s={[.035,.035,1.55]} c={mint} glow/></group>))}
    </group>)}
    <Box p={[-1.1,1.25,0]} s={[.95,.055,.055]} c={mint} glow/><Box p={[1.1,1.25,0]} s={[.95,.055,.055]} c={mint} glow/>
    </group>{[-2.2,0,2.2].map(x=><Ring key={x} p={[x,.08,0]} r={1.02}/>)}
    <Box p={[0,.09,0]} s={[5.6,.04,.07]} c={mint} glow/>
  </Platform>;
}
function Supply({ vehicle }) {
  return <Platform>
    <Box p={[-2.15,.8,-1.3]} s={[2.5,1.55,2.5]} c={metal}/><Box p={[-2.15,1.73,-1.3]} s={[2.8,.24,2.8]} c={top}/>
    <Box p={[-2.15,.66,.02]} s={[1.25,1.22,.08]} c={dark}/>
    {[-2.8,-1.5].map(x=><Product key={x} p={[x,0,.55]} scale={.65}/>)}
    <Box p={[.1,.07,1.55]} s={[6.5,.03,1.4]} c="#2d4548"/>
    {Array.from({length:10},(_,i)=><Box key={i} p={[-2.8+i*.62,.095,1.55]} s={[.27,.02,.045]} c={light}/>)}
    <group ref={vehicle} position={[.95,0,1.35]}>
      <Box p={[0,.7,0]} s={[2.1,.95,1.02]} c={metal}/><Box p={[1.3,.57,0]} s={[.68,.75,1.02]} c={top}/>
      <Box p={[1.65,.77,0]} s={[.025,.33,.8]} c={light}/><Box p={[0,.68,.52]} s={[1.3,.065,.025]} c={mint} glow/>
      {[-.7,1.25].map(x=>[-.53,.53].map(z=><Cylinder key={x+":"+z} p={[x,.24,z]} r={.24} h={.16} c="#071217" rotation={[Math.PI/2,0,0]}/>))}
    </group>
    <Cylinder p={[2.6,.5,-1.65]} r={.12} h={.95} c={mint}/><Ring p={[2.6,.1,-1.65]} r={.76}/><mesh position={[2.6,1.3,-1.65]}><sphereGeometry args={[.29,20,20]}/><meshBasicMaterial color={mint}/></mesh>
  </Platform>;
}
function Verify({ phone, scan }) {
  return <Platform><Product p={[-1.7,0,.2]} scale={2.05}/><Ring p={[-1.7,.055,.2]} r={1.2}/>
    <group ref={phone} position={[1.25,1.7,.5]} rotation={[0,-.25,-.08]}>
      <Box s={[1.55,3,.22]} c="#091b23"/><Box p={[0,0,.125]} s={[1.39,2.78,.035]} c="#15474b"/>
      <Box p={[0,.99,.15]} s={[.92,.09,.025]} c={mint} glow/><QR p={[0,.34,.16]} scale={1.0}/>
      <group ref={scan}><Box p={[0,.34,.21]} s={[1.2,.035,.035]} c={mint} glow/></group>
      <Box p={[-.17,-.77,.17]} s={[.37,.07,.04]} rotation={[0,0,-.78]} c={mint} glow/><Box p={[.11,-.66,.17]} s={[.63,.07,.04]} rotation={[0,0,.78]} c={mint} glow/>
      <Box p={[0,-1.12,.155]} s={[.88,.07,.025]} c={light}/>
    </group>
    <Ring p={[1.3,.06,.5]} r={1.45}/><Box p={[0,.1,.5]} s={[2.2,.025,.06]} c={mint} glow/>
  </Platform>;
}
function World({ progress, onUnavailable }) {
  const roof=useRef(null),belt=useRef(null),stack=useRef(null),blocks=useRef(null),vehicle=useRef(null),phone=useRef(null),scan=useRef(null);
  const {camera,gl,invalidate}=useThree();
  const target=useRef(new Vector3());
  useEffect(()=>{invalidate();},[progress,invalidate]);
  useEffect(()=>{
    const canvas=gl.domElement;
    function lost(event){event.preventDefault();onUnavailable();}
    canvas.addEventListener("webglcontextlost",lost);
    return ()=>canvas.removeEventListener("webglcontextlost",lost);
  },[gl,onUnavailable]);
  useFrame(()=>{
    const v=journeyCamera(progress);
    const p=progress*4;
    const local=Math.min(1,Math.max(0,p));
    const explode=Math.sin(local*Math.PI);
    if(roof.current)roof.current.position.y=explode*1.25;
    if(belt.current)belt.current.position.x=local*.65;
    if(stack.current)stack.current.position.y=Math.sin(Math.min(1,Math.abs(p-1))*Math.PI)*.38;
    if(blocks.current)blocks.current.rotation.y=(p-2)*.13;
    if(vehicle.current)vehicle.current.position.x=.5+Math.min(1,Math.max(-1,p-3))*.8;
    if(phone.current)phone.current.rotation.y=-.25+(p-4)*.12;
    if(scan.current)scan.current.position.y=Math.sin((p-3)*Math.PI*2)*.39;
    // Perspective camera glides through the whole chain; scroll position is the clock.
    const angle=.68+progress*.26;
    const radius=10.8+Math.cos(progress*Math.PI*8)*.9;
    target.current.set(v.x,1.05,0);
    camera.position.set(v.x+Math.sin(angle)*radius,6.8-Math.sin(progress*Math.PI)*1.3,Math.cos(angle)*radius);
    camera.lookAt(target.current);
  });
  return <>
    <color attach="background" args={["#081417"]}/><fog attach="fog" args={["#081417",20,44]}/>
    <ambientLight intensity={1.45}/><directionalLight position={[3,9,5]} color="#c1fff2" intensity={2.1}/><directionalLight position={[-4,4,-6]} color="#30e4bc" intensity={1.6}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[22,-.36,0]}><planeGeometry args={[72,28]}/><meshStandardMaterial color="#081a1e" roughness={.82} metalness={.12}/></mesh>
    <gridHelper args={[64,64,"#194b4d","#123337"]} position={[22,-.35,0]}/>
    <group position={[0,0,0]}><Factory roof={roof} belt={belt}/></group>
    <group position={[11,0,0]}><Register stack={stack}/></group>
    <group position={[22,0,0]}><Proof blocks={blocks}/></group>
    <group position={[33,0,0]}><Supply vehicle={vehicle}/></group>
    <group position={[44,0,0]}><Verify phone={phone} scan={scan}/></group>
  </>;
}
function NoWebGL({ onUnavailable }) {
  useEffect(()=>{onUnavailable();},[onUnavailable]);
  return null;
}
export default function JourneyScene({ progress,onUnavailable }) {
  return <Canvas camera={{fov:43,near:.1,far:85,position:[7,7,10]}} dpr={[1,1.5]} frameloop="demand" gl={{antialias:true,powerPreference:"low-power"}} fallback={<NoWebGL onUnavailable={onUnavailable}/>}>
    <World progress={progress} onUnavailable={onUnavailable}/>
  </Canvas>;
}
