import type { Shape } from "@protolab/shared";
import { memo, useEffect, useMemo, type ReactNode } from "react";
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paint } from "../Shapes";
import { isOwn, MM } from "./kinds";
import { meshOf } from "./mesh";
import type { Misfit } from "./fit";
import { trianglesOf } from "./model";
import type { Shaft } from "./mount";
import { boundsOf, middle, turned, type V3 } from "./panels";

/** Curved sides look round, and corners stay sharp. */
function solid(t: ArrayLike<number>): BufferGeometry { const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(Float32Array.from(t), 3)); return toCreasedNormals(g, 0.6); }

/** A plate, box or imported model, as big as it really is beside the parts. */
export const Shape3D = memo(function Shape3D({ shape: s }: { shape: Shape }) {
  // Moving and turning it leaves its own geometry as it was.
  const { w, d, h, wall, lid, holes, mesh, kind } = s, none = lid === "none";
  const made = useMemo(() => { if (!isOwn(s)) return { body: solid(trianglesOf(s)), lid: null }; const m = meshOf(s); return { body: solid(m.body), lid: m.lid && solid(m.lid) }; }, [kind, w, d, h, wall, none, holes, mesh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { made.body.dispose(); made.lid?.dispose(); }, [made]);
  const matrix = useMemo(() => { const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((a) => new Vector3(...turned(s, a))); return new Matrix4().makeBasis(x, y, z).scale(new Vector3(1, 1, 1).divideScalar(MM)).setPosition(new Vector3(...middle(s)).divideScalar(MM)); }, [s]);
  return (
    <group matrix={matrix} matrixAutoUpdate={false} matrixWorldNeedsUpdate userData={{ shape: s.id }}>
      <mesh castShadow receiveShadow geometry={made.body} material={paint(s.color)} />
      {made.lid && s.lid !== "hidden" && <mesh castShadow receiveShadow geometry={made.lid} material={paint(s.color)} />}
    </group>
  );
});

/** Turns what's inside around a motor's shaft, by an angle in radians. */
export function Turning({ shaft, angle, children }: { shaft: Shaft; angle: number; children: ReactNode }) {
  const at = shaft.at.map((n) => n / MM) as V3;
  return <group position={at} quaternion={new Quaternion().setFromAxisAngle(new Vector3(...shaft.axis), angle)}><group position={at.map((n) => -n) as V3}>{children}</group></group>;
}

const EDGES = [0, 1, 2].flatMap((a) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([p, q]) => ({ a, p, q })));
/** The outline of the space a shape takes up, for the one that's picked. */
export function Outline3D({ shape }: { shape: Shape }) {
  const b = boundsOf(shape), at = b.min.map((n, i) => (n + b.max[i]) / 2 / MM), half = b.min.map((n, i) => (b.max[i] - n) / 2 / MM + 0.08);
  return <>{EDGES.map(({ a, p, q }) => { const [i, j] = [0, 1, 2].filter((x) => x !== a), pos = [...at] as V3, size: V3 = [0.12, 0.12, 0.12]; pos[i] += p * half[i]; pos[j] += q * half[j]; size[a] = half[a] * 2; return <mesh key={`${a}${p}${q}`} position={pos} raycast={() => null}><boxGeometry args={size} /><meshBasicMaterial color="#f5b83d" toneMapped={false} /></mesh>; })}</>;
}
/** Where a part goes through a shape. It shows through everything, because it's often inside a wall. */
export const Clashes = ({ all }: { all: Misfit[] }) => <>{all.flatMap((m) => m.marks.map((k, i) => {
  const size = k.min.map((n, a) => Math.max(0.15, (k.max[a] - n) / MM + 0.06)) as V3, at = k.min.map((n, a) => (n + k.max[a]) / 2 / MM) as V3;
  return <mesh key={`${m.key}${i}`} position={at} renderOrder={4} raycast={() => null}><boxGeometry args={size} /><meshBasicMaterial color="#ff4b4b" transparent opacity={0.6} depthTest={false} depthWrite={false} toneMapped={false} /></mesh>;
}))}</>;
