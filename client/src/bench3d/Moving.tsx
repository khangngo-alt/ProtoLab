import type { Part } from "@protolab/shared";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, CanvasTexture, SRGBColorSpace, type Group, type Mesh, type MeshBasicMaterial } from "three";
import { clamp01 } from "../parts/potentiometer";
import { SOIL } from "../parts/sensors";
import { sideOf } from "../parts/slideSwitch";
import type { Interaction } from "../parts/types";
import type { Snapshot } from "../runtime/simulation";
import type { Region } from "./face";
import { glowOf, turnedBy, type Glow } from "./live";
import { lay, lensColor, sideways, type Slab, type V3 } from "./models";
import { Block, paint, Piece } from "./Shapes";
import { reducedMotion } from "./support";

/** The tilt sensor's board, which leans on its legs. */
export const TILTS: Slab = { region: [-8, -66, 86, 62], from: 1.2, to: 1.6, color: "#2a4d9c" };

/** A soft round spot, for glows and smoke. */
let soft: CanvasTexture | undefined;
export function spot(): CanvasTexture {
  if (soft) return soft;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, fade = g.createRadialGradient(64, 64, 0, 64, 64, 64); fade.addColorStop(0, "#ffffffff"); fade.addColorStop(0.35, "#ffffff70"); fade.addColorStop(1, "#ffffff00"); g.fillStyle = fade; g.fillRect(0, 0, 128, 128);
  soft = new CanvasTexture(c); soft.colorSpace = SRGBColorSpace; return soft;
}

