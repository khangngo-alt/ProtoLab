import { memo, useEffect, useMemo } from "react";
import { CatmullRomCurve3, TubeGeometry, Vector3 } from "three";
import { PLUG, type V3 } from "./models";
import { Piece } from "./Shapes";

/** A jumper wire: a stiff plug at both ends and a soft curve between them. */
export const Cable = memo(function Cable({ line, color, mark, live }: { line: V3[]; color: string; mark: "fault" | "hint" | null; live: boolean }) {
  const key = line.join(), tube = useMemo(() => new TubeGeometry(new CatmullRomCurve3(line.slice(1, -1).map((p) => new Vector3(...p)), false, "centripetal"), 12 + line.length * 8, mark ? 0.27 : 0.2, 10), [key, !!mark]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => tube.dispose(), [tube]);
  const shown = mark === "fault" ? "#ff4a4a" : color, shine = mark === "fault" ? "#ff2a2a" : mark === "hint" ? "#f5b83d" : color;
  return (
    <>
      <mesh castShadow geometry={tube}><meshStandardMaterial color={shown} roughness={0.55} emissive={shine} emissiveIntensity={mark ? 0.7 : live ? 0.45 : 0.06} /></mesh>
      {[line[0], line.at(-1)!].map((p, i) => <Piece key={i} s={{ shape: "box", at: [p[0], p[1] + PLUG / 2, p[2]], size: [0.62, PLUG, 0.62], color: "#20262c" }} />)}
    </>
  );
}, (a, b) => a.line.join() === b.line.join() && a.color === b.color && a.mark === b.mark && a.live === b.live);
