import type { ProjectDoc } from "@protolab/shared";
import { Link2, Link2Off } from "lucide-react";
import { useMemo } from "react";
import { findDef } from "../../parts/registry";
import { useProject } from "../../workbench/useProject";
import { carrierOf, fixTo, riders, under } from "./chassis";
import { shapeNames } from "./kinds";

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
