import type { ProjectDoc } from "@protolab/shared";
import { CircleCheck, OctagonAlert, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { Finding, Fix } from "../circuit/rules";
import { LED_VF } from "../parts/led";

function OhmsLaw({ doc, led }: { doc: ProjectDoc; led: string }) {
  const color = String(doc.parts.find((p) => p.id === led)?.props.color ?? "red");
  const vf = LED_VF[color] ?? 1.8, left = 5 - vf;
  return (
    <div className="mt-2 rounded-md bg-bench p-3 text-sm">
      <p>Ohm's Law says resistance = voltage ÷ current.</p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-mute">
        <li>The pin supplies 5 V. A {color} LED uses about {vf} V of it, so {left.toFixed(1)} V is left for the resistor.</li>
        <li>Aim for 15 mA (0.015 A), which is bright and safe.</li>
        <li className="text-ink">{left.toFixed(1)} V ÷ 0.015 A = {Math.round(left / 0.015)} Ω. The nearest common sizes that work are 220 Ω and 330 Ω.</li>
      </ol>
    </div>
  );
}
function Card({ f, doc, onFix }: { f: Finding; doc: ProjectDoc; onFix(x: Fix): boolean }) {
  const [law, setLaw] = useState(false);
  const [stuck, setStuck] = useState(false);
  const danger = f.severity === "danger", Icon = danger ? OctagonAlert : TriangleAlert;
  return (
    <article className="border-b border-line px-4 py-3" data-rule={f.rule}>
      <h3 className={`flex gap-2 font-medium ${danger ? "text-danger" : "text-amber"}`}><Icon className="mt-0.5 size-4.5 shrink-0" />{f.title}</h3>
      <p className="mt-1.5 max-w-prose text-sm">{f.message}</p>
      {f.measured && <p className="mt-1.5 text-sm text-mute">{f.measured}</p>}
      {f.rule.startsWith("led-") && f.rule !== "led-reversed" && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {f.fix && <button className="btn btn-main" onClick={() => setStuck(!onFix(f.fix!))}>Add a {f.fix.ohms} Ω resistor</button>}
          <button className="btn btn-quiet" aria-expanded={law} onClick={() => setLaw(!law)}>{law ? "Hide Ohm's Law" : "Show me Ohm's Law"}</button>
        </div>
      )}
      {stuck && <p role="alert" className="mt-2 text-sm text-danger">There's no single wire to add it to. Place a resistor between the pin and the LED yourself.</p>}
      {law && <OhmsLaw doc={doc} led={f.parts[0]} />}
    </article>
  );
}
export function TaPanel({ findings, doc, paused, onFix }: { findings: Finding[]; doc: ProjectDoc; paused: boolean; onFix(x: Fix): boolean }) {
  const next = !doc.parts.some((p) => p.type === "arduino-uno") ? "Add an Arduino Uno from the parts list to get started."
    : !doc.parts.some((p) => p.type === "led" || p.type === "pushbutton") ? "Add an LED and a resistor, then push them into the breadboard. Two parts connect when their legs share a row."
    : !doc.wires.length ? "Click a pin, then click another pin or breadboard hole to run a jumper wire between them."
    : "The wiring looks safe. Press Run to try it with your code.";
  return (
    <div className="h-full overflow-y-auto" aria-live="polite" data-testid="ta-panel">
      {paused && <p className="bg-danger/15 px-4 py-2.5 text-sm font-medium text-danger">Simulation paused to protect the circuit. Fix the problem, then run it again.</p>}
      {findings.map((f) => <Card key={`${f.rule}${f.parts}${f.title}`} f={f} doc={doc} onFix={onFix} />)}
      {!findings.length && <p className="flex gap-2 px-4 py-3 text-sm"><CircleCheck className="mt-0.5 size-4.5 shrink-0 text-live" /><span><span className="font-medium">No problems found.</span> <span className="text-mute">{next}</span></span></p>}
    </div>
  );
}
