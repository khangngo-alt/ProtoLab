import type { Part } from "@protolab/shared";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import { Raycaster, Vector2, type Intersection, type Object3D } from "three";
import { boardSpec, defOf, findDef } from "../parts/registry";
import type { Tip, Ray } from "./pick";
import type { V3 } from "./models";

/** What the pointer is on. A part and a wire can both be under it, so each is given with how far away it is. */
export interface Under {
  ray: Ray;
  part: { id: string; far: number; at: V3; /** The piece of it that does something. */ piece: "press" | "dial" | "slide" | null } | null;
  wire: { id: string; far: number; /** Set on the stiff plug at one end. */ end: "from" | "to" | null; /** On the wire itself, and not just close to it. */ on: boolean } | null;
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
      const hits = line.intersectObjects(scene.children, true), first = (key: string): Intersection | undefined => hits.find((h) => tag(h.object, key) !== undefined), p = first("part"), met = first("wire");
      // A wire is thicker to the pointer than it looks. What can be seen comes first, so that this never hides a plug behind it.
      const w = hits.find((h) => h.object.visible && tag(h.object, "wire") !== undefined && !(p && p.distance < h.distance)) ?? met;
      return {
        ray: { from: line.ray.origin.toArray(), dir: line.ray.direction.toArray() },
        part: p ? { id: tag(p.object, "part") as string, far: p.distance, at: p.point.toArray(), piece: (tag(p.object, "piece") as "press") ?? null } : null,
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
  const over = useMemo(() => ({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false }), []);
  return (
    <>
      {joined.map((t) => <mesh key={t.pin.index} position={[t.at[0], t.at[1] + 0.06, t.at[2]]}><boxGeometry args={[0.7, 0.1, 0.7]} /><meshBasicMaterial color="#f5b83d" transparent opacity={0.65} toneMapped={false} /></mesh>)}
      {legs.map((t) => <mesh key={t.pin.index} position={t.at} renderOrder={5}><sphereGeometry args={[0.24, 12, 10]} /><meshBasicMaterial color="#f5b83d" opacity={0.85} {...over} /></mesh>)}
      {ring && <mesh position={[ring[0], ring[1] + 0.12, ring[2]]} rotation={[Math.PI / 2, 0, 0]} renderOrder={6}><torusGeometry args={[0.55, 0.1, 10, 32]} /><meshBasicMaterial color="#f5b83d" {...over} /></mesh>}
    </>
  );
}
