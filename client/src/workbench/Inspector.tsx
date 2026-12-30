import { Info, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PropField } from "../parts/types";
import { defOf } from "../parts/registry";
import { formatOhms, parseOhms } from "../parts/resistor";
import { editWire, removeItems, rotatePart, setProp, COLOR_NAMES, WIRE_COLORS } from "./edit";
import { distanceText } from "./art/controls";
import { KEYS } from "../parts/remote";
import { FixTo, OnShaft, Raise } from "../bench3d/shapes/FixTo";
import { ROOM_LIGHT } from "../parts/ldr";
import { useSim } from "../runtime/useSim";
import { useProject } from "./useProject";

/** The settings of whatever is selected. Floats over the bench, or sits `inline` in the parts and wires list. */
export function Inspector({ explain, inline, schematic }: { explain(type: string): void; inline?: boolean; /** In the schematic, turning a symbol leaves the part on the bench as it is, and the other symbols stay put. */ schematic?: { turn(id: string): void; remove(id: string): void } }) {
  const { doc, selected, edit, select } = useProject();
  const part = doc?.parts.find((p) => p.id === selected), wire = doc?.wires.find((w) => w.id === selected);
  if (!part && !wire) return null;
  const id = selected!;
  const remove = <button className="btn btn-bare px-2" title="Delete" aria-label="Delete" onClick={() => { if (schematic) { schematic.remove(id); return; } edit((d) => removeItems(d, [id])); select(null); }}><Trash2 className="size-4" /></button>;
  if (wire && schematic) return null;
  if (wire) return (
    <Shell inline={inline} title="Wire" actions={remove}>
      <div className="flex gap-1.5" role="group" aria-label="Wire colour">
        {WIRE_COLORS.map((c, i) => (
          <button key={c} aria-label={COLOR_NAMES[i]} aria-pressed={wire.color === c} onClick={() => edit((d) => editWire(d, id, { color: c }))}
            className={`size-6 rounded-full border border-line ${wire.color === c ? "ring-2 ring-amber ring-offset-2 ring-offset-panel" : ""}`} style={{ background: c }} />
        ))}
      </div>
      {!inline && <p className="text-xs text-mute">Drag an end to move it. Drag a circle to bend it.</p>}
    </Shell>
  );
  const def = defOf(part!.type);
  return (
    <Shell inline={inline} title={def.name} actions={<><button className="btn btn-bare px-2" title="Rotate (R)" aria-label="Rotate" onClick={() => (schematic ? schematic.turn(id) : edit((d) => rotatePart(d, id)))}><RotateCw className="size-4" /></button>{remove}</>}>
      <p className="text-xs text-mute">{def.summary}</p>
      <button className="btn btn-quiet h-8 justify-center" onClick={() => explain(def.type)}><Info className="size-4" />Explain this</button>
      {def.fields.map((f) => f.kind === "ohms"
        ? <OhmsField key={id + f.key} label={f.label} ohms={Number(part!.props[f.key])} save={(v) => edit((d) => setProp(d, id, f.key, v))} />
        : f.kind === "press" ? <PressField key={id + f.key} f={f} id={id} />
        : f.kind === "keys" ? <RemoteKeys key={id + f.key} id={id} />
        : f.kind === "range" ? <RangeField key={id + f.key} f={f} id={id} />
        : f.kind === "number"
        ? <NumberField key={id + f.key} f={f} value={Number(part!.props[f.key])} save={(v) => edit((d) => setProp(d, id, f.key, v))} />
        : (
          <label key={f.key} className="flex items-center justify-between gap-3 text-sm">{f.label}
            <select className="field h-8" value={String(part!.props[f.key] ?? def.defaults[f.key] ?? f.choices![0])} onChange={(e) => edit((d) => setProp(d, id, f.key, e.target.value))}>
              {f.choices!.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
            </select>
          </label>
        ))}
      {!schematic && <><OnShaft id={id} /><Raise id={id} /><FixTo id={id} /></>}
    </Shell>
  );
}
const Shell = ({ inline, title, actions, children }: { inline?: boolean; title: string; actions: React.ReactNode; children: React.ReactNode }) => (
  <section aria-label="Selected item" className={`grid grid-cols-[minmax(0,1fr)] gap-2 ${inline ? "px-2 pb-2" : "absolute bottom-3 left-3 w-64 rounded-lg border border-line bg-panel p-3 shadow-xl"}`}>
    <header className="flex items-center justify-between"><h2 className="text-sm font-semibold">{title}</h2><div className="-mr-1 flex">{actions}</div></header>
    {children}
  </section>
);
export function PressField({ f, id }: { f: PropField; id: string }) {
  const { status, interact } = useSim();
  return <button className="btn btn-quiet h-8 justify-center" disabled={status !== "running"} onClick={() => interact(id, { [f.key]: true })}>{f.label}</button>;
}
/** The remote's buttons, for the keyboard and for screen readers. */
export function RemoteKeys({ id }: { id: string }) {
  const { status, interact } = useSim();
  return (
    <div role="group" aria-label="Remote" className="grid grid-cols-7 gap-1">
      {KEYS.map((k) => <button key={k.code} className="btn btn-quiet h-7 justify-center px-0 text-xs" title={k.name} aria-label={k.name} disabled={status !== "running"} onClick={() => { interact(id, { key: k.code }); setTimeout(() => interact(id, { key: -1 }), 100); }}>{k.face}</button>)}
    </div>
  );
}
export function RangeField({ f, id }: { f: PropField; id: string }) {
  const { doc, edit, checkpoint } = useProject(), { act, interact } = useSim();
  const saved = Number(doc!.parts.find((p) => p.id === id)?.props[f.key] ?? 0.5), value = f.live ? Number(act[id]?.[f.key] ?? f.start ?? ROOM_LIGHT) : saved;
  const text = f.key === "cm" ? distanceText(value) : f.unit ? `${value}${f.unit}` : `${Math.round(value * 100)}%`;
  // One drag, or one key press, is one step to undo.
  const fresh = useRef(true), begin = () => { fresh.current = true; };
  const change = (v: number) => {
    if (f.live) return interact(id, { [f.key]: v });
    if (fresh.current) { checkpoint(); fresh.current = false; }
    edit((d) => setProp(d, id, f.key, v), false);
  };
  return (
    <label className="flex items-center gap-3 text-sm">{f.label}
      <input type="range" className="min-w-0 flex-1 accent-amber" min={f.min} max={f.max} step={f.step} value={value} aria-valuetext={text} onPointerDown={begin} onKeyDown={begin} onChange={(e) => change(Number(e.target.value))} />
      <span className={`${f.key === "cm" ? "w-14" : "w-10"} text-right font-mono text-xs text-mute`}>{text}</span>
    </label>
  );
}
function NumberField({ f, value, save }: { f: PropField; value: number; save(v: number): void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text), ok = text.trim() !== "" && n >= f.min! && n <= f.max!;
  const commit = () => { if (ok && n !== value) save(n); else setText(String(value)); };
  return (
    <div>
      <label className="flex items-center justify-between gap-3 text-sm">{f.label}
        <span className="flex items-center gap-1.5"><input className="field h-8 w-20 font-mono" inputMode="decimal" value={text} aria-invalid={!ok} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />{f.unit}</span>
      </label>
      {!ok && <p className="mt-1 text-xs text-danger">Between {f.min} and {f.max} {f.unit}</p>}
    </div>
  );
}
function OhmsField({ label, ohms, save }: { label: string; ohms: number; save(v: number): void }) {
  const [text, setText] = useState(formatOhms(ohms));
  useEffect(() => setText(formatOhms(ohms)), [ohms]);
  const value = parseOhms(text);
  const commit = () => { if (value !== null && value !== ohms) save(value); else setText(formatOhms(ohms)); };
  return (
    <div>
      <label className="flex items-center justify-between gap-3 text-sm">{label}
        <input className="field h-8 w-28 font-mono" value={text} aria-invalid={value === null} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      </label>
      {value === null && <p className="mt-1 text-xs text-danger">Try 220, 4.7k or 1M</p>}
    </div>
  );
}
