import type { Wire } from "@protolab/shared";
import { CatmullRomCurve3, Vector3 } from "three";
import type { V3 } from "./models";

/** The soft part of a wire, between its two plugs. */
export const wirePath3 = (line: V3[]) => new CatmullRomCurve3(line.slice(1, -1).map((p) => new Vector3(...p)), false, "centripetal");

/** A spot to drag: a bend that's there, or a `fresh` one that would go in at `index`. */
export interface BendSpot { index: number; fresh: boolean; at: V3 }
export function bendSpots(line: V3[], bends: number): BendSpot[] {
  const path = wirePath3(line), last = path.points.length - 1;
  if (!bends) return [{ index: 0, fresh: true, at: path.getPoint(0.5).toArray() }];
  return [
    ...Array.from({ length: bends }, (_, i): BendSpot => ({ index: i, fresh: false, at: path.points[i + 1].toArray() })),
    ...Array.from({ length: bends + 1 }, (_, i): BendSpot => ({ index: i, fresh: true, at: path.getPoint((i + 0.5) / last).toArray() })),
  ];
}
export const withBend = (bends: Wire["bends"], index: number, fresh: boolean, to: { x: number; y: number }): Wire["bends"] => bends.toSpliced(index, fresh ? 0 : 1, to);
