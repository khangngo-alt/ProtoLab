import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { Gauge, List, Maximize, Minus, Plus, Redo2, Undo2, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { rotate, type Netlist, type PlacedPin } from "../circuit/netlist";
import { boardPart, defOf } from "../parts/registry";
import { turnOf } from "../parts/potentiometer";
import { sideOf } from "../parts/slideSwitch";
import { useSound } from "../runtime/sound";
import { useSim } from "../runtime/useSim";
import { DIAL, SWEEP } from "./art/inputs";
import { setControl } from "./art/controls";
import { addPart, addWire, editWire, hitTest, movePart, moveWireEnd, pinAt, removeItems, rotatePart, setProp, wireEndAt, wirePath, type WireEnd } from "./edit";
import { Inspector } from "./Inspector";
import { Footprints } from "./Footprints";
import { WireList } from "./WireList";
import { Meter, PROBE_COLOR, type Probe, type Probes } from "./Meter";
import { bounds, Ghost, Scene, U, type Marks } from "./Scene";
import { useProject } from "./useProject";

export const PART_MIME = "application/x-protolab-part";
type Pt = { x: number; y: number };
type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "part"; id: string; grab: Pt; moved: boolean; /** Slides on a click, if this part is a switch. */ flip?: boolean }
  | { kind: "bend"; wire: string; index: number; moved: boolean }
  | { kind: "press" | "key"; id: string }
  | { kind: "turn"; id: string; angle: number; turn: number; moved: boolean }
  | { kind: "control"; id: string; key: string }
  /** Pressed on a plugged-in wire. A click starts a new wire here; a drag moves this one. */
  | { kind: "end"; at: WireEnd; pin: PinRef | null; sx: number; sy: number; moved: boolean }
  | { kind: "draw"; from: PinRef; sx: number; sy: number; moved: boolean };
/** Pixels of movement that turn a click into a drag. */
const SLOP = 4;

const showLabel = (p: PlacedPin) => p.def.label ?? p.def.name;

