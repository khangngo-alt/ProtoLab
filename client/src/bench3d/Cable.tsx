import { memo, useEffect, useMemo } from "react";
import { BackSide, CatmullRomCurve3, TubeGeometry, Vector3 } from "three";
import { PLUG, type V3 } from "./models";
import { Piece } from "./Shapes";

/** A jumper wire: a stiff plug at both ends and a soft curve between them. */
export const Cable = memo(function Cable({ id, line, color, mark, live }: { /** Left out while the wire is still being placed, so the pointer looks past it. */ id?: string; line: V3[]; color: string; mark: "fault" | "hint" | null; live: boolean }) {
  const key = line.join(), [tube, reach, rim] = useMemo(() => { const path = new CatmullRomCurve3(line.slice(1, -1).map((p) => new Vector3(...p)), false, "centripetal"); return [new TubeGeometry(path, 12 + line.length * 8, mark ? 0.27 : 0.2, 10), new TubeGeometry(path, 24, 0.55, 5), new TubeGeometry(path, 12 + line.length * 8, 0.4, 10)]; }, [key, !!mark]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { tube.dispose(); reach.dispose(); rim.dispose(); }, [tube, reach, rim]);
  const shown = mark === "fault" ? "#ff4a4a" : color, shine = mark === "fault" ? "#ff2a2a" : color;
  return (
    <group userData={id ? { wire: id } : {}}>
      {/* Wires are thin, so an unseen thicker one is what the pointer meets. */}
      <mesh geometry={reach} visible={false} />{/* Only the far side of this one is drawn, which leaves an outline and keeps the wire's own colour. */}
      {mark === "hint" && <mesh geometry={rim}><meshBasicMaterial color="#f5b83d" side={BackSide} toneMapped={false} /></mesh>}
      <mesh castShadow geometry={tube}><meshStandardMaterial color={shown} roughness={0.55} emissive={shine} emissiveIntensity={mark === "fault" ? 0.7 : live ? 0.45 : 0.06} /></mesh>
      {[line[0], line.at(-1)!].map((p, i) => <group key={i} userData={{ end: i ? "to" : "from" }}><Piece s={{ shape: "box", at: [p[0], p[1] + PLUG / 2, p[2]], size: [0.62, PLUG, 0.62], color: "#20262c" }} /></group>)}
    </group>
  );
}, (a, b) => a.id === b.id && a.line.join() === b.line.join() && a.color === b.color && a.mark === b.mark && a.live === b.live);
