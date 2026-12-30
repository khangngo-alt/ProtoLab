import type { Part, ProjectDoc } from "@protolab/shared";
import { ImageDown, List, Maximize, Minus, Plus, Redo2, Sparkles, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Netlist } from "../circuit/netlist";
import { download, fileName } from "../lib/files";
import { boardPart, defOf } from "../parts/registry";
import { sideOf } from "../parts/slideSwitch";
import { useSim } from "../runtime/useSim";
import { addPart, freeSpot, removeItems, setProp } from "../workbench/edit";
import { Inspector } from "../workbench/Inspector";
import type { Marks } from "../workbench/Scene";
import { useProject } from "../workbench/useProject";
import { WireList } from "../workbench/WireList";
import { PART_MIME } from "../workbench/Workbench";
import { diagram, type Diagram } from "./diagram";
import { connect, disconnect, keepPlaces, placeSymbol, type End } from "./edit";
import type { Pt } from "./route";
import { G, printed, SchematicDrawing } from "./SchematicDrawing";
import type { Terminal, Turn } from "./symbols";

type Drag = { kind: "pan"; sx: number; sy: number; vx: number; vy: number } | { kind: "part"; id: string; grab: Pt; moved: boolean; base: Diagram; flip: boolean } | { kind: "press"; id: string } | { kind: "draw"; sx: number; sy: number; moved: boolean };
const SLOP = 4, REACH = 0.8;
const SAME_ROW = "These legs share a row on the breadboard, so there's no wire to take out. Move one of the parts in the Breadboard view.";

/** What is under a point of the diagram: a terminal first, then a symbol, then a wire or a flag. */
export function under(g: Diagram, p: Pt): { end: End; terminal: Terminal } | { part: string } | { link: { part: string; terminal: string } } | null {
  let best: { end: End; terminal: Terminal } | null = null, d = REACH;
  for (const s of g.symbols) for (const t of s.terminals) { const r = Math.hypot(t.x - p.x, t.y - p.y); if (r < d) { d = r; best = { end: { part: s.id, key: t.key }, terminal: t }; } }
  if (best) return best;
  for (const s of [...g.symbols].reverse()) if (p.x >= s.body.x - 0.4 && p.x <= s.body.x + s.body.w + 0.4 && p.y >= s.body.y - 0.4 && p.y <= s.body.y + s.body.h + 0.4) return { part: s.id };
  const off = (a: Pt, b: Pt) => { const x = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x)), y = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y)); return Math.hypot(p.x - x, p.y - y); };
  let link: { part: string; terminal: string } | null = null; d = 0.7;
  for (const n of g.nets) {
    for (const w of n.wires) for (let i = 1; i < w.points.length; i++) { const r = off(w.points[i - 1], w.points[i]); if (r < d) { d = r; link = { part: w.part, terminal: w.terminal }; } }
    for (const f of n.flags) { const s = { left: [-2, 0], right: [2, 0], up: [0, -2], down: [0, 2] }[f.dir], r = off(f, { x: f.x + s[0], y: f.y + s[1] }); if (r < d) { d = r; link = { part: f.part, terminal: f.terminal }; } }
  }
  return link && { link };
}

