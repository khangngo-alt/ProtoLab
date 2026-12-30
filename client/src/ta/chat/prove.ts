import type { ProjectDoc } from "@protolab/shared";
import type { Finding } from "../../circuit/rules";
import type { Rig } from "../../circuit/hardware";
import { Simulation } from "../../runtime/simulation";
import { lcdText } from "../../runtime/lcd";
import { DIGITS } from "../../parts/lights";
import { fullOn, proveGadget } from "./gadgets";
import { cycle, lampsOf, runsOnce, type Action, type Plan } from "./plan";

const STEP = 10, LIT = 0.05;
export const withCode = (doc: ProjectDoc, code: string): ProjectDoc => ({ ...doc, files: [{ ...doc.files[0], content: code }, ...doc.files.slice(1)] });

/** Whether this action lights the lamp `t` ms into it. Null while fading, which is checked by its range instead. */
function wanted(a: Action, lamp: string, t: number): boolean | null {
  if (!lampsOf(a).includes(lamp)) return false;
  switch (a.do) {
    case "on": return true;
    case "blink": { const run = (a.on + a.off) * (a.times ?? 1); if (a.times && a.rest === undefined && t >= run) return false; const u = t % cycle(a); return u < run && u % (a.on + a.off) < a.on; }
    case "chase": { let u = t % cycle(a); for (const s of a.steps) { if (u < s.ms) return s.lamps.includes(lamp); u -= s.ms; } return false; }
    case "fade": return null;
    default: return false;
  }
}

/** Runs the sketch on the student's own circuit, pressing its buttons, and compares every LED with the plan. Null means it did what was asked. */
export function prove(doc: ProjectDoc, rig: Rig, plan: Plan, code: string): string | null {
  if (plan.gadget) return proveGadget(plan.gadget, rig, code, (c) => new Simulation(withCode(doc, c)));
  const sim = new Simulation(withCode(doc, code));
  const broken = () => sim.error && `line ${sim.error.line}: ${sim.error.message}`;
  if (broken()) return broken();
  const acts = plan.tasks.flatMap((t) => [t.act, ...(t.otherwise ? [t.otherwise] : [])]);
  const long = Math.max(700, ...acts.map((a) => cycle(a) * 2.2 + 300));
  const buttons = [...new Set(plan.tasks.flatMap((t) => [t.button, t.act.do === "report" ? t.act.button : undefined]).filter((b) => b !== undefined))];
  const stages: { hold?: string; ms: number }[] = [{ ms: buttons.length ? Math.min(long, 3000) : long }];
  for (const b of buttons) {
    const tapped = plan.tasks.some((t) => t.button === b && (t.when === "toggle" || runsOnce(t.act)));
    stages.push(...(tapped ? [{ hold: b, ms: 100 }, { ms: long }, { hold: b, ms: 100 }, { ms: long }] : [{ hold: b, ms: long }, { ms: Math.min(long, 1500) }]));
  }
  const running = new Set<number>(), pressedAt = new Map<string, number>(), presses = new Map<string, number>();
  const peaks = new Map<string, number[]>();
  let serial = "", at = 0;
  for (const stage of stages) {
    const start = at;
    if (stage.hold) {
      sim.interact(stage.hold, { pressed: true });
      pressedAt.set(stage.hold, at); presses.set(stage.hold, (presses.get(stage.hold) ?? 0) + 1);
      plan.tasks.forEach((t, i) => { if (t.when === "toggle" && t.button === stage.hold && !running.delete(i)) running.add(i); });
    }
    const want = (lamp: string, t: number): boolean | null => {
      let on: boolean | null = false;
      for (const [i, task] of plan.tasks.entries()) {
        const pressed = task.button !== undefined && pressedAt.has(task.button);
        const w = task.when === "hold" && runsOnce(task.act) ? pressed && wanted(task.act, lamp, t - pressedAt.get(task.button!)!)
          : task.when === "always" || (task.when === "hold" ? stage.hold === task.button : running.has(i)) ? wanted(task.act, lamp, t)
          : task.otherwise ? wanted(task.otherwise, lamp, t) : false;
        if (w !== false) on = w;
      }
      return on;
    };
    while (at < start + stage.ms) {
      sim.advance(STEP); at += STEP;
      serial += sim.takeSerial();
      if (broken()) return broken();
      if (sim.halted) return "it put the circuit in danger";
      if (at - start < 70) continue; // just after a change, either answer is fair
      const { leds } = sim.snapshot(), slack = 50 + at * 0.002;
      for (const l of rig.lamps) {
        const bright = leds[l.id]?.brightness ?? 0, w = want(l.id, at);
        if (w === null) { (peaks.get(l.id) ?? peaks.set(l.id, []).get(l.id)!).push(bright); continue; }
        if (bright > LIT !== w && want(l.id, Math.max(0, at - slack)) === w && want(l.id, at + slack) === w) return `the ${l.color} LED was ${w ? "off" : "on"} at ${(at / 1000).toFixed(1)} s`;
      }
    }
    if (stage.hold) sim.interact(stage.hold, { pressed: false });
  }
  const most = peaks.size ? fullOn(rig, [...peaks.keys()], (c) => new Simulation(withCode(doc, c))) : new Map<string, number>();
  for (const [id, seen] of peaks) if (Math.max(...seen) < 0.5 * most.get(id)! || Math.min(...seen) > 0.35 * most.get(id)! || new Set(seen.map((b) => b.toFixed(2))).size < 8) return `the ${rig.lamps.find((l) => l.id === id)!.color} LED didn't fade smoothly`;
  for (const t of plan.tasks) {
    const count = (s: string) => serial.split("\n").filter((l) => l.trim() === s).length;
    if (t.act.do === "print") { const n = t.act.every ? Math.floor(at / t.act.every) : t.button ? presses.get(t.button)! : 1; if (Math.abs(count(t.act.text.trim()) - n) > (t.act.every ? 1 : 0)) return "it didn't print the right number of times"; }
    if (t.act.do === "report" && (count("pressed") !== presses.get(t.act.button) || count("released") !== presses.get(t.act.button))) return "it missed a button press";
  }
  return sim.snapshot().findings.some((f) => f.severity === "danger") ? "it put the circuit in danger" : null;
}