/** Parts that respond to being held down while the project runs. */
const PRESSED = new Set(["pushbutton", "touch-pad"]);
export function Workbench({ net, fault, hint, ghost, marked, swap, explain }: { explain(type: string): void; net: Netlist; /** Puts another board in place of the one on the bench. */ swap(type: string): void; fault: Marks; hint: Marks; ghost: ProjectDoc | null; marked: string | null }) {
  const { doc: maybeDoc, selected, select, edit, checkpoint, undo, redo, past, future } = useProject();
  const doc = maybeDoc!;
  const { status, snapshot, act, interact } = useSim();
  const { muted, toggle: toggleMute } = useSound();
  const running = status === "running";
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<PlacedPin | null>(null);
  const [overPart, setOverPart] = useState(false);
  const [draft, setDraft] = useState<{ from: PinRef; bends: Pt[] } | null>(null);
  const [moving, setMoving] = useState<WireEnd | null>(null);
  const [overEnd, setOverEnd] = useState(false);
  const [cursor, setCursor] = useState<Pt>({ x: 0, y: 0 });
  const [pressed, setPressed] = useState<string | null>(null);
  const [meter, setMeter] = useState(false);
  const [list, setList] = useState(false), listButton = useRef<HTMLButtonElement>(null);
  const [probes, setProbes] = useState<Probes>({ red: null, black: null });
  const [placing, setPlacing] = useState<Probe | null>(null);
  const toggleMeter = () => { setMeter(!meter); setDraft(null); setPlacing(meter ? null : probes.red ? null : "red"); };
  const drag = useRef<Drag | null>(null);

  const toGrid = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.k / U, y: (e.clientY - r.top - view.y) / view.k / U };
  }, [view]);
  const auto = useRef(true);
  const fit = useCallback(() => {
    const el = box.current, d = useProject.getState().doc;
    if (!el || !d) return;
    const b = bounds(d, true), pad = 48;
    const k = Math.min(2.5, Math.max(0.2, Math.min((el.clientWidth - pad * 2) / (b.w * U), (el.clientHeight - pad * 2) / (b.h * U))));
    auto.current = true;
    setView({ k, x: (el.clientWidth - b.w * U * k) / 2 - b.x * U * k, y: (el.clientHeight - b.h * U * k) / 2 - b.y * U * k });
  }, []);
  const zoom = useCallback((factor: number, at?: Pt) => setView((v) => {
    auto.current = false;
    const el = box.current!, c = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    const k = Math.min(6, Math.max(0.2, v.k * factor));
    return { k, x: c.x - ((c.x - v.x) * k) / v.k, y: c.y - ((c.y - v.y) * k) / v.k };
  }), []);
  // Until the view is moved by hand, the circuit stays centred while the bench changes size.
  useLayoutEffect(() => {
    fit();
    const seen = new ResizeObserver(() => { if (auto.current) fit(); });
    seen.observe(box.current!); return () => seen.disconnect();
  }, [fit]);

  // React's wheel listener is passive, so zooming the page can't be prevented from there.
  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top });
      else auto.current = false, setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable], .monaco-editor")) return;
      const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
      if (mod && key === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && key === "y") { e.preventDefault(); redo(); return; }
      if (mod) return;
      if (key === "escape") { if (moving || drag.current?.kind === "draw") { drag.current = null; setMoving(null); setDraft(null); } else if (placing) setPlacing(null); else if (draft) setDraft(null); else select(null); return; }
      const id = useProject.getState().selected;
      if (!id) return;
      if (key === "delete" || key === "backspace") { e.preventDefault(); edit((d) => removeItems(d, [id])); select(null); }
      const part = useProject.getState().doc?.parts.find((p) => p.id === id);
      if (!part) return;
      if (key === "r") edit((d) => rotatePart(d, id));
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (step) { e.preventDefault(); edit((d) => movePart(d, id, part.x + step[0], part.y + step[1])); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [draft, edit, moving, placing, redo, select, undo]);

  /** This point as the part sees it, before rotation. */
  const within = (part: Part, p: Pt) => rotate(p.x - part.x, p.y - part.y, (360 - part.rotation) % 360);
  const angleOn = (part: Part, p: Pt) => { const q = within(part, p); return (Math.atan2(q.y - DIAL.y, q.x - DIAL.x) * 180) / Math.PI; };
  const control = (part: Part, key: string, p: Pt) => { const q = within(part, p); interact(part.id, setControl(part.type, key, { x: q.x * U, y: q.y * U })); };
  const down = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button === 1) { drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; return; }
    if (e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toGrid(e);
    const target = e.target as Element;
    const bend = target.closest<SVGElement>("[data-bend]");
    if (bend && selected) {
      const index = Number(bend.dataset.bend);
      checkpoint();
      if (bend.dataset.ghost) edit((d) => editWire(d, selected, { bends: d.wires.find((w) => w.id === selected)!.bends.toSpliced(index, 0, p) }), false);
      drag.current = { kind: "bend", wire: selected, index, moved: false };
      return;
    }
    const slider = !draft && !placing && target.closest<SVGElement>("[data-control]");
    if (slider) {
      const part = doc.parts.find((x) => x.id === slider.dataset.control)!, key = slider.dataset.key!;
      if (key.startsWith("key:")) drag.current = { kind: "key", id: part.id };
      else if (key !== "wave") drag.current = { kind: "control", id: part.id, key };
      control(part, key, p);
      return;
    }
    const hit = hitTest(doc, net, p.x, p.y);
    const end = draft || placing ? null : wireEndAt(doc, net, p.x, p.y, selected);
    if (end && !(running && hit?.kind === "part" && PRESSED.has(doc.parts.find((x) => x.id === hit.id)!.type))) {
      drag.current = { kind: "end", at: end, pin: hit?.kind === "pin" ? hit.pin.ref : null, sx: e.clientX, sy: e.clientY, moved: false };
      return;
    }
    if (hit?.kind === "pin") {
      const { ref } = hit.pin;
      if (placing) { setProbes({ ...probes, [placing]: ref }); setPlacing(placing === "red" && !probes.black ? "black" : null); return; }
      if (!draft) { setDraft({ from: ref, bends: [] }); select(null); drag.current = { kind: "draw", from: ref, sx: e.clientX, sy: e.clientY, moved: false }; }
      else { edit((d) => addWire(d, draft.from, ref, draft.bends)); setDraft(null); }
      return;
    }
    if (draft) { setDraft({ ...draft, bends: [...draft.bends, p] }); return; }
    const part = hit && doc.parts.find((x) => x.id === hit.id)!;
    // A wire lying across a button mustn't stop it being pressed.
    if (part && running && PRESSED.has(part.type)) { drag.current = { kind: "press", id: part.id }; setPressed(part.id); interact(part.id, { pressed: true }); return; }
    const wire = target.closest<SVGElement>("[data-wire]");
    if (wire) { select(wire.dataset.wire!); return; }
    if (part) {
      select(part.id);
      if (part.type === "potentiometer" && target.closest("[data-dial]")) { drag.current = { kind: "turn", id: part.id, angle: angleOn(part, p), turn: turnOf(part), moved: false }; return; }
      drag.current = { kind: "part", id: part.id, grab: { x: p.x - part.x, y: p.y - part.y }, moved: false, flip: !!target.closest("[data-slide]") };
      return;
    }
    select(null);
    drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const p = toGrid(e), g = drag.current;
    setCursor(p);
    if (!g) { const h = hitTest(doc, net, p.x, p.y); setHover(h?.kind === "pin" ? h.pin : null); setOverPart(h?.kind === "part"); setOverEnd(!!wireEndAt(doc, net, p.x, p.y, selected)); return; }
    if (g.kind === "end" || g.kind === "draw") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < SLOP) return;
      g.moved = true;
      if (g.kind === "end" && !moving) setMoving(g.at);
      setHover(pinAt(doc, net, p.x, p.y));
      return;
    }
    if (g.kind === "control") { const part = doc.parts.find((x) => x.id === g.id); if (part) control(part, g.key, p); return; }
    if (g.kind === "turn") {
      const part = doc.parts.find((x) => x.id === g.id);
      if (!part) return;
      const now = angleOn(part, p), by = ((now - g.angle + 540) % 360) - 180;
      g.angle = now; g.turn = Math.min(1, Math.max(0, g.turn + by / SWEEP));
      if (!g.moved) { checkpoint(); g.moved = true; setHover(null); }
      edit((d) => setProp(d, g.id, "turn", Math.round(g.turn * 1000) / 1000), false);
      return;
    }
    if (g.kind === "pan") auto.current = false, setView((v) => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }));
    else if (g.kind === "part") {
      const to = movePart(doc, g.id, p.x - g.grab.x, p.y - g.grab.y);
      if (to === doc) return;
      if (!g.moved) { checkpoint(); g.moved = true; setHover(null); }
      edit(() => to, false);
    } else if (g.kind === "bend") edit((d) => editWire(d, g.wire, { bends: d.wires.find((w) => w.id === g.wire)!.bends.with(g.index, p) }), false);
  };
  const release = () => {
    if (drag.current?.kind === "key") interact(drag.current.id, { key: -1 });
    if (drag.current?.kind === "press") { interact(drag.current.id, { pressed: false }); setPressed(null); }
    drag.current = null;
    setMoving(null);
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    const g = drag.current, p = toGrid(e);
    if (g?.kind === "end") {
      const to = g.moved && pinAt(doc, net, p.x, p.y);
      // The project changes only now, so a move is one undo step and the TA sees only the result.
      if (to) edit((d) => moveWireEnd(d, net, g.at.wire, g.at.end, to.ref));
      else if (!g.moved && g.pin) { setDraft({ from: g.pin, bends: [] }); select(null); }
      else if (!g.moved) select(g.at.wire);
    } else if (g?.kind === "draw" && g.moved) {
      const to = pinAt(doc, net, p.x, p.y);
      if (to) edit((d) => addWire(d, g.from, to.ref, []));
      setDraft(null);
    } else if (g?.kind === "part" && g.flip && !g.moved) edit((d) => setProp(d, g.id, "side", 1 - sideOf(d.parts.find((x) => x.id === g.id)!)));
    release();
  };
  const drop = (type: string, at: Pt) => {
    const b = defOf(type).box;
    let id = "";
    if (defOf(type).board && boardPart(doc)) { swap(type); return; }
    edit((d) => { const r = addPart(d, type, at.x - b.x - b.w / 2, at.y - b.y - b.h / 2); id = r.id; return r.doc; });
    select(id);
  };

  const holes = useMemo(() => (hover ? net.pinsOnNet(hover.net) : []), [hover, net]);
  const start = draft && net.pin(draft.from.part, draft.from.pin);
  const wire = doc.wires.find((w) => w.id === selected && w.id !== moving?.wire);
  const loose = moving && doc.wires.find((w) => w.id === moving.wire);
  const still = useMemo(() => (moving ? { ...doc, wires: doc.wires.filter((w) => w.id !== moving.wire) } : doc), [doc, moving]);
  const loosePath = () => {
    const a = net.pin(loose!.from.part, loose!.from.pin)!, z = net.pin(loose!.to.part, loose!.to.pin)!, tip = hover ?? cursor;
    return wirePath([moving!.end === "from" ? tip : a, ...loose!.bends, moving!.end === "to" ? tip : z].map((q) => ({ x: q.x * U, y: q.y * U })));
  };
  const chip = marked && boardPart(doc), spot = chip ? net.pin(chip.id, marked) : undefined;
  const tip = hover && { left: hover.x * U * view.k + view.x, top: hover.y * U * view.k + view.y };
  const flip = tip && box.current ? { right: tip.left > box.current.clientWidth - 270, below: tip.top < 130 } : { right: false, below: false };

  return (
    <div
      ref={box} className="dot-grid @container relative h-full overflow-hidden" data-testid="workbench"
      style={{ backgroundImage: "radial-gradient(#313b46 1px, transparent 1.2px)", backgroundSize: `${U * 2 * view.k}px ${U * 2 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(PART_MIME)) e.preventDefault(); }}
      onDrop={(e) => { const t = e.dataTransfer.getData(PART_MIME); if (t) { e.preventDefault(); drop(t, toGrid(e)); } }}
    >
      {list ? <WireList explain={explain} doc={doc} net={net} close={() => { setList(false); requestAnimationFrame(() => listButton.current?.focus()); }} />
        : <button ref={listButton} className="btn absolute top-3 left-3 z-10 border border-line bg-panel px-2 text-mute hover:bg-raised hover:text-ink" title="Parts and wires as a list, for working without a mouse" aria-label="Parts and wires list" onClick={() => setList(true)}><List className="size-4" /></button>}
      <svg role="group" aria-label="The bench. To work on it without a mouse, open the parts and wires list." className="size-full touch-none select-none" style={{ cursor: moving ? "grabbing" : overEnd && !draft && !placing ? "grab" : hover || draft || placing ? "crosshair" : overPart ? "grab" : "default" }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { if (drag.current?.kind === "draw") setDraft(null); release(); }} onPointerLeave={() => setHover(null)}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {!!doc.shapes?.length && <Footprints shapes={doc.shapes} />}
          <Scene doc={still} net={net} snap={snapshot} running={running} pressed={pressed} act={act} selected={selected} fault={fault} hint={hint} />
          {ghost && <Ghost doc={doc} next={ghost} />}
          {holes.length > 1 && holes.map((h) => <rect key={h.index} x={h.x * U - 3.6} y={h.y * U - 3.6} width="7.2" height="7.2" rx="1.6" fill="#f5b83d" fillOpacity=".55" stroke="#b97a00" strokeWidth=".8" pointerEvents="none" />)}
          {spot && <g data-marked={marked} fill="none" pointerEvents="none" transform={`translate(${spot.x * U} ${spot.y * U})`}><circle r="6.5" stroke="#171c22" strokeWidth="4.4" /><circle r="6.5" stroke="#3987e5" strokeWidth="2.4" /><circle className="ping" r="6.5" stroke="#3987e5" strokeWidth="1.6" /></g>}
          {hover && <circle cx={hover.x * U} cy={hover.y * U} r="5" fill="none" stroke="#f5b83d" strokeWidth="2" pointerEvents="none" />}
          {wire && <BendHandles wire={wire} net={net} remove={(i) => edit((d) => editWire(d, wire.id, { bends: wire.bends.toSpliced(i, 1) }))} />}
          {meter && (["black", "red"] as const).map((c) => {
            const p = probes[c] && net.pin(probes[c].part, probes[c].pin);
            return p && (
              <g key={c} data-probe={c} pointerEvents="none" transform={`translate(${p.x * U} ${p.y * U})`}>
                <path d="M0 0L5 -9L9 -7Z" fill="#dfe5ea" stroke="#0b0e11" strokeWidth=".6" /><path d="M5 -9L16 -29A3.4 3.4 0 0 1 22 -26L11 -5.6Z" fill={PROBE_COLOR[c]} stroke={c === "black" ? "#8f9ba7" : "#0b0e11"} strokeWidth=".9" />
              </g>
            );
          })}
          {loose && <g data-testid="moving-wire" fill="none" strokeLinecap="round" pointerEvents="none"><path d={loosePath()} stroke="#f5b83d" strokeWidth="6.4" /><path d={loosePath()} stroke={loose.color} strokeWidth="3.2" /></g>}
          {start && <path d={wirePath([start, ...draft.bends, hover ?? cursor].map((q) => ({ x: q.x * U, y: q.y * U })))} fill="none" stroke="#f5b83d" strokeWidth="3" strokeDasharray="6 4" strokeLinecap="round" pointerEvents="none" />}
        </g>
      </svg>

      {tip && !drag.current && (
        <div role="tooltip" className="pointer-events-none absolute z-10 w-60 rounded-md border border-line bg-panel px-3 py-2 text-xs shadow-xl"
          style={{ left: tip.left + (flip.right ? -12 : 12), top: tip.top + (flip.below ? 14 : -14), transform: `translate(${flip.right ? "-100%" : "0"}, ${flip.below ? "0" : "-100%"})` }}>
          <p className="font-mono text-sm font-medium text-amber">{showLabel(hover!)}</p>
          {hover!.def.rating && <p className="font-mono text-ink">{hover!.def.rating}</p>}
          <p className="mt-0.5 text-mute">{hover!.def.about}</p>
          {overEnd && !draft && !placing && <p className="mt-1 text-ink">Drag to move this wire. Click to start another.</p>}
        </div>
      )}
      {draft && <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-md bg-amber px-3 py-1.5 text-sm font-medium text-bench">Click another pin to connect. Click empty space to bend the wire. Esc cancels.</p>}
      {moving && <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-md bg-amber px-3 py-1.5 text-sm font-medium text-bench">Let go on a pin or hole to plug it in. Esc cancels.</p>}
      {!list && <Inspector explain={explain} />}
      {meter && <Meter doc={doc} net={net} probes={probes} placing={placing} pressed={pressed} place={setPlacing} close={toggleMeter} />}
      <div className="absolute right-3 bottom-3 flex rounded-md border border-line bg-panel p-0.5">
        <button className={`btn px-2 ${meter ? "bg-raised text-amber" : "btn-bare"}`} aria-pressed={meter} onClick={toggleMeter}><Gauge className="size-4" /><span className="@max-[330px]:sr-only">Multimeter</span></button>
        {doc.parts.some((p) => p.type.startsWith("buzzer-")) && <button className="btn btn-bare px-2" title={muted ? "Turn sound on" : "Mute"} aria-label={muted ? "Turn sound on" : "Mute"} aria-pressed={muted} onClick={toggleMute}>{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</button>}
        {([[Undo2, "Undo", undo, !past.length], [Redo2, "Redo", redo, !future.length], [Minus, "Zoom out", () => zoom(0.8)], [Plus, "Zoom in", () => zoom(1.25)], [Maximize, "Fit to screen", fit]] as const).map(([Icon, label, run, off]) => (
          <button key={label} className="btn btn-bare px-2" title={label} aria-label={label} disabled={off} onClick={() => run()}><Icon className="size-4" /></button>
        ))}
      </div>
    </div>
  );
}

function BendHandles({ wire, net, remove }: { wire: Wire; net: Netlist; remove(i: number): void }) {
  const a = net.pin(wire.from.part, wire.from.pin), z = net.pin(wire.to.part, wire.to.pin);
  if (!a || !z) return null;
  const pts: Pt[] = [a, ...wire.bends, z];
  return (
    <g style={{ cursor: "move" }}>
      {pts.slice(1).map((p, i) => <circle key={`g${i}`} data-bend={i} data-ghost="1" cx={((p.x + pts[i].x) / 2) * U} cy={((p.y + pts[i].y) / 2) * U} r="4" fill="#171c22" stroke="#f5b83d" strokeWidth="1.4" strokeDasharray="2 1.5"><title>Drag to bend the wire</title></circle>)}
      {wire.bends.map((b, i) => <circle key={i} data-bend={i} cx={b.x * U} cy={b.y * U} r="5" fill="#f5b83d" stroke="#171c22" strokeWidth="1.4" onDoubleClick={() => remove(i)}><title>Drag to move. Double-click to remove.</title></circle>)}
      {[a, z].map((p, i) => <circle key={`e${i}`} data-end={i} cx={p.x * U} cy={p.y * U} r="4.6" fill={wire.color} stroke="#f5b83d" strokeWidth="2" pointerEvents="none" />)}
    </g>
  );
}
