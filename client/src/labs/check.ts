import type { ProjectDoc } from "@protolab/shared";
import { readRig } from "../circuit/hardware";
import { checkCircuit } from "../circuit/rules";
import { Simulation } from "../runtime/simulation";
import { jobOf, sentence, type Idea } from "../planner/ideas";
import { proveGadget } from "../ta/chat/gadgets";
import type { Job } from "../ta/chat/plan";
import { hasBoard } from "./boards";
import { stepsOf, type Goal } from "./labs";
import { LIT_A, need, resting } from "./wiring";

/** `saw` tells the student what happened when it isn't right yet. */
export interface Result { ok: boolean; saw?: string; /** The code stopped or never settled, so this says nothing about what it does. */ unsure?: boolean }
const yes: Result = { ok: true }, no = (saw?: string): Result => ({ ok: false, ...(saw && { saw }) });
const LIT = 0.02, STEP = 10;
/** Real time a check may take. Code can be written that gives the simulator endless work. */
const PATIENCE_MS = 4000, LESS_PATIENCE_MS = 1500;
let patience = PATIENCE_MS;
class TooSlow extends Error {}
class Broken extends Error {}

/** Runs the student's project out of sight and watches it. */
class Watch {
  private readonly sim: Simulation;
  private readonly until = performance.now() + patience;
  readonly leds: string[];
  private text = "";
  constructor(doc: ProjectDoc) { this.sim = new Simulation(doc); this.leds = doc.parts.filter((p) => p.type === "led").map((p) => p.id); }
  /** Runs for this long, calling `see` every 10 ms. */
  go(ms: number, see: () => void = () => {}) {
    for (let t = 0; t < ms; t += STEP) {
      this.sim.advance(STEP); see();
      if (this.sim.error) throw new Broken(`Your code stopped at line ${this.sim.error.line}. The message under the code says why.`);
      if (this.sim.halted) throw new Broken("The simulation paused to protect your circuit. The Lab TA tab explains why.");
      if (performance.now() > this.until) throw new TooSlow();
    }
  }
  /** Whether the code switches an LED's pin so fast that it only looks a little dim. Eyes, and `glow`, see a steady light. */
  flickers(doc: ProjectDoc): boolean {
    const rig = readRig(doc), rec = this.sim.record();
    rec.take(true); this.go(100);
    return Object.entries(rec.take(true).pins).some(([name, entries]) => rig.lamps.some((l) => l.pin === rig.board.numberOf(name)) && entries.filter((e) => e.k === "level").length > 20);
  }
  act(id: string, act: Record<string, number | boolean>) { this.sim.interact(id, act); }
  glow(id: string) { return this.sim.snapshot().leds[id]?.brightness ?? 0; }
  get lit() { const { leds } = this.sim.snapshot(); return this.leds.some((id) => (leds[id]?.brightness ?? 0) > LIT); }
  get sound() { return Object.keys(this.sim.snapshot().sounds).length > 0; }
  /** The last whole number or decimal printed since the last call. */
  said(): number | null { this.text = this.sim.takeSerial(); const lines = this.text.split(/\r?\n/).slice(0, -1); for (const l of lines.reverse()) { const m = /-?\d+(\.\d+)?/.exec(l); if (m) return Number(m[0]); } return null; }
}
const CODE_PIN = "Check that the pin in your code is the one your wire is in.";

const UNWIRED = "The LED isn't on a pin that code can switch yet, so nothing in the code can reach it.", onPin = (doc: ProjectDoc) => readRig(doc).lamps.length > 0;

function blinking(w: Watch): { ons: number; offs: number; every: number } {
  const seen = new Map(w.leds.map((id) => [id, { was: w.glow(id) > LIT, ons: [] as number[], offs: 0 }])); let t = 0;
  const enough = () => [...seen.values()].some((s) => s.ons.length > 5);
  while (t < 9000 && !enough()) w.go(STEP, () => { t += STEP; for (const [id, s] of seen) { const now = w.glow(id) > LIT; if (now && !s.was) s.ons.push(t); if (!now && s.was) s.offs++; s.was = now; } });
  const best = [...seen.values()].sort((a, b) => b.ons.length - a.ons.length)[0];
  return best ? { ons: best.ons.length, offs: best.offs, every: best.ons.length > 1 ? (best.ons.at(-1)! - best.ons[0]) / (best.ons.length - 1) : Infinity } : { ons: 0, offs: 0, every: Infinity };
}
const climbs = (v: number[], by: number) => v.every((x, i) => !i || x - v[i - 1] > by) || v.every((x, i) => !i || v[i - 1] - x > by);