/** The see-through top of an LED, and the glow around it. */
function Dome({ x, y, r, tall, color, glow, burned }: { x: number; y: number; r: number; tall: number; color: string; glow: Glow; burned: boolean }) {
  const skin = <meshStandardMaterial color={burned ? "#2b2523" : color} emissive={glow.color} emissiveIntensity={glow.level * 1.3} transparent opacity={burned ? 1 : 0.86} roughness={0.25} />;
  return (
    <group position={[x, y, 0]}>
      <mesh castShadow position={[0, tall / 2, 0]}><cylinderGeometry args={[r, r, tall, 32]} />{skin}</mesh>
      <mesh castShadow position={[0, tall, 0]}><sphereGeometry args={[r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />{skin}</mesh>
      {glow.level > 0.02 && <sprite raycast={() => null} position={[0, tall * 0.8, 0]} scale={5 + glow.level * 9}><spriteMaterial map={spot()} color={glow.color} opacity={0.35 + glow.level * 0.6} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} /></sprite>}
    </group>
  );
}

/** Rings that spread from a sounding buzzer. */
function Waves() {
  const rings = useRef<Group>(null), still = useMemo(reducedMotion, []), invalidate = useThree((s) => s.invalidate);
  useFrame(({ clock }) => {
    if (still) return;
    rings.current?.children.forEach((m, i) => { const t = (clock.elapsedTime / 0.8 + i / 2) % 1; m.scale.setScalar(1 + t * 0.9); ((m as Mesh).material as MeshBasicMaterial).opacity = 0.8 * (1 - t); });
    invalidate();
  });
  return <group ref={rings} position={[1.5, 2.8, -0.3]}>{[0, 1].map((i) => <mesh key={i} rotation={[Math.PI / 2, 0, 0]} scale={1.2 + i * 0.4}><torusGeometry args={[2, 0.07, 8, 48]} /><meshBasicMaterial color="#f5b83d" transparent opacity={0.6} depthWrite={false} /></mesh>)}</group>;
}

const bar = (at: V3, size: V3, color: string, metal?: boolean) => <Piece s={{ shape: "box", at, size, color, metal }} />;
const LEAVES = [[-1, 7.3, 1.4], [1, 7.6, 1.2], [-1, 8, 1], [1, 8.2, 0.85]] as const;

/** The pieces of a part that move or light up. A motor with a shape on its shaft has no arm or propeller of its own. */
export function Moving(props: MovingProps & { taken?: boolean }) {
  if (props.taken) return null;
  return sideways(props.part) ? <group position={lay(props.part, [0, 0, 0])} rotation={[Math.PI / 2, 0, 0]}><Pieces {...props} /></group> : <Pieces {...props} />;
}
interface MovingProps { part: Part; snap: Snapshot | null; act?: Interaction; all: Region | null; texture: CanvasTexture | null; pressed: boolean }
function Pieces({ part, snap, act, all, texture, pressed }: MovingProps) {
  const live = snap?.live[part.id], turn = turnedBy(part, snap, act), glow = glowOf(part, snap);
  switch (part.type) {
    case "led": return <Dome x={0.5} y={1.05} r={0.95} tall={1.05} color={lensColor(part)} glow={glow} burned={!!snap?.leds[part.id]?.burned} />;
    case "rgb-led": return <Dome x={1.5} y={1.45} r={1.2} tall={1} color="#dfe6ec" glow={glow} burned={["red", "green", "blue"].every((c) => snap?.leds[`${part.id}.${c}`]?.burned)} />;
    case "pushbutton": return <group userData={{ piece: "press" }} position={[0, pressed ? -0.3 : 0, 0]}><Piece s={{ shape: "rod", axis: "y", at: [1, 1.55, 1.5], r: 0.85, long: 0.8, color: pressed ? "#a8323a" : "#d64550" }} /></group>;
    case "touch-pad": return <group userData={{ piece: "press" }}><Piece s={{ shape: "rod", axis: "y", at: [0, 0.57, -2.6], r: 1.15, long: 0.06, color: pressed ? "#fff1cf" : "#e0a94a", metal: true }} /></group>;
    case "slide-switch": return <group userData={{ piece: "slide" }} position={[sideOf(part, act), 0, 0]}><Piece s={{ shape: "box", at: [0.5, 0.9, 0.75], size: [0.9, 0.7, 0.6], color: "#f2f5f7" }} /></group>;
    case "potentiometer": return <group userData={{ piece: "dial" }} position={[1, 2.7, 0]} rotation={[0, 0, turn]}><Piece s={{ shape: "rod", axis: "z", at: [0, 0, 0.9], r: 1.3, long: 0.9, color: "#e4e9ee" }} />{bar([0, 0.7, 1.38], [0.24, 0.95, 0.08], "#c2353c")}</group>;
    case "servo": return <group position={[2.6, 5.7, -5.2]} rotation={[0, turn, 0]}>{bar([0, 0, -2.6], [0.75, 0.25, 6.4], "#f2f5f7")}<Piece s={{ shape: "rod", axis: "y", at: [0, 0, 0], r: 0.75, long: 0.3, color: "#f2f5f7" }} /><Piece s={{ shape: "rod", axis: "y", at: [0, 0.2, 0], r: 0.25, long: 0.14, color: "#7f8a94" }} /></group>;
    case "dc-motor": {
      const blur = Math.min(0.5, Math.abs(live?.speed ?? 0) * 0.55);
      return (
        <group position={[1, 3.4, 1.4]}>
          <group rotation={[0, 0, reducedMotion() ? 0 : turn]}>{[0, 120, 240].map((a) => <group key={a} rotation={[0, 0, (a * Math.PI) / 180]}><mesh castShadow material={paint("#f5b83d", false, blur)} position={[0, 1.85, 0]} rotation={[0, 0.35, 0]} scale={[0.72, 1.45, 0.1]}><sphereGeometry args={[1, 20, 14]} /></mesh></group>)}</group>
          <Piece s={{ shape: "rod", axis: "z", at: [0, 0, 0.1], r: 0.45, long: 0.5, color: "#dfe6ec" }} />
          {blur > 0.02 && <mesh><circleGeometry args={[3.25, 48]} /><meshBasicMaterial color="#f5b83d" transparent opacity={blur * 0.5} depthWrite={false} side={2} /></mesh>}
        </group>
      );
    }
    case "stepper": return <group position={[2, 4.45, -6.5]} rotation={[0, turn, 0]}>{bar([0, 0, -1.5], [0.55, 0.2, 3.4], "#f5b83d")}<Piece s={{ shape: "rod", axis: "y", at: [0, 0, 0], r: 0.7, long: 0.24, color: "#d9b64a", metal: true }} /></group>;
    case "mpu6050": {
      const lean = (v: unknown) => (Number(v ?? 0) * Math.PI) / 180;
      return all && <group position={[3.5, 1.4, -3.5]} rotation={[-lean(act?.tiltY), 0, -lean(act?.tiltX)]}><group position={[-3.5, -1.4, 3.5]}><Block s={TILTS} lie="flat" all={all} texture={texture} />{bar([3.5, 1.72, -3.9], [1.8, 0.24, 1.8], "#15191d")}</group></group>;
    }
    case "pir": return live?.out ? <mesh position={[1, 4.6, 0.9]} rotation={[Math.PI / 2, 0, 0]}><sphereGeometry args={[2.68, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshBasicMaterial color="#ff4d43" transparent opacity={0.4} depthWrite={false} /></mesh> : null;
    case "ir-receiver": return (live?.key ?? -1) >= 0 ? <mesh position={[1, 3.2, 0.5]}><sphereGeometry args={[1.16, 28, 16]} /><meshBasicMaterial color="#ff4d43" transparent opacity={0.6} depthWrite={false} /></mesh> : null;
    case "soil": {
      const wet = clamp01(Number(act?.wet ?? SOIL.wet) / 100, 0.5), droop = (62 * Math.max(0, 1 - wet / 0.45) * Math.PI) / 180;
      return (
        <>
          <mesh position={[1, 5.78, -1.6]}><cylinderGeometry args={[2.6, 2.6, 0.06, 40]} /><meshStandardMaterial color={wet > 0.66 ? "#4a3120" : wet > 0.33 ? "#6d4c33" : "#a98560"} /></mesh>
          {LEAVES.map(([side, y, long]) => <group key={y} position={[1, y, -1.6]} rotation={[0, 0, side * (0.66 - droop)]}><mesh castShadow material={paint(droop > 0.44 ? "#94a04a" : "#58b454")} position={[side * long, 0, 0]} scale={[long, 0.12, 0.42]}><sphereGeometry args={[1, 18, 12]} /></mesh></group>)}
        </>
      );
    }
    case "buzzer-active": case "buzzer-passive": return snap?.sounds[part.id] ? <Waves /> : null;
    default: return null;
  }
}
