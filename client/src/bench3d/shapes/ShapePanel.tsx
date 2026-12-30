import type { Hole, Shape, Side } from "@protolab/shared";
import { Download, Plus, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { freshId } from "../../circuit/ids";
import { download, fileName } from "../../lib/files";
import { removeItems } from "../../workbench/edit";
import { useProject } from "../../workbench/useProject";
import { COLOR_WORDS, COLORS, isOwn, KINDS, SCREWS, shapeNames, type Size } from "./kinds";
import { changeShape as editShape, mountOn, turnShape } from "./chassis";
import { FixTo, partNames } from "./FixTo";
import { hubOf, isMotor, settled } from "./mount";
import { problemOf, standing } from "./panels";

const neat = (n: number) => String(Math.round(n * 100) / 100);
/** A measurement in millimetres. `save` gives back why it can't be used, if it can't. */
function Length({ label, value, save, min, hint, empty }: { label: string; value: number | undefined; save(n: number | undefined): string | null; min?: number; hint?: string; /** May be left empty. */ empty?: boolean }) {
  const text = value === undefined ? "" : neat(value), [typed, setTyped] = useState(text), [bad, setBad] = useState<string | null>(null), id = useId();
  useEffect(() => { setTyped(text); setBad(null); }, [text]);
  const commit = () => {
    if (typed === text) { setBad(null); return; }
    const n = Number(typed.trim().replace(",", "."));
    if (!typed.trim() && empty) { setBad(save(undefined)); return; }
    setBad(!typed.trim() || !Number.isFinite(n) ? "Type a number, such as 12.5." : min !== undefined && n < min ? `It can't be less than ${min} mm.` : Math.abs(n) > 2000 ? "That's too large." : save(n));
  };
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2"><label htmlFor={id}>{label}</label><span className="flex items-center gap-1 text-mute"><input id={id} className="field h-7 w-16 px-1.5 text-right font-mono" inputMode="decimal" value={typed} aria-invalid={!!bad} aria-describedby={bad ? `${id}bad` : `${id}mm`} onChange={(e) => setTyped(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} /><span id={`${id}mm`}>mm</span></span></div>
      {hint && <p className="text-xs text-mute">{hint}</p>}
      {bad && <p id={`${id}bad`} role="alert" className="text-xs text-danger">{bad}</p>}
    </div>
  );
}
const SIDE_WORDS: Record<Side, string> = { bottom: "Bottom", top: "Top", front: "Front", back: "Back", left: "Left side", right: "Right side" };
function Pick({ label, value, options, set }: { label: string; value: string; options: (readonly [string, string])[]; set(v: string): void }) {
  const id = useId();
  return <div className="flex items-center justify-between gap-2"><label htmlFor={id}>{label}</label><select id={id} className="field h-7 min-w-0 px-1.5" value={value} onChange={(e) => set(e.target.value)}>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>;
}

