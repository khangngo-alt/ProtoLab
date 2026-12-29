import { ChevronDown, Minus, Pause, Play, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { entryAt, expand, firstTurn, type Entry, type Level } from "../runtime/signals";
import { useSim, type Signals } from "../runtime/useSim";
import { bursts, decode, sayAt, steady, time, type Said } from "./signals";

/** Microseconds in one square. Ten squares fill the view. */
const SQUARES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000];
const LABEL = 112, ROW = 32, TALL = 50, LINE = "#3987e5", MUTE = "#9dabb9", INK = "#e8edf2", GRID = "#2c3640", BAD = "#ff6b6b", RAISED = "#29323c";
/** Shorter views than this move too fast to follow, so they hold on to a rising edge instead. */
const STEADY_US = 200_000;
const order = (pin: string) => (pin[0] === "A" ? 100 : 0) + Number(pin.replace(/\D+/, ""));
const short = (pin: string) => pin.replace(/^D/, "");
const said = (pin: string) => `Pin ${short(pin)}`;
/** Pins that carry readable bytes get room for them. */
const tall = (pin: string, list: Entry[]) => pin === "D0" || pin === "D1" || list.some((e, i) => (i < 40 || i > list.length - 40) && e.k === "i2c" && e.line === "sda");

interface Row { pin: string; y: number; h: number }
interface Trigger { pin: string; to: 0 | 1; /** Checked up to here. */ seen: number; hit: number | null; on: boolean }

