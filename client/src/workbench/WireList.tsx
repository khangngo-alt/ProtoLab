import type { PinRef, ProjectDoc } from "@protolab/shared";
import { Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Netlist, PlacedPin } from "../circuit/netlist";
import { nameOf } from "../gemini/describe";
import { pinLabel } from "../circuit/board";
import { defOf, findDef } from "../parts/registry";
import { sideOf } from "../parts/slideSwitch";
import { useSim } from "../runtime/useSim";
import { addWire, colorName, movePart, removeItems, setProp } from "./edit";
import { shapeNames } from "../bench3d/shapes/kinds";
import { ShapePanel } from "../bench3d/shapes/ShapePanel";
import { Inspector } from "./Inspector";
import { useProject } from "./useProject";

const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
/** Every part's name, numbered where there are several of the same. */
function names(doc: ProjectDoc): Map<string, string> {
  const parts = doc.parts.filter((p) => findDef(p.type)), all = parts.map((p) => upper(nameOf(p))), seen = new Map<string, number>();
  return new Map(parts.map((p, i) => {
    const n = (seen.get(all[i]) ?? 0) + 1; seen.set(all[i], n);
    return [p.id, all.filter((x) => x === all[i]).length > 1 ? `${all[i]} ${n}` : all[i]];
  }));
}
/** A pin in words. Two with the same label also get their own name. */
function pinName(doc: ProjectDoc, { part, pin }: PinRef): string {
  const def = findDef(doc.parts.find((p) => p.id === part)?.type ?? ""), own = def?.pins.find((p) => p.name === pin);
  if (!def || !own) return pin;
  if (def.board) return pinLabel(pin);
  if (def.isBreadboard) return own.label ? `${{ t: "Top", b: "Bottom" }[pin[0]]} ${own.label}, hole ${pin.slice(2)}` : pin;
  const label = own.label ?? pin;
  return def.pins.filter((p) => (p.label ?? p.name) === label).length > 1 ? `${label} (${pin})` : label;
}
const same = (a: PlacedPin, b: PlacedPin) => Math.abs(a.x - b.x) < 0.1 && Math.abs(a.y - b.y) < 0.1;

