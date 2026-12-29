import { specOf } from "../circuit/board";
import { Pause, Play } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useSim } from "../runtime/useSim";
import { useProject } from "../workbench/useProject";
import { MAX_SERIES, ticks, type Plot } from "./plot";

// Checked for colour-blind separation and contrast against the panel colour. A series keeps its colour for good.
const COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9"];
const SPAN = 500, PAD = { l: 52, r: 12, t: 8, b: 22 };
const show = (v: number) => String(Number(v.toPrecision(6)));

export function SerialPlotter() {
  const { plot: live, clearSerial } = useSim();
  const python = useProject((s) => s.doc?.files[0].language === "python"), esp = useProject((s) => !!s.doc && specOf(s.doc).chip === "esp32");
  const [frozen, setFrozen] = useState<Plot | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const plot = frozen ?? live, { names, samples } = plot, last = samples.at(-1);
  const all = samples.flatMap((s) => Object.values(s.at)), lines = all.length ? ticks(all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))) : [];
  const [lo, hi] = [lines[0], lines.at(-1)!], from = Math.max(0, (last?.n ?? 0) - SPAN + 1);
  // The axis grows with the data at first, then slides along.
  const across = Math.min(SPAN - 1, Math.max(50, (last?.n ?? 0) - from));
  const x = (n: number) => PAD.l + ((n - from) / across) * (size.w - PAD.l - PAD.r), y = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * (size.h - PAD.t - PAD.b);
  const near = hover !== null && samples.length ? samples.reduce((a, b) => (Math.abs(x(b.n) - hover) < Math.abs(x(a.n) - hover) ? b : a)) : null;
  const shown = near ?? last;
  return (
    <div className="flex h-full flex-col" data-testid="plotter">
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1 text-xs">
        {names.map((name, i) => (
          <span key={name} className="flex items-center gap-1.5" data-series={name}>
            <span className="h-0.5 w-3.5 rounded" style={{ background: COLORS[i] }} />{names.length > 1 || !name.startsWith("Value ") ? <span className="text-mute">{name}</span> : null}
            <span className="font-mono text-ink">{shown && name in shown.at ? show(shown.at[name]) : "-"}</span>
          </span>
        ))}
        <span className="ml-auto flex">
          <button className="btn btn-bare h-7 px-2 text-xs" aria-pressed={!!frozen} disabled={!samples.length} onClick={() => setFrozen(frozen ? null : live)}>{frozen ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}{frozen ? "Resume" : "Pause"}</button>
          <button className="btn btn-bare h-7 px-2 text-xs" onClick={() => { clearSerial(); setFrozen(null); }}>Clear</button>
        </span>
      </div>
      <div ref={box} className="relative min-h-0 flex-1">
        {!samples.length ? (
          <p className="px-3 py-1 text-sm text-mute">Print numbers and they're drawn here. Try <code className="font-mono text-ink">{python ? `print(ADC(Pin(${esp ? 34 : 26})).read_u16())` : `Serial.println(analogRead(${esp ? 34 : "A0"}));`}</code> with a short delay. For several lines, print them as <code className="font-mono text-ink">knob:512 light:80</code>.</p>
        ) : size.w > 0 && size.h > 0 && (
          <svg width={size.w} height={size.h} className="absolute inset-0" role="img" aria-label={`Graph of ${names.join(", ")}. The same numbers are listed in the Serial monitor.`}
            onPointerMove={(e) => setHover(e.nativeEvent.offsetX)} onPointerLeave={() => setHover(null)}>
            {lines.map((v) => <g key={v}><path d={`M${PAD.l} ${y(v)}H${size.w - PAD.r}`} stroke="#38434f" strokeWidth={v === 0 ? 1.4 : 0.7} /><text x={PAD.l - 7} y={y(v) + 3.5} fontSize="10.5" textAnchor="end" className="fill-mute font-mono">{show(v)}</text></g>)}
            <text x={PAD.l} y={size.h - 6} fontSize="10.5" className="fill-mute">Reading {from + 1}</text>
            <text x={size.w - PAD.r} y={size.h - 6} fontSize="10.5" textAnchor="end" className="fill-mute">{from + across + 1}</text>
            {names.map((name, i) => <polyline key={name} fill="none" stroke={COLORS[i]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={samples.filter((s) => name in s.at).map((s) => `${x(s.n).toFixed(1)},${y(s.at[name]).toFixed(1)}`).join(" ")} />)}
            {near && <path d={`M${x(near.n)} ${PAD.t}V${size.h - PAD.b}`} stroke="#9dabb9" strokeWidth="1" />}
            {shown && names.map((name, i) => name in shown.at && <circle key={name} cx={x(shown.n)} cy={y(shown.at[name])} r="4" fill={COLORS[i]} stroke="#1f262e" strokeWidth="2" />)}
          </svg>
        )}
        {near && (
          <div role="tooltip" className="pointer-events-none absolute top-2 z-10 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs shadow-xl" style={x(near.n) > size.w / 2 ? { right: size.w - x(near.n) + 10 } : { left: x(near.n) + 10 }}>
            <p className="text-mute">Reading {near.n + 1}</p>
            {names.map((name, i) => name in near.at && <p key={name} className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded" style={{ background: COLORS[i] }} /><span className="text-mute">{name}</span><span className="ml-auto pl-3 font-mono">{show(near.at[name])}</span></p>)}
          </div>
        )}
      </div>
      {plot.dropped && <p className="border-t border-line px-3 py-1.5 text-xs text-mute">Only the first {MAX_SERIES} lines are drawn. The rest are in the Serial monitor.</p>}
    </div>
  );
}