export function SignalPanel({ names: wired, marked, mark }: { names: Record<string, string>; marked: string | null; mark(pin: string | null): void }) {
  const { signals: live, status, watchSignals, clearSignals } = useSim();
  const names: Record<string, string> = { D0: "Serial in", D1: "Serial out", ...wired };
  const [zoom, setZoom] = useState(SQUARES.indexOf(50_000));
  const [frozen, setFrozen] = useState<Signals | null>(null);
  /** The right-hand edge while frozen. */
  const [end, setEnd] = useState(0);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; pin: string } | null>(null);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), drag = useRef<{ x: number; end: number } | null>(null);

  useEffect(() => { watchSignals(true); return () => watchSignals(false); }, [watchSignals]);
  useLayoutEffect(() => {
    const el = box.current!, watch = new ResizeObserver(() => setWidth(Math.max(0, el.clientWidth - LABEL)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const data = frozen ?? live, span = SQUARES[zoom] * 10;
  const known = Object.keys(data.pins).sort((a, b) => order(a) - order(b)), shown = known.filter((p) => !hidden.has(p));
  const rows: Row[] = [];
  for (const pin of shown) { const last = rows.at(-1); rows.push({ pin, y: last ? last.y + last.h : 0, h: tall(pin, data.pins[pin]) ? TALL : ROW }); }
  const height = rows.length ? rows.at(-1)!.y + rows.at(-1)!.h : 0;
  let from = (frozen ? end : Math.max(span, data.now)) - span;
  if (!frozen && status === "running" && span <= STEADY_US)
    for (const pin of [...(marked && shown.includes(marked) ? [marked] : []), ...shown]) { const at = steady(data.pins[pin], data.now, span); if (at !== null) { from = Math.max(0, at); break; } }
  const timeAt = (x: number) => from + (x / Math.max(1, width)) * span;

  const freeze = (s: Signals, to: number) => { setFrozen({ ...s, pins: Object.fromEntries(Object.entries(s.pins).map(([k, v]) => [k, v.slice()])) }); setEnd(to); };
  const pause = () => { if (frozen) { setFrozen(null); setTrigger((t) => t && { ...t, on: false, hit: null }); } else freeze(live, from + span); };
  const keepIn = (to: number, s = data) => Math.min(Math.max(to, span * 0.1), Math.max(span, s.now + span * 0.5));
  const scroll = (by: number) => { if (!frozen) freeze(live, keepIn(from + span + by, live)); else setEnd((e) => keepIn(e + by)); };
  /** Zooms about the cursor, or the middle, so what you look at stays put. */
  const rezoom = (step: number) => {
    const next = Math.min(SQUARES.length - 1, Math.max(0, zoom + step));
    if (next === zoom) return;
    const share = cursor ? cursor.x / width : 0.5, wide = SQUARES[next] * 10;
    if (frozen) setEnd(from + share * span + (1 - share) * wide);
    setZoom(next);
  };

  // A new run starts at time 0, so an armed trigger starts over too.
  useEffect(() => {
    if (!trigger?.on || frozen) return;
    const { now } = live, seen = now < trigger.seen ? 0 : trigger.seen, list = live.pins[trigger.pin];
    let hit = now < trigger.seen ? null : trigger.hit;
    if (hit === null && list) hit = firstTurn(list, trigger.to, Math.max(0, seen - 0.01), now);
    // Wait for the half of the view that comes after it.
    if (hit !== null && (now >= hit + span / 2 || status !== "running")) { freeze(live, hit + span / 2); setTrigger({ ...trigger, on: false, hit }); }
    else if (hit !== trigger.hit || now !== trigger.seen) setTrigger({ ...trigger, seen: now, hit });
  }, [live, trigger, frozen, span, status]);
  // Pressing Run again means wanting to see the new run.
  const last = useRef(0);
  useEffect(() => { if (live.now < last.current && frozen) setFrozen(null); last.current = live.now; }, [live, frozen]);

  useEffect(() => {
    const c = canvas.current, g = c?.getContext("2d");
    if (!c || !g || !width) return;
    const scale = devicePixelRatio || 1;
    c.width = width * scale; c.height = height * scale;
    g.scale(scale, scale);
    paint(g, { data, rows, from, span, width, height, hit: trigger?.hit ?? null, cursor, marked });
  });

  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); rezoom(Math.sign(e.deltaY)); }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); scroll((e.deltaX / width) * span); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  const spot = (e: PointerEvent) => { const r = canvas.current!.getBoundingClientRect(), y = e.clientY - r.top; return { x: Math.min(width, Math.max(0, e.clientX - r.left)), pin: (rows.find((w) => y < w.y + w.h) ?? rows.at(-1)!).pin }; };
  const move = (e: PointerEvent) => {
    const at = spot(e);
    setCursor(at);
    if (!drag.current) return;
    const by = ((drag.current.x - at.x) / width) * span;
    if (frozen) setEnd(keepIn(drag.current.end + by));
    else if (Math.abs(drag.current.x - at.x) > 3) { drag.current.end = from + span; drag.current.x = at.x; freeze(live, from + span); }
  };
  const key = (e: KeyboardEvent) => {
    if (!rows.length || e.ctrlKey || e.metaKey || e.altKey) return;
    const now = cursor && shown.includes(cursor.pin) ? cursor : { x: width / 2, pin: shown[0] }, i = shown.indexOf(now.pin), jump = e.shiftKey ? width / 10 : 4;
    const go = (x: number) => { if (x < 0 || x > width) scroll(((x < 0 ? -1 : 1) * span) / 4); else setCursor({ ...now, x }); };
    switch (e.key) {
      case "ArrowLeft": go(now.x - jump); break;
      case "ArrowRight": go(now.x + jump); break;
      case "ArrowUp": setCursor({ ...now, pin: shown[Math.max(0, i - 1)] }); break;
      case "ArrowDown": setCursor({ ...now, pin: shown[Math.min(shown.length - 1, i + 1)] }); break;
      case "+": case "=": rezoom(-1); break;
      case "-": rezoom(1); break;
      case " ": pause(); break;
      default: return;
    }
    e.preventDefault(); e.stopPropagation();
  };

  const reading = cursor && shown.includes(cursor.pin) && data.now > 0 ? sayAt(data.pins, cursor.pin, timeAt(cursor.x), data.now) : null;
  const small = "btn btn-bare h-7 px-2 text-xs", choice = "field h-7 px-1 text-xs";
  const arm = (t: Partial<Trigger>) => { setFrozen(null); setTrigger({ pin: trigger?.pin ?? "", to: trigger?.to ?? 1, ...t, seen: live.now, hit: null, on: true }); };
  const note = !trigger ? "" : trigger.on ? (trigger.hit !== null ? "Caught it" : "Waiting") : trigger.hit !== null && frozen ? `Caught at ${time(trigger.hit)}` : "";
  return (
    <div className="flex h-full flex-col text-xs" data-testid="signals" data-square={SQUARES[zoom]} data-from={Math.round(from)}>
      <div className="flex min-h-9 flex-wrap items-center gap-x-1 px-2 py-1">
        <button className={small} aria-label="Zoom out in time" title="Zoom out" disabled={zoom === SQUARES.length - 1} onClick={() => rezoom(1)}><Minus className="size-3.5" /></button>
        <span className="min-w-24 text-center text-mute">1 square = <span className="font-mono text-ink">{time(SQUARES[zoom])}</span></span>
        <button className={small} aria-label="Zoom in in time" title="Zoom in" disabled={!zoom} onClick={() => rezoom(-1)}><Plus className="size-3.5" /></button>
        <span className="ml-auto flex">
          <button className={small} aria-expanded={picking} disabled={!known.length} onClick={() => setPicking(!picking)}>Pins{hidden.size > 0 && known.length > shown.length ? ` ${shown.length}/${known.length}` : ""}<ChevronDown className="size-3.5" /></button>
          <button className={small} aria-pressed={!!frozen} disabled={!known.length} onClick={pause}>{frozen ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}{frozen ? "Resume" : "Pause"}</button>
          <button className={small} disabled={!known.length} onClick={() => { clearSignals(); setFrozen(null); setTrigger((t) => t && { ...t, hit: null, seen: 0 }); }}>Clear</button>
        </span>
      </div>
      <div className="flex min-h-8 flex-wrap items-center gap-1.5 border-b border-line px-3 pb-1.5 text-mute">
        <label className="flex items-center gap-1.5">Stop when<select className={choice} aria-label="Pin to wait for" value={trigger && (trigger.on || trigger.hit !== null) ? trigger.pin : ""} onChange={(e) => (e.target.value ? arm({ pin: e.target.value }) : setTrigger(null))}>
          <option value="">never</option>{known.map((p) => <option key={p} value={p}>pin {short(p)}</option>)}
        </select></label>
        <select className={choice} aria-label="Change to wait for" disabled={!trigger} value={trigger?.to ?? 1} onChange={(e) => arm({ to: Number(e.target.value) as 0 | 1 })}><option value={1}>goes HIGH</option><option value={0}>goes LOW</option></select>
        {trigger && !trigger.on && <button className={small} onClick={() => arm({})}>Again</button>}
        <span role="status" className={trigger?.on ? "text-amber" : "text-ink"}>{note}</span>
      </div>
      {picking && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line px-3 py-2"><legend className="sr-only">Pins to show</legend>
          {known.map((p) => <label key={p} className="flex items-center gap-1.5"><input type="checkbox" className="accent-amber" checked={!hidden.has(p)} onChange={() => setHidden((h) => { const n = new Set(h); if (!n.delete(p)) n.add(p); return n; })} /><span className="font-mono">{short(p)}</span><span className="text-mute">{names[p]}</span></label>)}
        </fieldset>
      )}
      <div ref={box} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {!known.length ? <p className="px-3 py-2 text-sm text-mute">{status === "running" ? "No pin is wired up or used by the sketch yet." : "Press Run to see what every pin does over time: PWM, echoes, and the bytes sent to screens and sensors."}</p> : (
          <>
            <div className="flex">
              <div style={{ width: LABEL }} className="shrink-0">
                {rows.map((r) => (
                  <button key={r.pin} style={{ height: r.h }} aria-pressed={marked === r.pin} title={`${said(r.pin)}${names[r.pin] ? `, ${names[r.pin]}` : ""}. Click to show it on the bench.`} onClick={() => mark(marked === r.pin ? null : r.pin)}
                    className={`flex w-full flex-col justify-center border-b border-line/50 px-3 text-left leading-tight hover:bg-raised ${marked === r.pin ? "bg-raised" : ""}`}>
                    <span className="font-mono font-medium">{short(r.pin)}</span>{names[r.pin] && <span className="w-full truncate text-[11px] text-mute">{names[r.pin]}</span>}
                  </button>
                ))}
              </div>
              <div tabIndex={0} role="group" aria-label="Signals over time. Left and right move the cursor, up and down change the pin, plus and minus zoom, space pauses." onKeyDown={key} style={{ height }} className="relative flex-1 touch-pan-y cursor-crosshair select-none"
                onPointerDown={(e) => { if (rows.length) { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: spot(e).x, end: from + span }; } }} onPointerMove={(e) => { if (rows.length) move(e); }} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onPointerLeave={() => { if (!drag.current) setCursor(null); }}>
                <canvas ref={canvas} className="absolute inset-0 size-full" />
              </div>
            </div>
            <p className="px-3 py-2 text-[11px] text-mute">Edges here are perfectly clean. On a real board, buttons bounce and long wires pick up noise.</p>
          </>
        )}
      </div>
      {known.length > 0 && (
        <p className="flex min-h-7 items-center gap-2 border-t border-line px-3 py-1 text-mute" data-testid="signal-reading">
          {reading ? <><span className="shrink-0 font-mono text-ink">{short(cursor!.pin)}</span><span className="text-ink" aria-live="polite">{reading}</span></> : "Point at a signal to measure it. Drag to look back."}
          <span className="ml-auto shrink-0 font-mono">{time(Math.max(0, cursor ? timeAt(cursor.x) : from))}</span>
        </p>
      )}
    </div>
  );
}

