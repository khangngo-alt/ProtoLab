import type { Part } from "@protolab/shared";
import { useThree } from "@react-three/fiber";
import { useEffect, type RefObject } from "react";
import { Raycaster, Vector2, type Intersection, type Object3D } from "three";
import { boardSpec, defOf, findDef } from "../parts/registry";
import type { Tip, Ray } from "./pick";
import type { BendSpot } from "./bends";
import type { V3 } from "./models";

/** What the pointer is on. A part and a wire can both be under it, so each is given with how far away it is. */
export interface Under {
  ray: Ray;
  part: { id: string; far: number; at: V3; /** The piece of it that does something. */ piece: "press" | "dial" | "slide" | null } | null;
  /** A plate, a box or another thing that isn't electronics. */
  shape: { id: string; far: number; at: V3 } | null;
  wire: { id: string; far: number; /** Set on the stiff plug at one end. */ end: "from" | "to" | null; /** On the wire itself, and not just close to it. */ on: boolean } | null;
  /** One of the round handles on the wire that is picked. */
  bend: BendSpot | null;
  /** The arrow that lifts a shape. */
  lift: string | null;
}
export type Look = (clientX: number, clientY: number) => Under;

const tag = (o: Object3D, key: string): unknown => { for (let x: Object3D | null = o; x; x = x.parent) if (x.userData[key] !== undefined) return x.userData[key]; return undefined; };
/** Lets the page ask what is under the pointer. */
export function Hands({ look }: { look: RefObject<Look | null> }) {
  const { camera, scene, gl } = useThree();
  useEffect(() => {
    const line = new Raycaster(), at = new Vector2();
    look.current = (x, y) => {
      const r = gl.domElement.getBoundingClientRect(); at.set(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
      // The view may have just been changed and not drawn yet.
      camera.updateMatrixWorld(); line.setFromCamera(at, camera);
      const hits = line.intersectObjects(scene.children, true), first = (key: string): Intersection | undefined => hits.find((h) => tag(h.object, key) !== undefined), p = first("part"), thing = first("shape"), met = first("wire");
      // A wire is thicker to the pointer than it looks. What can be seen comes first, so that this never hides a plug behind it.
      const w = hits.find((h) => h.object.visible && tag(h.object, "wire") !== undefined && !(p && p.distance < h.distance)) ?? met;
      const bend = first("bend"), lift = first("lift");
      return {
        lift: lift ? (tag(lift.object, "lift") as string) : null,
        bend: bend ? (tag(bend.object, "bend") as BendSpot) : null,
        ray: { from: line.ray.origin.toArray(), dir: line.ray.direction.toArray() },
        part: p ? { id: tag(p.object, "part") as string, far: p.distance, at: p.point.toArray(), piece: (tag(p.object, "piece") as "press") ?? null } : null,
        shape: thing ? { id: tag(thing.object, "shape") as string, far: thing.distance, at: thing.point.toArray() } : null,
        wire: w ? { id: tag(w.object, "wire") as string, far: w.distance, end: (tag(w.object, "end") as "from") ?? null, on: w.object.visible } : null,
      };
    };
    return () => { look.current = null; };
  }, [camera, scene, gl, look]);
  return null;
}

/** Boards fill most of the view, so dragging one turns the camera until it has been picked. */
export const isBig = (part: Part) => !!findDef(part.type)?.isBreadboard || !!boardSpec(part.type) || defOf(part.type).category === "Boards";

/** Marks on pins and holes: every one that's joined to the pin under the pointer, a ring around that one, and the legs of the part that is picked. */
export function PinMarks({ joined, ring, legs }: { joined: Tip[]; ring: V3 | null; legs: Tip[] }) {
  return (
    <>
      {joined.map((t) => <mesh key={t.pin.index} position={[t.at[0], t.at[1] + 0.06, t.at[2]]}><boxGeometry args={[0.7, 0.1, 0.7]} /><meshBasicMaterial color="#f5b83d" transparent opacity={0.65} toneMapped={false} /></mesh>)}
      {legs.map((t) => <mesh key={t.pin.index} position={t.at} renderOrder={5}><sphereGeometry args={[0.24, 12, 10]} /><meshBasicMaterial color="#f5b83d" opacity={0.85} {...TOP} /></mesh>)}
      {ring && <Ring at={ring} color="#f5b83d" />}
    </>
  );
}

const TOP = { depthTest: false, depthWrite: false, transparent: true, toneMapped: false };
export const Ring = ({ at, color, big }: { at: V3; color: string; big?: boolean }) => <mesh scale={big ? 2.6 : 1} position={[at[0], at[1] + 0.12, at[2]]} rotation={[Math.PI / 2, 0, 0]} renderOrder={6}><torusGeometry args={[0.55, 0.1, 10, 32]} /><meshBasicMaterial color={color} {...TOP} /></mesh>;

/** Handles for bending a wire. Full ones are bends, and faint ones add a bend. */
export const Bends = ({ spots }: { spots: BendSpot[] }) => <>{spots.map((s) => <mesh key={`${s.index}${s.fresh}`} userData={{ bend: s }} position={s.at} renderOrder={7}><sphereGeometry args={[s.fresh ? 0.42 : 0.52, 16, 12]} /><meshBasicMaterial color={s.fresh ? "#fbe0a6" : "#f5b83d"} opacity={s.fresh ? 0.75 : 1} {...TOP} /></mesh>)}</>;

/** An arrow above a shape that's picked. Dragging it lifts the shape or lowers it. */
export const Lift = ({ id, at, on }: { id: string; at: V3; on: boolean }) => {
  const look = <meshBasicMaterial color={on ? "#fff3d6" : "#f5b83d"} {...TOP} />;
  return (
    <group position={at} userData={{ lift: id }}>
      <mesh visible={false} position={[0, 2.6, 0]}><cylinderGeometry args={[1.3, 1.3, 5.8, 12]} /><meshBasicMaterial /></mesh>
      <mesh renderOrder={8} position={[0, 2.6, 0]}><cylinderGeometry args={[0.24, 0.24, 2.6, 12]} />{look}</mesh>
      <mesh renderOrder={8} position={[0, 4.6, 0]}><coneGeometry args={[0.85, 1.6, 20]} />{look}</mesh>
      <mesh renderOrder={8} position={[0, 0.6, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[0.85, 1.6, 20]} />{look}</mesh>
    </group>
  );
};

/** The multimeter's pointed probe, touching a pin. */
export const ProbeTip = ({ at, color, side }: { at: V3; color: string; side: 1 | -1 }) => (
  <group position={at} rotation={[0.35, 0, -0.45 * side]}>
    <mesh position={[0, 0.8, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[0.16, 1.6, 12]} /><meshStandardMaterial color="#dfe5ea" roughness={0.3} /></mesh>
    <mesh castShadow position={[0, 3.6, 0]}><cylinderGeometry args={[0.42, 0.3, 4, 20]} /><meshStandardMaterial color={color} roughness={0.5} /></mesh>
    <mesh position={[0, 1.75, 0]}><cylinderGeometry args={[0.52, 0.52, 0.25, 20]} /><meshStandardMaterial color={color} roughness={0.5} /></mesh>
  </group>
);