/** The settings of the shape that's picked. */
export function ShapePanel({ inline }: { inline?: boolean }) {
  const { doc, selected, edit, select } = useProject(), shape = doc?.shapes?.find((s) => s.id === selected);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => setRefused(null), [shape]);
  if (!doc || !shape) return null;
  const s = shape, name = shapeNames(doc.shapes!).get(s.id)!, own = isOwn(s) ? KINDS[s.kind] : null;
  /** Makes a change, unless the shape couldn't be made that way. */
  const change = (c: Partial<Shape>): string | null => { const why = problemOf({ ...s, ...c }); if (!why) edit((d) => editShape(d, s.id, c)); return why; };
  const attempt = (c: Partial<Shape>) => setRefused(change(c));
  const resize = (key: Size, n: number): string | null => {
    if (own) return change({ [key]: n, ...(key === "w" && (s.kind === "cylinder" || s.kind === "wheel") && { d: n }) });
    // An imported model keeps its proportions.
    const k = n / s[key as "w"]!; if (!(n > 0) || Math.max(s.w, s.h, s.d) * k > 2000 || Math.min(s.w, s.h, s.d) * k < 0.01) return "That size is too small or too large.";
    return change({ w: s.w * k, h: s.h * k, d: s.d * k, ...(s.holdAt !== undefined && { holdAt: Math.min(2000, s.holdAt * k) }) });
  };
  const stands = standing(s), hold = s.kind === "model";
  const names = partNames(doc), taken = new Set(settled(doc).flatMap((o) => (o.mount && o.id !== s.id ? [o.mount.part] : []))), motors = doc.parts.filter((p) => isMotor(p.type) && !taken.has(p.id)), on = s.mount && names.has(s.mount.part) ? s.mount : null;
  const box = s.kind === "box", lid = s.lid ?? "on", sides = own ? own.sides.filter((x) => x !== "top" || !box || lid !== "none") : [];
  const words = (x: Side) => (box && x === "top" ? "Lid" : SIDE_WORDS[x]);
  const addHole = () => {
    const last = s.holes.at(-1), size = last?.round ? last.w : 3.4;
    // The first free place, starting in the middle.
    for (const on of last ? [last.on, ...sides.filter((x) => x !== last.on && box)] : sides) for (let r = 0; r <= 240; r += 6) for (let i = 0; i < (r ? 8 : 1); i++) {
      const a = (i * Math.PI) / 4, wall = box && on !== "top" && on !== "bottom", hole: Hole = { id: freshId("hole"), on, round: true, x: Math.round(r * Math.cos(a)), y: Math.round(r * Math.sin(a) + (wall ? s.h / 2 : 0)), w: size, h: size };
      if (!problemOf({ ...s, holes: [...s.holes, hole] })) { change({ holes: [...s.holes, hole] }); return; }
    }
    setRefused("There's no room for another hole.");
  };
  const setHole = (id: string, c: Partial<Hole>) => change({ holes: s.holes.map((h) => (h.id === id ? { ...h, ...c } : s.kind === "block" && c.on ? { ...h, on: c.on } : h)) });
  /** Three.js comes with it, so it only loads when it's asked for. */
  const save = async () => { const { stlOf } = await import("./stl"); download(fileName(name, "stl"), new Blob([stlOf(s)], { type: "model/stl" })); };
  return (
    <section aria-label="Selected shape" className={`grid grid-cols-[minmax(0,1fr)] content-start gap-2 text-sm ${inline ? "px-2 pb-2" : "absolute bottom-3 left-3 z-10 max-h-[calc(100%-7rem)] w-72 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg border border-line bg-panel p-3 shadow-xl"}`}>
      <header className="flex items-center justify-between gap-2"><h2 className="truncate font-semibold">{name}</h2>
        <div className="-mr-1 flex"><button className="btn btn-bare px-2" title="Turn (R)" aria-label="Turn" onClick={() => edit((d) => turnShape(d, s.id))}><RotateCw className="size-4" /></button><button className="btn btn-bare px-2" title="Delete" aria-label="Delete" onClick={() => { edit((d) => removeItems(d, [s.id])); select(null); }}><Trash2 className="size-4" /></button></div>
      </header>
      {!inline && !on && <p className="text-xs text-mute">Drag it to move it. Drag the arrow above it to lift it, or press U and D.</p>}
      {own ? own.fields.map((f) => <Length key={s.id + f.key} label={f.label} value={s[f.key]} min={0} save={(n) => resize(f.key, n!)} />)
        : (["w", "d", "h"] as const).map((k) => <Length key={s.id + k} label={{ w: "Width", d: "Depth", h: "Height" }[k]} value={s[k]} save={(n) => resize(k, n!)} />)}
      {!own && <p className="text-xs text-mute">Changing one size changes the others with it.</p>}
      <div className="flex justify-between py-0.5" role="group" aria-label="Colour">{COLORS.map((c, i) => <button key={c} aria-label={COLOR_WORDS[i]} aria-pressed={s.color === c} onClick={() => edit((d) => editShape(d, s.id, { color: c }))} className={`size-6 rounded-full border border-line ${s.color === c ? "ring-2 ring-amber ring-offset-2 ring-offset-panel" : ""}`} style={{ background: c }} />)}</div>
      {(motors.length > 0 || on) && <Pick label="Attached to" value={on?.part ?? ""} options={[["", "Nothing"], ...motors.map((p) => [p.id, names.get(p.id)!] as const)]} set={(v) => edit((d) => mountOn(d, s.id, v || null))} />}
      {!motors.length && !on && (s.kind === "arm" || s.kind === "wheel") && <p className="text-xs text-mute">To make it turn, add a servo or a motor and drag this onto its shaft.</p>}
      {on && s.holes.length > 0 && <Pick label="Shaft goes through" value={hubOf(s)?.id ?? ""} options={[["", "The middle"], ...s.holes.map((h, i) => [h.id, `Hole ${i + 1}`] as const)]} set={(v) => edit((d) => editShape(d, s.id, { mount: { part: on.part, ...(v && { hole: v }) } }))} />}
      {on && <p className="text-xs text-mute">It turns with the motor while the project runs. Turn (R) changes how it sits on the shaft. Drag it away to take it off.</p>}
      {!on && <><Length key={`${s.id}up`} label="Height above the table" value={s.up} min={0} save={(n) => change({ up: n! })} />
      <Pick label="Lies on its" value={s.down} options={(["bottom", "top", "front", "back", "left", "right"] as const).map((x) => [x, SIDE_WORDS[x].toLowerCase()] as const)} set={(v) => attempt({ down: v as Side })} />
      {s.down !== "bottom" || s.spin % 180 ? <p className="text-xs text-mute">On the bench it's now {neat(stands[0])} wide, {neat(stands[2])} deep and {neat(stands[1])} mm high.</p> : null}
      </>}
      {box && <Pick label="Lid" value={lid} options={[["on", "On"], ["hidden", "Hidden, to see inside"], ["none", "No lid"]]} set={(v) => attempt({ lid: v as "on" })} />}
      {!on && <>{hold ? <Length key={`${s.id}hold`} label="Parts stand at" value={s.holdAt} min={0} empty hint="How high above its lowest point. Leave it empty if parts don't stand on it." save={(n) => change({ holdAt: n })} />
        : <label className="flex items-center gap-2"><input type="checkbox" className="accent-amber" checked={s.holds !== false} onChange={(e) => edit((d) => editShape(d, s.id, { holds: e.target.checked }))} />Parts stand {box ? "in" : "on"} it</label>}
      <FixTo id={s.id} /></>}
      {own ? (
        <div role="group" aria-label="Holes" className="grid gap-2 border-t border-line pt-2">
          <div className="flex items-center justify-between"><h3 className="font-medium">Holes</h3><button className="btn btn-quiet h-7 px-2" disabled={s.holes.length >= 60} onClick={addHole}><Plus className="size-3.5" />Add a hole</button></div>
          {s.holes.length > 0 && <p className="text-xs text-mute">Across and up are from the middle of the side{box ? ". On a wall, up is from the bottom of the box" : ""}.</p>}
          {s.holes.map((h, i) => { const screw = h.round && SCREWS.find(([, w]) => Math.abs(w - h.w) < 0.001), as = `Hole ${i + 1}`; return (
            <div key={h.id} role="group" aria-label={as} className="grid gap-1.5 rounded-md bg-bench p-2">
              <div className="flex items-center justify-between"><h4>{as}</h4><button className="btn btn-bare h-6 px-1.5" aria-label={`Delete hole ${i + 1}`} onClick={() => attempt({ holes: s.holes.filter((x) => x.id !== h.id) })}><Trash2 className="size-3.5" /></button></div>
              {sides.length > 1 && <Pick label="Through the" value={h.on} options={sides.map((x) => [x, words(x).toLowerCase()] as const)} set={(v) => { const on = v as Side, wall = (x: Side) => box && x !== "top" && x !== "bottom"; setRefused(setHole(h.id, { on, ...(wall(on) !== wall(h.on) && { y: wall(on) ? Math.round(s.h / 2) : 0 }) })); }} />}
              <Pick label="Size" value={screw ? screw[0] : h.round ? "round" : "square"} options={[...SCREWS.map(([m]) => [m, `${m} screw`] as const), ["round", "Round"], ["square", "Rectangle"]]} set={(v) => { const w = SCREWS.find(([m]) => m === v)?.[1]; setRefused(setHole(h.id, w ? { round: true, w, h: w } : v === "round" ? { round: true, w: screw ? 6 : h.w, h: screw ? 6 : h.w } : { round: false })); }} />
              {!screw && (h.round ? <Length label="Diameter" value={h.w} min={0.5} save={(n) => setHole(h.id, { w: n!, h: n! })} /> : <><Length label="Width" value={h.w} min={0.5} save={(n) => setHole(h.id, { w: n! })} /><Length label="Height" value={h.h} min={0.5} save={(n) => setHole(h.id, { h: n! })} /></>)}
              <Length label="Across" value={h.x} save={(n) => setHole(h.id, { x: n! })} /><Length label="Up" value={h.y} save={(n) => setHole(h.id, { y: n! })} />
            </div>
          ); })}
        </div>
      ) : <p className="text-xs text-mute">Holes can only be made in ProtoLab's own shapes.</p>}
      {refused && <p role="alert" className="text-danger">{refused}</p>}
      {own && <button className="btn btn-quiet justify-center" title="For a 3D printer, in millimetres" onClick={() => void save()}><Download className="size-4" />Save as STL</button>}
    </section>
  );
}