interface Scene { data: Signals; rows: Row[]; from: number; span: number; width: number; height: number; hit: number | null; cursor: { x: number; pin: string } | null; marked: string | null }
function paint(g: CanvasRenderingContext2D, { data, rows, from, span, width, height, hit, cursor }: Scene) {
  const to = from + span, x = (t: number) => ((t - from) / span) * width, square = span / 10;
  g.font = '11px "IBM Plex Mono", ui-monospace, monospace'; g.textBaseline = "middle";
  g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath();
  for (let t = Math.ceil(from / square) * square; t < to; t += square) { const at = Math.round(x(t)) + 0.5; g.moveTo(at, 0); g.lineTo(at, height); }
  g.stroke();
  for (const r of rows) {
    g.strokeStyle = "rgb(56 67 79 / .5)"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, r.y + r.h - 0.5); g.lineTo(width, r.y + r.h - 0.5); g.stroke();
    signal(g, data.pins[r.pin], r.y + 7, r.y + 25, { from, to: Math.min(to, data.now), x, per: span / width });
    if (r.h === TALL) bytes(g, data.pins, r.pin, r.y + 31, { from, to: Math.min(to, data.now), x, per: span / width });
  }
  const mark = (t: number, color: string, text: string) => {
    if (t < from || t > to) return;
    const at = Math.round(x(t)) + 0.5, w = g.measureText(text).width + 8, left = at + w > width ? at - w : at;
    g.strokeStyle = color; g.setLineDash([4, 3]); g.lineWidth = 1.4; g.beginPath(); g.moveTo(at, 0); g.lineTo(at, height); g.stroke(); g.setLineDash([]);
    g.fillStyle = color; g.fillRect(left, 0, w, 14); g.fillStyle = "#171c22"; g.fillText(text, left + 4, 7.5);
  };
  for (const t of data.restarts) mark(t, BAD, "board restarted");
  if (hit !== null) mark(hit, "#f5b83d", "here");
  if (cursor) { g.strokeStyle = MUTE; g.lineWidth = 1; g.beginPath(); g.moveTo(cursor.x, 0); g.lineTo(cursor.x, height); g.stroke(); }
}
interface Window { from: number; to: number; x(t: number): number; /** Microseconds in one dot. */ per: number }
function signal(g: CanvasRenderingContext2D, entries: Entry[], top: number, low: number, { from, to, x, per }: Window) {
  if (!entries.length || to <= from) return;
  const y = (v: Level) => (v === 0.5 ? (top + low) / 2 : v === 1 ? top : low);
  let v: Level | null = null, since = 0, column = -1, turns = 0;
  const line = new Path2D(), high = new Path2D();
  /** Finishes the stretch that ends here. */
  const close = (at: number) => {
    if (v === null || at <= since) return;
    if (v === -1) {
      g.fillStyle = "rgb(157 171 185 / .16)"; g.fillRect(since, top, at - since, low - top);
      if (at - since > 60) { g.fillStyle = MUTE; g.fillText("floating", since + 6, (top + low) / 2); }
    } else if (v === 1) high.rect(since, top, at - since, low - top);
  };
  const turn = (t: number, next: Level) => {
    if (next === v) return;
    const at = Math.max(0, x(t)), here = Math.floor(at);
    turns = here === column ? turns + 1 : 0; column = here;
    close(at);
    // Several changes inside one dot look the same as two.
    if (turns < 3) { if (v !== null && v !== -1) { line.lineTo(at, y(v)); if (next !== -1) line.lineTo(at, y(next)); } else if (next !== -1) line.moveTo(at, y(next)); }
    else if (next !== -1) line.lineTo(at, y(next));
    v = next; since = at;
  };
  const block = (a: number, b: number, text: string) => {
    const l = Math.max(0, x(a)), r = Math.max(l + 1, x(b));
    close(l);
    if (v !== null && v !== -1) line.lineTo(l, y(v));
    g.fillStyle = "rgb(57 135 229 / .38)"; g.fillRect(l, top, r - l, low - top);
    if (text && r - l > g.measureText(text).width + 10) { g.fillStyle = INK; g.fillText(text, l + 5, (top + low) / 2 + 0.5); }
    line.moveTo(r, y(1)); v = 1; since = r; column = -1;
  };
  for (let i = Math.max(0, entryAt(entries, from)); i < entries.length && entries[i].t < to; i++) {
    const e = entries[i], next = Math.min(to, entries[i + 1]?.t ?? Infinity);
    if (e.k === "pwm" && 1e6 / e.hz < per * 4) { block(e.t, next, `${Math.round(e.hz)} Hz, ${Math.round((e.flip ? 1 - e.duty : e.duty) * 100)}% HIGH`); if (next < to) v = null; }
    else if ("end" in e && e.bit < per * 2) { if (e.end > from) block(e.t, Math.min(e.end, to), ""); else turn(e.end, 1); }
    else expand(entries, i, from, to, (t, l) => { if (t < to) turn(Math.max(t, from), l); });
  }
  const stop = x(to);
  close(stop);
  if (v !== null && v !== -1) line.lineTo(stop, y(v));
  g.fillStyle = "rgb(57 135 229 / .16)"; g.fill(high);
  g.strokeStyle = LINE; g.lineWidth = 1.8; g.lineJoin = "round"; g.stroke(line);
}
function bytes(g: CanvasRenderingContext2D, pins: Record<string, Entry[]>, pin: string, y: number, { from, to, x, per }: Window) {
  const own = bursts(pins[pin], from, to);
  if (!own.length) return;
  const first = pins[pin][Math.max(0, entryAt(pins[pin], own[0].t))], each = "bit" in first && first.bit * 9 > per * 22;
  const boxes: Said[] = each ? decode(pins, pin, from, to) : own;
  let drawn = -1;
  for (const b of boxes) {
    const l = Math.max(0, x(b.t)) + 0.5, r = Math.max(l + 1.5, x(Math.min(b.end, to)) - 1);
    if (r < drawn) continue;
    drawn = Math.ceil(r);
    g.fillStyle = b.bad ? "rgb(255 107 107 / .22)" : RAISED; g.fillRect(l, y, r - l, 14);
    g.strokeStyle = b.bad ? BAD : "#4a5866"; g.lineWidth = 1; g.strokeRect(l, y, r - l, 14);
    // "nobody answered" may run past its box: nothing follows it.
    let text = b.text;
    const room = b.bad ? width(g, x, boxes, b, r) : r;
    if (g.measureText(text).width + 6 > room - l) text = text.replace(/^(to|from) /, "").replace(", nobody answered", "!");
    if (g.measureText(text).width + 4 <= room - l) { g.fillStyle = b.bad ? "#ffb3b3" : INK; g.fillText(text, l + 3, y + 7.5); }
  }
}
/** How far a label may run before the next box. */
const width = (_g: CanvasRenderingContext2D, x: (t: number) => number, boxes: Said[], b: Said, r: number) => { const next = boxes[boxes.indexOf(b) + 1]; return next ? Math.max(r, x(next.t) - 4) : r + 200; };
