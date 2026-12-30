import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, type Group, type Sprite } from "three";
import type { V3 } from "./models";
import { spot } from "./Moving";
import { reducedMotion } from "./support";

/** Smoke rising from a burned part. Without motion it hangs still. */
export function Smoke({ at }: { at: V3 }) {
  const puffs = useRef<Group>(null), still = useMemo(reducedMotion, []), invalidate = useThree((s) => s.invalidate);
  const N = 7, put = (s: Sprite, t: number, i: number) => { s.position.set(Math.sin(i * 2.1 + t * 2.4) * (0.3 + t * 1.3), t * 9, Math.cos(i * 1.7 + t * 2) * (0.3 + t)); s.scale.setScalar(1.6 + t * 4.5); s.material.opacity = 0.55 * Math.min(1, t * 6) * (1 - t); };
  useFrame(({ clock }) => { puffs.current?.children.forEach((s, i) => put(s as Sprite, still ? (i + 0.5) / N : (clock.elapsedTime / 2.6 + i / N) % 1, i)); if (!still) invalidate(); });
  return <group ref={puffs} position={at}>{Array.from({ length: N }, (_, i) => <sprite key={i}><spriteMaterial map={spot()} color="#c8ced4" transparent opacity={0} depthWrite={false} /></sprite>)}</group>;
}

/** Sparks where a short circuit touches. They flicker gently, well below what can trouble people who are sensitive to flashing. */
export function Sparks({ at }: { at: V3 }) {
  const all = useRef<Group>(null), still = useMemo(reducedMotion, []), invalidate = useThree((s) => s.invalidate);
  const N = 9;
  useFrame(({ clock }) => {
    all.current?.children.forEach((s, i) => {
      const t = still ? 0.35 : (clock.elapsedTime * 1.1 + i / N) % 1, a = i * 2.4, out = t * (1.6 + (i % 3) * 0.7);
      s.position.set(Math.cos(a) * out, 0.3 + t * 3.4 - t * t * 3.6, Math.sin(a) * out); s.scale.setScalar(0.9 * (1 - t) + 0.12);
    });
    if (!still) invalidate();
  });
  return (
    <group position={at}>
      <sprite scale={4}><spriteMaterial map={spot()} color="#ffb545" transparent opacity={0.75} depthWrite={false} blending={AdditiveBlending} toneMapped={false} /></sprite>
      <group ref={all}>{Array.from({ length: N }, (_, i) => <sprite key={i}><spriteMaterial map={spot()} color={i % 2 ? "#fff3c4" : "#ffc95c"} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} /></sprite>)}</group>
    </group>
  );
}