/** Runs the student's own program for a plan, moves the sensor to both ends, and watches what happens. */
function carriesOut(idea: Idea, doc: ProjectDoc): Result {
  const rig = readRig(doc), job = jobOf(idea, rig), until = performance.now() + patience;
  if (!job) return no("Not everything is wired yet, so there's nothing for the code to control.");
  if (checkCircuit(doc).some((f) => f.severity === "danger")) return no("Something in this circuit isn't safe yet. The Lab TA tab explains what.");
  const wrong = proveGadget({ ...job, wide: true } as Job, rig, doc.files[0].content, (code) => {
    const sim = new Simulation({ ...doc, files: [{ ...doc.files[0], content: code }] }), run = sim.advance.bind(sim);
    sim.advance = (ms) => {
      for (let left = ms; left > 0; left -= 50) {
        run(Math.min(50, left));
        if (sim.error) throw new Broken(`Your code stopped at line ${sim.error.line}. The message under the code says why.`);
        if (sim.halted) throw new Broken("The simulation paused to protect your circuit. The Lab TA tab explains why.");
        if (performance.now() > until) throw new TooSlow();
      }
    };
    return sim;
  });
  if (!wrong) return yes;
  const line = /^line (\d+)/.exec(wrong)?.[1]; if (line) return { ...no(`Your code stopped at line ${line}. The message under the code says why.`), unsure: true };
  return no(idea.does === "screen" ? `I changed the sensor's reading, but the screen didn't follow it. ${CODE_PIN}` : idea.notice === "knob" ? `I turned the knob, but ${wrong}. ${CODE_PIN}` : `I tried the sensor both ways, and it doesn't do this yet: "${sentence(idea)}" It should also stop again afterwards. ${CODE_PIN}`);
}

function behaves(goal: Extract<Goal, { run: string }>, doc: ProjectDoc): Result {
  if (goal.run === "plan") return carriesOut(goal.idea, doc);
  const { run } = goal;
  const part = (type: string) => doc.parts.filter((p) => p.type === type).map((p) => p.id);
  switch (run) {
    case "lit": case "dimmer": {
      const amps = resting(doc);
      if (checkCircuit(doc).some((f) => f.severity === "danger")) return no("Something in this circuit isn't safe yet. The Lab TA tab explains what.");
      if (amps < LIT_A) return no(run === "dimmer" ? "Now the LED is too dim to see. Try 1k." : "The board is on, but no current is flowing through the LED.");
      return run === "lit" || amps < 0.0045 ? yes : no("The LED is as bright as before.");
    }
    case "turnsOn": { if (!onPin(doc)) return no(UNWIRED); const w = new Watch(doc); let lit = false; for (let t = 0; t < 2000 && !lit; t += STEP) w.go(STEP, () => { lit ||= w.lit; }); return lit ? yes : no(`The code ran, but the LED never came on. ${CODE_PIN}`); }
    case "blinks": case "blinksFast": {
      if (!onPin(doc)) return no(UNWIRED);
      const tooFast = "It's blinking too fast to see. Is there a wait after switching on and another after switching off?";
      // Looked for first, and by the pin, so that every computer gives the same answer however fast it is.
      const first = new Watch(doc); first.go(200); if (first.flickers(doc)) return { ...no(tooFast), unsure: true };
      const w = new Watch(doc), b = blinking(w);
      if (!b.ons) return no(`The LED never came on. ${CODE_PIN}`);
      if (!b.offs && b.ons && w.flickers(doc)) return { ...no(tooFast), unsure: true };
      if (!b.offs) return no("The LED came on, but it never went off.");
      if (b.ons < 2) return no("It blinked once and then stopped. Put the steps where they repeat.");
      if (b.every < 60) return no(tooFast);
      return run === "blinks" || b.every <= 510 ? yes : no(`It blinks once every ${(b.every / 1000).toFixed(1)} seconds. Aim for half a second or less.`);
    }
    case "pressLights": case "pressDarkens": {
      const w = new Watch(doc), up = run === "pressDarkens"; let why = "I couldn't find a button to press.";
      for (const id of part("pushbutton")) {
        const at = (pressed: boolean) => { w.act(id, { pressed }); w.go(400); return w.lit; };
        const seen = [at(false), at(true), at(false), at(true), at(false)];
        if (seen.every((x, i) => x === (i % 2 === 0 ? up : !up))) return yes;
        why = seen.every((x) => x === seen[0]) ? `Pressing the button made no difference. The LED stayed ${seen[0] ? "on" : "off"}.`
          : seen.every((x, i) => x === (i % 2 === 0 ? !up : up)) ? (up ? "The LED still comes on when you press. This time it should go off." : "It works the wrong way round. The LED goes off when you press.") : "The LED changes, but it doesn't follow the button every time.";
      }
      return no(why);
    }
    case "readsKnob": case "knobDims": {
      const [knob] = part("potentiometer"); if (!knob) return no("I couldn't find a knob to turn.");
      const w = new Watch(doc), read: (number | null)[] = [], glow: number[][] = w.leds.map(() => []);
      for (const turn of [0.1, 0.5, 0.95]) { w.act(knob, { turn }); w.go(700); w.said(); let sums = w.leds.map(() => 0), n = 0; w.go(500, () => { n++; sums = sums.map((s, i) => s + w.glow(w.leds[i])); }); read.push(w.said()); sums.forEach((s, i) => glow[i].push(s / n)); }
      if (run === "readsKnob") return read.some((x) => x === null) ? no("I didn't see any numbers in the Serial monitor.") : climbs(read as number[], Math.abs(read[2]! - read[0]!) / 10 || 1e-9) ? yes : no("Numbers are printing, but they don't change when the knob turns.");
      if (glow.some((g) => climbs(g, 0.02))) return yes;
      return no(glow.every((g) => Math.max(...g) < LIT) ? `The LED stays dark however far the knob turns. ${CODE_PIN}` : glow.some((g) => g[2] - g[0] > 0.05 || g[0] - g[2] > 0.05) ? "The LED changes, but not smoothly. It should have many levels in between." : "Turning the knob doesn't change the brightness.");
    }
    default: {
      const [id] = part("hc-sr04"); if (!id) return no("I couldn't find a distance sensor.");
      const w = new Watch(doc);
      if (run === "readsDistance") {
        const read = [20, 60, 120].map((cm) => { w.act(id, { cm }); w.go(700); w.said(); w.go(600); return w.said(); });
        return read.some((x) => x === null) ? no("I didn't see any numbers in the Serial monitor.") : climbs(read as number[], 0.01) ? yes : no(`The numbers don't follow the distance. ${CODE_PIN}`);
      }
      const beeps = (cm: number) => { w.act(id, { cm }); w.go(900); let n = 0, on = 0, was = w.sound, all = 0; w.go(3000, () => { all++; const s = w.sound; if (s) on++; if (s && !was) n++; was = s; }); return { n: on === all ? Infinity : n, on }; };
      const far = beeps(250), near = beeps(20);
      if (!near.on) return no(far.on ? "It works the wrong way round. It sounds when things are far away." : `The buzzer stayed silent, even at 20 cm. ${CODE_PIN}`);
      if (far.on) return no("The buzzer sounds even when nothing is near.");
      if (run === "beepsNear") return yes;
      const mid = beeps(80);
      if (mid.n === Infinity) return no("It's one long note. Stop the buzzer after a moment, then wait before the next beep.");
      return near.n > mid.n * 1.3 && mid.n > 0 ? yes : no(near.n < mid.n ? "It gets slower as things get closer. Turn that around." : "It beeps, but just as fast at 80 cm as at 20 cm.");
    }
  }
}