/** The bench as a list, for working without a mouse: place parts, connect pins and hold buttons down. */
export function WireList({ doc, net, explain, close }: { explain(type: string): void; doc: ProjectDoc; net: Netlist; close(): void }) {
  const { selected, select, edit } = useProject(), { status, act, interact } = useSim(), running = status === "running";
  const name = useMemo(() => names(doc), [doc]), parts = doc.parts.filter((p) => name.has(p.id));
  const [from, setFrom] = useState<PinRef | null>(null), [to, setTo] = useState<PinRef | null>(null), [said, setSaid] = useState("");
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.querySelector("button")?.focus(); }, []);
  const say = (r: PinRef) => `${name.get(r.part) ?? "a part"} ${pinName(doc, r)}`;
  const part = parts.find((p) => p.id === selected), def = part && defOf(part.type);
  const holes = useMemo(() => net.pins.filter((p) => findDef(doc.parts.find((x) => x.id === p.ref.part)!.type)?.isBreadboard), [net, doc.parts]);
  const legs = part && def?.pluggable ? def.pins.map((p) => { const at = net.pin(part.id, p.name)!, hole = holes.find((h) => same(h, at)); return { ref: at.ref, at, hole }; }) : [];
  const plug = (index: string) => {
    const hole = holes.find((h) => h.index === Number(index));
    if (!hole || !part) return;
    edit((d) => movePart(d, part.id, part.x + hole.x - legs[0].at.x, part.y + hole.y - legs[0].at.y));
    setSaid(`Moved the ${name.get(part.id)}. Its first leg is in ${pinName(doc, hole.ref)}.`);
  };
  const connect = () => {
    if (!from || !to || !name.has(from.part) || !name.has(to.part)) return;
    if (addWire(doc, from, to, []) === doc) { setSaid("Those two are already connected, or they are the same pin."); return; }
    edit((d) => addWire(d, from, to, [])); setSaid(`Connected ${say(from)} to ${say(to)}.`);
  };
  const hold = (on: boolean) => { if (part && !!act[part.id]?.pressed !== on) interact(part.id, { pressed: on }); };
  const holeList = () => <>{holes.map((h) => <option key={h.index} value={h.index}>{pinName(doc, h.ref)}</option>)}</>;
  return (
    <section ref={box} aria-label="Parts and wires" className="absolute top-3 left-3 z-10 flex max-h-[calc(100%-1.5rem)] w-80 max-w-[calc(100%-1.5rem)] flex-col rounded-lg border border-line bg-panel text-sm shadow-xl" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <header className="flex items-center justify-between py-2 pr-2 pl-3"><h2 className="font-semibold">Parts and wires</h2><button className="btn btn-bare px-2" aria-label="Close the list" onClick={close}><X className="size-4" /></button></header>
      <div className="grid min-h-0 gap-4 overflow-y-auto px-3 pb-3">
        <p className="text-mute">Work on the circuit without a mouse. Add parts from the list on the left.</p>
        <div role="group" aria-label="Connect two pins" className="grid gap-2">
          <h3 className="font-medium">Connect two pins</h3>
          <PinPicker label="From" doc={doc} name={name} value={from} set={setFrom} />
          <PinPicker label="To" doc={doc} name={name} value={to} set={setTo} />
          <button className="btn btn-main justify-center" disabled={!from || !to} onClick={connect}>Connect</button>
        </div>
        <p role="status" className={said ? "text-live" : "sr-only"}>{said}</p>
        <div>
          <h3 className="font-medium">Parts</h3>
          <ul className="mt-1 grid gap-0.5">{parts.map((p) => (
            <li key={p.id}><button aria-pressed={p.id === selected} className={`w-full rounded-md px-2 py-1 text-left ${p.id === selected ? "bg-raised text-amber" : "hover:bg-raised"}`} onClick={() => select(p.id === selected ? null : p.id)}>{name.get(p.id)}</button>
              {p.id === selected && part && (
                <div className="grid gap-2 px-2 pt-1.5 pb-2 text-mute">
                  <p>Arrow keys move it, R turns it, and Delete removes it.{doc.shapes?.some((s) => s.id === selected) && " U lifts a shape and D lowers it."}</p>
                  {legs.length > 0 && holes.length > 0 && (
                    <>
                      <label className="grid gap-1">Put {pinName(doc, legs[0].ref)} in hole
                        <select className="field h-8 text-ink" value={legs[0].hole?.index ?? ""} onChange={(e) => plug(e.target.value)}><option value="" disabled>Not in a hole</option>{holeList()}</select>
                      </label>
                      <ul aria-live="polite" aria-label="Where its legs are">{legs.map((l) => <li key={l.ref.pin}>{pinName(doc, l.ref)}: {l.hole ? pinName(doc, l.hole.ref) : "not in a hole"}</li>)}</ul>
                    </>
                  )}
                  {(part.type === "pushbutton" || part.type === "touch-pad") && <button className="btn btn-quiet justify-center" disabled={!running} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); hold(true); } }} onKeyUp={() => hold(false)} onPointerDown={() => hold(true)} onPointerUp={() => hold(false)} onPointerLeave={() => hold(false)} onBlur={() => hold(false)}>{running ? "Hold down to press it" : "Press Run to use it"}</button>}
                  {part.type === "slide-switch" && <button className="btn btn-quiet justify-center" onClick={() => edit((d) => setProp(d, part.id, "side", 1 - sideOf(part)))}>Slide it to the {sideOf(part) ? "left" : "right"}</button>}
                </div>
              )}
              {p.id === selected && <Inspector explain={explain} inline />}
            </li>
          ))}</ul>
        </div>
        {!!doc.shapes?.length && (
          <div>
            <h3 className="font-medium">Shapes</h3>
            <ul className="mt-1 grid gap-0.5">{[...shapeNames(doc.shapes)].map(([id, n]) => (
              <li key={id}><button aria-pressed={id === selected} className={`w-full rounded-md px-2 py-1 text-left ${id === selected ? "bg-raised text-amber" : "hover:bg-raised"}`} onClick={() => select(id === selected ? null : id)}>{n}</button>
                {id === selected && <><p className="px-2 pt-1.5 pb-2 text-mute">In 3D, arrow keys move it by 1 mm, or 10 mm with Shift. R turns it, and Delete removes it.</p><ShapePanel key={id} inline /></>}
              </li>
            ))}</ul>
          </div>
        )}
        <div>
          <h3 className="font-medium">Wires</h3>
          {!doc.wires.length && <p className="mt-1 text-mute">No wires yet.</p>}
          <ul className="mt-1 grid gap-0.5">{doc.wires.map((w) => { const text = `${say(w.from)} to ${say(w.to)}`; return (
            <li key={w.id}><div className="flex items-start">
              <button aria-pressed={w.id === selected} className={`flex-1 rounded-md px-2 py-1 text-left ${w.id === selected ? "bg-raised text-amber" : "hover:bg-raised"}`} onClick={() => select(w.id === selected ? null : w.id)}><span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-full border border-mute" style={{ background: w.color }} />{text}<span className="sr-only">{colorName(w.color) && `, ${colorName(w.color)}`}</span></button>
              <button className="btn btn-bare h-7 px-1.5" aria-label={`Remove the wire from ${text}`} onClick={() => { edit((d) => removeItems(d, [w.id])); if (w.id === selected) select(null); setSaid(`Removed the wire from ${text}.`); box.current?.querySelector("button")?.focus(); }}><Trash2 className="size-3.5" /></button></div>
              {w.id === selected && <Inspector explain={explain} inline />}
            </li>
          ); })}</ul>
        </div>
      </div>
    </section>
  );
}
function PinPicker({ label, doc, name, value, set }: { label: string; doc: ProjectDoc; name: Map<string, string>; value: PinRef | null; set(v: PinRef | null): void }) {
  const [part, setPart] = useState(""), type = doc.parts.find((p) => p.id === part && name.has(p.id))?.type;
  // A part taken off the bench can't be connected any more.
  useEffect(() => { if (part && !type) { setPart(""); set(null); } });
  return (
    <div className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-2"><span>{label}</span>
      <select className="field h-8 min-w-0" aria-label={`${label}: part`} value={type ? part : ""} onChange={(e) => { setPart(e.target.value); set(null); }}><option value="" disabled>Part</option>{[...name].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
      <select className="field h-8 min-w-0" aria-label={`${label}: pin`} disabled={!type} value={value?.pin ?? ""} onChange={(e) => set({ part, pin: e.target.value })}><option value="" disabled>Pin</option>{type && defOf(type).pins.map((p) => <option key={p.name} value={p.name}>{pinName(doc, { part, pin: p.name })}</option>)}</select>
    </div>
  );
}
