import { MAX_SHAPES, type ProjectDoc } from "@protolab/shared";
import { ArrowUpFromLine, Link2, Link2Off, Plus } from "lucide-react";
import { useMemo } from "react";
import { findDef } from "../../parts/registry";
import { useProject } from "../../workbench/useProject";
import { addShape } from "../../workbench/edit";
import { canRaise, carrierOf, fixTo, mountOn, raise, riders, under } from "./chassis";
import { makeShape, shapeNames } from "./kinds";
import { isMotor, mounted } from "./mount";

/** Every part's name, numbered where there are several of the same. */
export function partNames(doc: ProjectDoc): Map<string, string> {
  const all = doc.parts.flatMap((p) => { const d = findDef(p.type); return d ? [{ id: p.id, name: d.name }] : []; }), seen = new Map<string, number>();
  return new Map(all.map(({ id, name }) => { const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); return [id, all.filter((a) => a.name === name).length > 1 ? `${name} ${n}` : name]; }));
}
/** Fixes a part or a shape to the plate or box it stands on, so that they move together. */
export function FixTo({ id }: { id: string }) {
  const { doc, edit } = useProject(), found = useMemo(() => (doc?.shapes?.length ? { now: carrierOf(doc, id), next: under(doc, id), with: riders(doc, id) } : null), [doc, id]);
  if (!doc || !found) return null;
  const { now, next } = found, names = shapeNames(doc.shapes!), called = (s: string) => (doc.shapes!.find((o) => o.id === s)!.name ? names.get(s)! : `the ${names.get(s)!.toLowerCase()}`), count = found.with.parts.size + found.with.shapes.size;
  return (
    <>
      {now ? <div className="flex items-center justify-between gap-2 text-sm"><span className="flex min-w-0 items-center gap-1.5"><Link2 className="size-4 shrink-0 text-live" />Fixed to {called(now.id)}</span><button className="btn btn-quiet h-7 px-2" onClick={() => edit((d) => fixTo(d, id, null))}><Link2Off className="size-3.5" />Let go</button></div>
        : next && <button className="btn btn-quiet h-8 justify-center" title="They move and turn together from then on" onClick={() => edit((d) => fixTo(d, id, next.id))}><Link2 className="size-4" />Fix to {called(next.id)}</button>}
      {count > 0 && <p className="text-xs text-mute">{count === 1 ? "One thing moves" : `${count} things move`} with it.{found.with.parts.size > 0 && " It moves in steps of 2.54 mm, so that parts stay in line with breadboard holes."}</p>}
    </>
  );
}
/** What's on a motor's shaft, or buttons that put something there. */
export function OnShaft({ id }: { id: string }) {
  const { doc, edit, select } = useProject(), motor = doc?.parts.find((p) => p.id === id); if (!doc || !motor || !isMotor(motor.type)) return null;
  const on = mounted(doc).get(id), attach = (kind: "arm" | "wheel") => { const s = makeShape(kind, 0, 0); edit((d) => mountOn(addShape(d, s), s.id, id)); select(s.id); };
  if (on) return <div className="flex items-center justify-between gap-2 text-sm"><button className="min-w-0 truncate text-left underline decoration-line underline-offset-2 hover:decoration-ink" onClick={() => select(on.id)}>{shapeNames(doc.shapes!).get(on.id)} on its shaft</button><button className="btn btn-quiet h-7 px-2" onClick={() => edit((d) => mountOn(d, on.id, null))}>Take off</button></div>;
  return (
    <div className="grid gap-1 text-sm"><div className="flex items-center justify-between gap-2"><span>Attach</span><span className="flex gap-1.5">{(["arm", "wheel"] as const).map((k) => <button key={k} className="btn btn-quiet h-7 px-2" disabled={(doc.shapes?.length ?? 0) >= MAX_SHAPES} onClick={() => attach(k)}><Plus className="size-3.5" />{k === "arm" ? "Arm" : "Wheel"}</button>)}</span></div>
      <p className="text-xs text-mute">You can also drag an arm, a wheel or your own model onto it in 3D.</p></div>
  );
}
/** Parts can't float, so lifting one means standing it on a block. */
export function Raise({ id }: { id: string }) {
  const { doc, edit, select } = useProject(); if (!doc || !canRaise(doc, id) || carrierOf(doc, id)?.kind === "block") return null;
  return <button className="btn btn-quiet h-8 justify-center" title="Then drag the block's arrow to set how high it is" onClick={() => { let block = ""; edit((d) => { const next = raise(d, id, 20); block = carrierOf(next, id)!.id; return next; }); select(block); }}><ArrowUpFromLine className="size-4" />Raise it on a block</button>;
}