/** Saves the diagram as a picture, dark on white. */
async function savePicture(svg: SVGSVGElement, g: Diagram, name: string) {
  const pad = 3, w = (g.box.w + pad * 2) * G, h = (g.box.h + pad * 2) * G, k = Math.min(2, 8000 / Math.max(w, h));
  const art = new XMLSerializer().serializeToString(svg.querySelector("[data-drawing]")!), text = printed(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="${(g.box.x - pad) * G} ${(g.box.y - pad) * G} ${w} ${h}">${art}</svg>`);
  const image = new Image(), canvas = document.createElement("canvas"); image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`; await image.decode();
  canvas.width = Math.ceil(w * k); canvas.height = Math.ceil(h * k); const c = canvas.getContext("2d")!; c.fillStyle = "#ffffff"; c.fillRect(0, 0, canvas.width, canvas.height); c.drawImage(image, 0, 0);
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png")); if (!file) throw new Error("no picture");
  download(fileName(`${name} schematic`, "png"), file);
}

/** The project as a schematic. It shows and changes the same project as the bench. */
export function SchematicView({ net, fault, hint, swap, explain }: { net: Netlist; fault: Marks; hint: Marks; swap(type: string): void; explain(type: string): void }) {
  const { doc: maybe, name, selected, select, edit, checkpoint, undo, redo, past, future } = useProject(), doc = maybe!;
  const { status, snapshot, act, interact } = useSim(), running = status === "running";
  // Typing code can't change the diagram.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(() => diagram(doc, net), [doc.parts, doc.schematic, net]);
  const box = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null), drag = useRef<Drag | null>(null), auto = useRef(true), latest = useRef(g);
  latest.current = g;
  const [view, setView] = useState({ x: 0, y: 0, k: 1 }), [from, setFrom] = useState<End | null>(null), [cursor, setCursor] = useState<Pt>({ x: 0, y: 0 }), [hover, setHover] = useState<ReturnType<typeof under>>(null);
  const [picked, setPicked] = useState<{ part: string; terminal: string } | null>(null), [note, setNote] = useState(""), [list, setList] = useState(false), listButton = useRef<HTMLButtonElement>(null);
  const toGrid = (e: { clientX: number; clientY: number }): Pt => { const r = box.current!.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k / G, y: (e.clientY - r.top - view.y) / view.k / G }; };
  const fit = useCallback(() => {
    const el = box.current, b = latest.current.box; if (!el) return;
    const w = Math.max(b.w, 20) * G, h = Math.max(b.h, 16) * G, k = Math.min(2, Math.max(0.15, Math.min((el.clientWidth - 60) / w, (el.clientHeight - 120) / h)));
    auto.current = true; setView({ k, x: (el.clientWidth - b.w * G * k) / 2 - b.x * G * k, y: (el.clientHeight - b.h * G * k) / 2 - b.y * G * k });
  }, []);
  const zoom = useCallback((by: number, at?: Pt) => setView((v) => { auto.current = false; const el = box.current!, c = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 }, k = Math.min(6, Math.max(0.15, v.k * by)); return { k, x: c.x - ((c.x - v.x) * k) / v.k, y: c.y - ((c.y - v.y) * k) / v.k }; }), []);
  useLayoutEffect(() => { fit(); const seen = new ResizeObserver(() => { if (auto.current) fit(); }); seen.observe(box.current!); return () => seen.disconnect(); }, [fit]);
  // A diagram that arranges itself can change size with every edit.
  useLayoutEffect(() => { if (auto.current && !doc.schematic) fit(); }, [g, fit, doc.schematic]);
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top }); else { auto.current = false; setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })); } };
    el.addEventListener("wheel", wheel, { passive: false }); return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);

  /** Every edit made here keeps the rest of the diagram still. */
  const change = (f: (d: ProjectDoc) => ProjectDoc) => edit((d) => { const next = f(d); return next === d ? d : { ...next, schematic: { ...keepPlaces(d, latest.current).schematic, ...next.schematic } }; });
  const remove = (id: string) => { edit((d) => removeItems(keepPlaces(d, latest.current), [id])); select(null); };
  const join = (a: End, b: End) => { if (a.part === b.part && a.key === b.key) return; const next = connect(doc, a, b); setNote(next === doc ? "Those two are already connected." : ""); if (next !== doc) change((d) => connect(d, a, b)); };
  const part = (e: { part: string; terminal: string }) => {
    const next = disconnect(doc, { part: e.part, key: e.terminal });
    setPicked(null); if (!next || next === doc) { setNote(SAME_ROW); return; }
    setNote(""); change((d) => disconnect(d, { part: e.part, key: e.terminal }) ?? d);
  };
  const place = (id: string, move: (s: Diagram["symbols"][number]) => { x: number; y: number; turn: Turn }) => { const s = latest.current.symbols.find((x) => x.id === id); if (s) edit((d) => placeSymbol(d, latest.current, id, move(s))); };
  const turn = (id: string) => place(id, (s) => ({ x: s.x, y: s.y, turn: ((s.turn + (s.kind === "box" ? 180 : 90)) % 360) as Turn }));
  const act_ = useRef({ picked, remove, part, turn, place, from }); act_.current = { picked, remove, part, turn, place, from };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable], .monaco-editor")) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), now = act_.current, id = useProject.getState().selected;
      if (mod && (k === "z" || k === "y")) { e.preventDefault(); setPicked(null); if (k === "y" || e.shiftKey) redo(); else undo(); return; }
      if (mod) return;
      if (k === "escape") { drag.current = null; setNote(""); if (now.from) setFrom(null); else { select(null); setPicked(null); } return; }
      if (k === "delete" || k === "backspace") { if (now.picked) { e.preventDefault(); now.part(now.picked); } else if (id) { e.preventDefault(); now.remove(id); } return; }
      if (!id) return;
      if (k === "r") now.turn(id);
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (step) { e.preventDefault(); now.place(id, (s) => ({ x: s.x + step[0], y: s.y + step[1], turn: s.turn })); }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [redo, undo, select]);

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    const pan = () => { drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; };
    if (e.button === 1) { pan(); return; }
    if (e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur(); e.currentTarget.setPointerCapture(e.pointerId); setNote("");
    const p = toGrid(e), hit = under(g, p); setCursor(p);
    if (hit && "end" in hit) {
      if (from) { join(from, hit.end); setFrom(null); return; }
      setFrom(hit.end); select(null); setPicked(null); drag.current = { kind: "draw", sx: e.clientX, sy: e.clientY, moved: false }; return;
    }
    if (from) { setFrom(null); return; }
    if (hit && "part" in hit) {
      const { type } = doc.parts.find((x) => x.id === hit.part)!, s = g.symbols.find((x) => x.id === hit.part)!; setPicked(null);
      if (running && (type === "pushbutton" || type === "touch-pad")) { interact(hit.part, { pressed: true }); drag.current = { kind: "press", id: hit.part }; return; }
      select(hit.part); drag.current = { kind: "part", id: hit.part, grab: { x: p.x - s.x, y: p.y - s.y }, moved: false, base: g, flip: type === "slide-switch" }; return;
    }
    select(null); setPicked(hit ? hit.link : null); if (!hit) pan();
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const p = toGrid(e), d = drag.current; setCursor(p);
    if (!d || d.kind === "draw") { if (d && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= SLOP) d.moved = true; setHover(under(g, p)); return; }
    if (d.kind === "pan") { auto.current = false; setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy })); return; }
    if (d.kind !== "part") return;
    const s = latest.current.symbols.find((x) => x.id === d.id), x = Math.round(p.x - d.grab.x), y = Math.round(p.y - d.grab.y);
    if (!s || (s.x === x && s.y === y)) return;
    if (!d.moved) { checkpoint(); d.moved = true; auto.current = false; }
    edit((now) => placeSymbol(now, d.base, d.id, { x, y, turn: s.turn }), false);
  };
  const release = () => { if (drag.current?.kind === "press") interact(drag.current.id, { pressed: false }); drag.current = null; };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (d?.kind === "draw" && d.moved) { const hit = under(g, toGrid(e)); if (from && hit && "end" in hit) join(from, hit.end); setFrom(null); }
    if (d?.kind === "part" && d.flip && !d.moved) edit((now) => setProp(now, d.id, "side", 1 - sideOf(now.parts.find((x) => x.id === d.id)!)));
    release();
  };
  const drop = (type: string, at: Pt) => {
    if (defOf(type).isBreadboard || (defOf(type).board && boardPart(doc))) { if (defOf(type).board) swap(type); else setNote("A schematic has no breadboard in it. Add one in the Breadboard view."); return; }
    let id = "";
    edit((d) => { const spot = freeSpot(d, type), r = addPart(keepPlaces(d, latest.current), type, spot.x, spot.y); id = r.id; return { ...r.doc, schematic: { ...r.doc.schematic, [id]: { x: Math.round(at.x), y: Math.round(at.y), turn: 0 } } }; });
    select(id);
  };

  const nets = (wires: Set<string>) => new Set(doc.wires.filter((w) => wires.has(w.id)).map((w) => net.netOf(w.from.part, w.from.pin)));
  const marks = (m: Marks) => ({ parts: m.parts, nets: nets(m.wires) });
  const over = new Set(doc.parts.filter((p: Part) => p.type === "slide-switch" && sideOf(p, act[p.id])).map((p) => p.id));
  const start = from && g.symbols.find((s) => s.id === from.part)?.terminals.find((t) => t.key === from.key), aim = hover && "end" in hover ? hover.terminal : null;
  const tip = aim && { x: aim.x * G * view.k + view.x, y: aim.y * G * view.k + view.y };
  const pin = hover && "end" in hover ? defOf(doc.parts.find((p) => p.id === hover.end.part)?.type ?? "resistor").pins.find((p) => p.name === hover.end.key) : undefined;
  const flip = !!tip && !!box.current && tip.x > box.current.clientWidth - 260;
  const tidy = () => { edit((d) => { const { schematic: _gone, ...rest } = d; return rest; }); auto.current = true; };
  return (
    <div ref={box} data-testid="schematic" className="schematic dot-grid @container relative h-full overflow-hidden" style={{ backgroundImage: "radial-gradient(#2a333d 1px, transparent 1.2px)", backgroundSize: `${G * 2 * view.k}px ${G * 2 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(PART_MIME)) e.preventDefault(); }} onDrop={(e) => { const t = e.dataTransfer.getData(PART_MIME); if (t) { e.preventDefault(); drop(t, toGrid(e)); } }}>
      {list ? <WireList explain={explain} doc={doc} net={net} close={() => { setList(false); requestAnimationFrame(() => listButton.current?.focus()); }} />
        : <button ref={listButton} className="btn absolute top-3 left-3 z-10 border border-line bg-panel px-2 text-mute hover:bg-raised hover:text-ink" title="Parts and wires as a list, for working without a mouse" aria-label="Parts and wires list" onClick={() => setList(true)}><List className="size-4" /></button>}
      <svg ref={svg} role="group" aria-label="The schematic. To work on it without a mouse, open the parts and wires list." className="size-full touch-none select-none" style={{ cursor: from || aim ? "crosshair" : hover && "part" in hover ? "grab" : hover ? "pointer" : "default" }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { release(); setFrom(null); }} onPointerLeave={() => setHover(null)}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <g data-drawing><SchematicDrawing g={g} leds={snapshot?.leds} over={over} selected={selected} picked={picked} fault={marks(fault)} hint={marks(hint)} /></g>
          {aim && <circle cx={aim.x * G} cy={aim.y * G} r="5" fill="none" stroke="#f5b83d" strokeWidth="2" pointerEvents="none" />}
          {start && <path d={`M${start.x * G} ${start.y * G}L${(aim ?? cursor).x * G} ${(aim ?? cursor).y * G}`} stroke="#f5b83d" strokeWidth="2.4" strokeDasharray="6 4" strokeLinecap="round" pointerEvents="none" />}
        </g>
      </svg>
      {!doc.parts.some((p) => !defOf(p.type).isBreadboard) && <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-mute">Add a part from the list on the left, and its symbol shows up here.</p>}
      {tip && !from && !drag.current && pin && <div role="tooltip" className="pointer-events-none absolute z-10 w-60 rounded-md border border-line bg-panel px-3 py-2 text-xs shadow-xl" style={{ left: tip.x + (flip ? -12 : 12), top: tip.y + 14, transform: flip ? "translateX(-100%)" : undefined }}><p className="font-mono text-sm font-medium text-amber">{pin.label ?? pin.name}</p>{pin.rating && <p className="font-mono text-ink">{pin.rating}</p>}<p className="mt-0.5 text-mute">{pin.about}</p></div>}
      {from && <p className="absolute top-14 left-1/2 -translate-x-1/2 rounded-md bg-amber px-3 py-1.5 text-sm font-medium text-bench">Click another pin to connect. Esc cancels.</p>}
      {note && !from && <p role="status" data-testid="schematic-note" className="absolute top-14 left-1/2 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-md border border-line bg-panel py-1.5 pr-1 pl-3 text-sm shadow-xl">{note}<button className="btn btn-bare h-7 px-1.5" aria-label="Dismiss" onClick={() => setNote("")}><X className="size-4" /></button></p>}
      {picked && <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-line bg-panel py-2 pr-2 pl-3 text-sm shadow-xl">Connection<button className="btn btn-quiet h-8" onClick={() => part(picked)}>Disconnect</button></div>}
      {!list && !picked && <Inspector explain={explain} schematic={{ turn, remove }} />}
      <div className="absolute right-3 bottom-3 flex rounded-md border border-line bg-panel p-0.5">
        {doc.schematic && <button className="btn btn-bare px-2" title="Arrange the whole diagram again" onClick={tidy}><Sparkles className="size-4" /><span className="@max-[430px]:sr-only">Tidy up</span></button>}
        <button className="btn btn-bare px-2" title="Save the schematic as a picture (.png)" onClick={() => void savePicture(svg.current!, g, name.trim() || "Untitled project").catch(() => setNote("The picture couldn't be made. Please try again."))}><ImageDown className="size-4" /><span className="@max-[430px]:sr-only">Save picture</span></button>
        {([[Undo2, "Undo", undo, !past.length], [Redo2, "Redo", redo, !future.length], [Minus, "Zoom out", () => zoom(0.8)], [Plus, "Zoom in", () => zoom(1.25)], [Maximize, "Fit to screen", fit]] as const).map(([Icon, label, run, off]) => <button key={label} className="btn btn-bare px-2" title={label} aria-label={label} disabled={off} onClick={() => run()}><Icon className="size-4" /></button>)}
      </div>
    </div>
  );
}
