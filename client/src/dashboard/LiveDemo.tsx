import { useEffect, useMemo, useRef, useState } from "react";
import { buildNetlist } from "../circuit/netlist";
import { demoDoc } from "../lib/starter";
import type { Simulation, Snapshot } from "../runtime/simulation";
import { Scene, U } from "../workbench/Scene";

/** The welcome's circuit. It runs on the same simulator as the lab, not a recording. */
export function LiveDemo() {
  const [resistor, setResistor] = useState(true);
  const doc = useMemo(() => demoDoc(resistor), [resistor]);
  const net = useMemo(() => buildNetlist(doc), [doc]);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const last = useRef(0);
  // The circuit shows at once, and starts when the simulator has arrived. That way nobody waits for it to see the page.
  const [Sim, setSim] = useState<{ make: typeof Simulation } | null>(null);
  useEffect(() => { let on = true; import("../runtime/simulation").then((m) => { if (on) setSim({ make: m.Simulation }); }, () => {}); return () => { on = false; }; }, []);
  useEffect(() => {
    if (!Sim) return;
    const sim = new Sim.make(doc);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    sim.advance(20);
    setSnap(sim.snapshot());
    if (still) return;
    let frame = 0;
    const tick = (t: number) => {
      sim.advance(Math.min(50, t - (last.current || t)));
      last.current = t;
      setSnap(sim.snapshot());
      frame = requestAnimationFrame(tick);
    };
    last.current = 0;
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [doc, Sim]);
  const problem = snap?.findings[0];
  return (
    <div>
      <svg viewBox={`${-3 * U} ${-8 * U} ${70 * U} ${31 * U}`} className="w-full" role="img" aria-label="An Arduino Uno blinking an LED on a breadboard">
        <Scene doc={doc} net={net} snap={snap} running={!!snap} fault={problem && { parts: new Set(problem.parts), wires: new Set(problem.wires) }} />
      </svg>
      <div className="mt-4 flex items-start gap-4">
        <button className="btn btn-quiet shrink-0" onClick={() => setResistor((r) => !r)}>{resistor ? "Remove the resistor" : "Put the resistor back"}</button>
        <p className="min-h-15 max-w-md text-sm text-mute" aria-live="polite">
          {problem ? <><span className="text-danger">{problem.title}.</span> {problem.measured}</> : "This circuit is running right now. Pin 13 switches on and off, and the 220 Ω resistor keeps the LED safe."}
        </p>
      </div>
    </div>
  );
}
