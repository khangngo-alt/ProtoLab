import type { Part } from "@protolab/shared";
import { memo, useEffect, useMemo } from "react";
import { BoxGeometry, CylinderGeometry, MeshStandardMaterial, SphereGeometry, type BufferGeometry, type CanvasTexture } from "three";
import { sheet, type Region } from "./face";
import { modelOf, slabBox, type Model, type Slab, type Solid } from "./models";

// Many pieces look the same, so they share their shapes and colours.
const shapes = new Map<string, BufferGeometry>(), paints = new Map<string, MeshStandardMaterial>();
const shape = (key: string, make: () => BufferGeometry) => { let g = shapes.get(key); if (!g) shapes.set(key, (g = make())); return g; };
export const paint = (color: string, metal = false, clear = 0) => {
  const key = `${color} ${metal} ${clear}`; let m = paints.get(key);
  if (!m) paints.set(key, (m = new MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.72, metalness: metal ? 0.35 : 0, transparent: clear > 0, opacity: 1 - clear })));
  return m;
};
const cube = () => shape("box", () => new BoxGeometry(1, 1, 1));
const SPIN = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] } as const;

export function Piece({ s }: { s: Solid }) {
  if (s.shape === "box") return <mesh castShadow receiveShadow geometry={cube()} material={paint(s.color, s.metal)} position={s.at} scale={s.size} />;
  if (s.shape === "ball") {
    const half = s.half ? Math.PI / 2 : Math.PI;
    return <mesh castShadow geometry={shape(`ball ${half}`, () => new SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, half))} material={paint(s.color, false, s.clear)} position={s.at} scale={s.r} rotation={s.half === "front" ? [Math.PI / 2, 0, 0] : [0, 0, 0]} />;
  }
  const r2 = s.r2 ?? s.r, sides = s.r > 1 ? 48 : s.r > 0.25 ? 28 : 10;
  return <mesh castShadow receiveShadow geometry={shape(`rod ${s.r} ${r2} ${sides}`, () => new CylinderGeometry(r2, s.r, 1, sides))} material={paint(s.color, s.metal)} position={s.at} scale={[1, s.long, 1]} rotation={[...SPIN[s.axis]]} />;
}

/** A block with a piece of the part's drawing on its face. */
export function Block({ s, lie, all, texture }: { s: Slab; lie: Model["lie"]; all: Region; texture: CanvasTexture | null }) {
  const b = slabBox({ lie, slabs: [], solids: [] }, s), key = s.region.join(), top = s.to + 0.02;
  const face = useMemo(() => (s.plain ? null : sheet(s.region, all, lie)), [key, all.join(), lie, s.plain]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => face?.dispose(), [face]);
  return (
    <>
      <mesh castShadow receiveShadow geometry={cube()} material={paint(s.color, s.metal)} position={b.at} scale={b.size} />
      {face && texture && (
        <mesh receiveShadow geometry={face} position={lie === "flat" ? [b.at[0], top, b.at[2]] : [b.at[0], b.at[1], top]}>
          {s.lit ? <meshBasicMaterial map={texture} transparent toneMapped={false} /> : <meshStandardMaterial map={texture} transparent roughness={0.75} />}
        </mesh>
      )}
    </>
  );
}

/** Everything about a part that stays still. */
export const Body = memo(function Body({ part, all, texture }: { part: Part; all: Region | null; texture: CanvasTexture | null }) {
  const m = useMemo(() => modelOf(part), [part]);
  return <>{all && m.slabs.map((s, i) => <Block key={i} s={s} lie={m.lie} all={all} texture={texture} />)}{m.solids.map((s, i) => <Piece key={i} s={s} />)}</>;
}, (a, b) => a.texture === b.texture && a.part.type === b.part.type && a.part.props === b.part.props);