/** Whether one step is done. */
export function checkGoal(goal: Goal, doc: ProjectDoc): Result {
  if (!hasBoard(doc)) return no();
  if ("on" in goal) return need(goal, doc) ? no() : yes;
  try { return behaves(goal, doc); }
  catch (e) {
    if (e instanceof Broken) return { ...no(e.message), unsure: true };
    if (e instanceof TooSlow) return { ...no("Your code keeps the board so busy that I couldn't check it. Add a short wait to the loop."), unsure: true };
    throw e;
  }
}
/** Whether the code file has no instructions left in it. */
export const isBlank = (code: string, language: string) =>
  !(language === "python" ? code.replace(/#.*/g, "") : code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").replace(/void\s+(setup|loop)\s*\(\s*\)\s*\{\s*\}/g, "")).trim();

/**
 * Every step that holds right now. Wiring is read off the bench. Steps that need Run hold up to the furthest one the program really does,
 * since a later step may undo an earlier one, and only while all the wiring before them holds. With nothing running, they stay as they were.
 */
export function checkLab(doc: ProjectDoc, running: boolean): { done: string[]; saw?: { step: string; text: string } } {
  const steps = stepsOf(doc), ticked = new Set(doc.lab?.done), wired = new Set(steps.filter((s) => "on" in s.goal && checkGoal(s.goal, doc).ok).map((s) => s.id));
  const runs = steps.filter((s) => "run" in s.goal), done = (held: string[]) => steps.filter((s) => wired.has(s.id) || held.includes(s.id)).map((s) => s.id);
  // Whoever finished is free to change the code. The lab even asks for it.
  if (steps.length && (doc.lab?.finished || steps.every((s) => ticked.has(s.id)))) return { done: done(runs.map((s) => s.id)) };
  const gap = steps.findIndex((s) => "on" in s.goal && !wired.has(s.id)), able = gap < 0 ? runs : runs.filter((s) => steps.indexOf(s) < gap);
  const { content, language } = doc.files[0], blank = steps.some((s) => s.code) && isBlank(content, language), before = blank ? [] : able.filter((s) => ticked.has(s.id));
  if (!running || !able.length) return { done: done(before.map((s) => s.id)) };
  let far = able.length - 1, unsure = -1, saw: { step: string; text: string } | undefined;
  try {
    for (; far >= 0; far--) {
      const s = able[far], r = checkGoal(s.goal, doc);
      if (r.ok) break;
      saw = r.saw ? { step: s.id, text: r.saw } : undefined;
      if (r.unsure) { patience = LESS_PATIENCE_MS; if (before.includes(s)) unsure = Math.max(unsure, far); }
    }
  } finally { patience = PATIENCE_MS; }
  if (unsure > far) { far = unsure; if (saw && able[far + 1]) saw = { ...saw, step: able[far + 1].id }; }
  return { done: done(able.slice(0, far + 1).map((s) => s.id)), ...(saw && { saw }) };
}
