import type { ProjectDoc } from "@protolab/shared";
import { MM } from "../bench3d/shapes/kinds";
import { settled } from "../bench3d/shapes/mount";
import { boundsOf } from "../bench3d/shapes/panels";
import { U } from "./Scene";

/** Where shapes stand, as faint outlines. They are changed in the 3D view. */
export const Footprints = ({ doc }: { doc: ProjectDoc }) => (
  <g data-testid="footprints" pointerEvents="none" fill="#8fa3b5" fillOpacity=".06" stroke="#8fa3b5" strokeOpacity=".45" strokeWidth="1.2" strokeDasharray="6 4">
    {settled(doc).map((s) => { const b = boundsOf(s), k = U / MM, [w, d] = [(b.max[0] - b.min[0]) * k, (b.max[2] - b.min[2]) * k], round = (s.kind === "cylinder" || s.kind === "wheel") && (s.down === "bottom" || s.down === "top"); return <rect key={s.id} x={b.min[0] * k} y={b.min[2] * k} width={w} height={d} rx={round ? w / 2 : s.kind === "arm" && (s.down === "bottom" || s.down === "top") ? Math.min(w, d) / 2 : 2} />; })}
  </g>
);