export interface Seen { error?: { line: number; message: string }; lamps: Map<string, string>; held: Map<string, string>; serial: string[]; /** What buzzers, RGB LEDs and displays did, one sentence each. */ others: string[]; seconds: number; /** What the board noticed while it ran. */ findings: Finding[] }
/** Watches a sketch run, then again with the buttons held, and puts what each LED did into words. */
export function watch(doc: ProjectDoc, rig: Rig, span: (ms: number) => string, ms = 6000): Seen {
  const run = (hold: boolean) => {
    const sim = new Simulation(doc), tracks = new Map(rig.lamps.map((l) => [l.id, [] as number[]]));
    const heard = new Set<string>(), lit = new Set<string>(), digits = new Map<string, number[]>(), showing = new Map<string, number>(), arms = new Map<string, number[]>(), spins = new Map<string, number[]>();
    if (hold) for (const b of rig.buttons) sim.interact(b.id, { pressed: true });
    for (let t = 0; t < ms && !sim.halted; t += STEP) { sim.advance(STEP); 
      const { leds, sounds, live } = sim.snapshot();
      for (const x of rig.servos) if (t >= 500) arms.set(x.id, [...(arms.get(x.id) ?? []), Math.round(live[x.id]?.angle ?? 90)]);
      for (const x of rig.motors) spins.set(x.id, [...(spins.get(x.id) ?? []), live[x.id]?.speed ?? 0]);
      for (const [id, track] of tracks) track.push(leds[id]?.brightness ?? 0);
      for (const id in sounds) heard.add(id);
      for (const c of rig.rgbs) if (["red", "green", "blue"].some((n) => leds[`${c.id}.${n}`]?.brightness > LIT)) lit.add(c.id);
      for (const d of rig.digits) {
        const n = DIGITS.indexOf([..."abcdefg"].filter((x) => leds[`${d.id}.${x}`]?.brightness > LIT).join("")), seen = digits.get(d.id) ?? [];
        // Half way through a change the old and new bars overlap, so a digit has to hold for two looks to count.
        if (n >= 0 && showing.get(d.id) === n && seen.at(-1) !== n) digits.set(d.id, [...seen, n]);
        showing.set(d.id, n);
      }
    }
    const others = [
      ...rig.screens.map((x) => {
        const v = sim.snapshot().screens[x.id], name = x.kind === "oled" ? "OLED screen" : "LCD", rows = v?.kind === "lcd" && v.contrast > 0.3 ? lcdText(v).split("\n").map((r) => r.trim()).filter(Boolean) : [];
        return v?.kind === "oled" ? `The ${name} ${v.on && v.bits.some(Boolean) ? "shows a picture or text" : "stays blank"}.` : `The ${name} ${rows.length && !rows[0].startsWith("█") ? `shows ${rows.map((r) => `"${r}"`).join(" and below it ")}` : "never gets anything to show"}.`;
      }),
      ...[...arms.values()].map((a) => { const [low, high] = [Math.min(...a), Math.max(...a)]; return high - low < 4 ? `The servo sits at ${a.at(-1)} degrees.` : `The servo moves between ${low} and ${high} degrees.`; }),
      ...[...spins.values()].map((v) => { const run = v.filter((x) => Math.abs(x) > 0.05).length; return `The motor ${!run ? "stays still" : run > v.length * 0.8 ? (v.at(-1)! < 0 ? "spins backwards" : "spins") : "starts and stops"}.`; }),
      ...(heard.size ? [`The buzzer sounds${hold ? " while you hold the button" : ""}.`] : []), ...(lit.size ? ["The RGB LED lights up."] : []),
      ...[...digits.values()].map((n) => `The display shows ${n.length > 1 ? `${n.slice(0, 5).join(", ")}${n.length > 5 ? " and so on" : ""}` : n[0]}.`),
    ];
    return { sim, tracks, others, lamps: new Map([...tracks].map(([id, track]) => [id, inWords(track, span)])) };
  };
  const plain = run(false);
  const out: Seen = { ...(plain.sim.error && { error: plain.sim.error }), lamps: plain.lamps, held: new Map(), serial: [...new Set(plain.sim.takeSerial().split("\n").map((l) => l.trim()).filter(Boolean))], others: plain.others, seconds: ms / 1000, findings: plain.sim.snapshot().findings };
  if (!out.error && rig.buttons.length) {
    const held = run(true);
    for (const [id, words] of held.lamps) if (words !== out.lamps.get(id)) out.held.set(id, words);
    if (!out.others.length) out.others = held.others;
  }
  return out;
}
function inWords(track: number[], span: (ms: number) => string): string {
  if (track.every((b) => b <= LIT)) return "stays off";
  const levels = new Set(track.map((b) => b.toFixed(1)));
  if (levels.size > 5) return "fades up and down";
  if (track.slice(1).every((b) => b > LIT)) return "stays on";
  // Whole stretches only: the first may have started early and the last is cut short.
  const runs: { on: boolean; n: number }[] = [];
  for (const b of track) { const on = b > LIT, r = runs.at(-1); if (r?.on === on) r.n++; else runs.push({ on, n: 1 }); }
  const whole = runs.slice(0, -1), pick = (on: boolean) => { const all = whole.filter((r) => r.on === on && r.n > 1).map((r) => r.n * STEP); return all.length && Math.max(...all) - Math.min(...all) <= 40 ? Math.round(all[0] / 50) * 50 : null; };
  const on = pick(true), off = pick(false);
  return on && off ? `blinks: on for ${span(on)}, off for ${span(off)}` : "turns on and off";
}
