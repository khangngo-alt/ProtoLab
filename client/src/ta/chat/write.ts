import type { Board } from "../../parts/types";
import type { Button, Lamp, Rig } from "../../circuit/hardware";
import { writeProgram } from "./piWriter";
import { lampsOf, runsOnce, type Action, type Plan, type Task } from "./plan";

export interface Sketch { code: string; /** One plain sentence per idea in the code. */ explain: string[] }

/** "0.5 seconds", "1 second", "200 ms" */
export const span = (ms: number) => (ms < 500 ? `${ms} ms` : ms === 500 ? "half a second" : `${+(ms / 1000).toFixed(2)} second${ms === 1000 ? "" : "s"}`);
export const andList = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
/** "red LED", with the pin added when two share a colour. */
export function lampName(lamps: { id: string; color: string; pin?: number; at?: string }[], id: string): string {
  const l = lamps.find((x) => x.id === id)!, twin = lamps.filter((x) => x.color === l.color).length > 1;
  return `${l.color} LED${twin ? (l.pin === undefined ? " that isn't wired yet" : ` on pin ${l.at ?? pinText(l.pin)}`) : ""}`;
}
/** The pin as its board calls it: 9, A0, GP15 or GPIO15. */
export const pinText = (n: number, board?: Board) => (board && board.chip !== "avr" ? board.nameOf(n) : n > 13 ? `A${n - 14}` : String(n));
/** The pin as C++ code for its board names it: 9, A0, or just 15 for GPIO15. */
export const codePin = (n: number, board: Board) => (board.chip === "esp32" ? String(n) : pinText(n, board));
/** Opens the line to the Serial monitor. An ESP32 already talks at 115200 while it starts, so its sketches use that too. */
export const serialBegin = (board: Board) => `Serial.begin(${board.chip === "esp32" ? 115200 : 9600});`;

/** Plain-language summary, such as "blinks the red LED". */
export function describe(a: Action, rig: { lamps: { id: string; color: string; pin?: number }[] }): string {
  const the = (ids: string[]) => (ids.length > 2 && ids.length === rig.lamps.length ? "every LED" : `the ${andList(ids.map((id) => lampName(rig.lamps, id)))}`);
  switch (a.do) {
    case "on": return `turns on ${the(a.lamps)}`;
    case "off": return `keeps ${the(a.lamps)} off`;
    case "fade": return `fades ${the(a.lamps)} up and down, ${span(a.ms)} each way`;
    case "print": return a.every ? `prints "${a.text}" every ${span(a.every).replace(/^1 /, "")}` : `prints "${a.text}"`;
    case "report": return "prints a line each time the button is pressed or released";
    case "chase": return a.traffic ? "runs a traffic light: green, yellow, red, repeat" : `lights ${andList(a.steps.map((s) => `${the(s.lamps)} for ${span(s.ms)}`))}, in that order${a.rest ? `, then rests for ${span(a.rest)}` : ", and repeats"}`;
    case "blink": {
      if (a.times === 1) return `turns on ${the(a.lamps)} for ${span(a.on)}${a.rest ? `, then rests for ${span(a.rest)}` : ", then turns it off"}`;
      const each = a.on === a.off ? `on for ${span(a.on)}, off for ${span(a.off)}` : `on for ${span(a.on)} and off for ${span(a.off)}`;
      return `blinks ${the(a.lamps)}${a.times ? ` ${a.times === 2 ? "twice" : `${a.times} times`}` : ""} (${each})${a.rest ? `, then waits ${span(a.rest)}` : a.times ? ", then stops" : ""}`;
    }
  }
}
export function describePlan(plan: Plan, rig: { lamps: { id: string; color: string; pin?: number }[] }): string {
  return plan.tasks.map((t) => {
    const it = describe(t.act, rig);
    if (t.when === "toggle" && t.act.do === "on") return `${it.replace("turns on", "switches")} on and off, once for each press of the button`;
    if (t.when === "toggle") return `starts and stops with each press of the button: it ${it}`;
    if (t.when === "hold") return `${it}${runsOnce(t.act) ? "," : ""} ${runsOnce(t.act) || t.act.do === "print" ? "each time you press the button" : "while you hold the button"}${t.otherwise ? `, and ${describe(t.otherwise, rig)} the rest of the time` : ""}`;
    return it;
  }).join(". It also ");
}

/** Writes the plan as a sketch a beginner can read. One steady job uses delay(); anything that must share time uses millis(). */
export function write(plan: Plan, rig: Rig): Sketch {
  if (rig.board.language === "python") return writeProgram(plan, rig);
  const pin = (n: number) => codePin(n, rig.board);
  const explain: string[] = [], consts: string[] = [], state: string[] = [], setup: string[] = [], helpers = new Map<string, string>();
  const used = [...new Set(plan.tasks.flatMap((t) => [...lampsOf(t.act), ...lampsOf(t.otherwise)]))].map((id) => rig.lamps.find((l) => l.id === id)!);
  const buttons = [...new Set(plan.tasks.flatMap((t) => [t.button, ...[t.act, t.otherwise].map((a) => (a?.do === "report" ? a.button : undefined))]).filter((b) => b !== undefined))].map((id) => rig.buttons.find((b) => b.id === id)!);
  const names = new Map<string, string>();
  const name = (base: string) => { let n = base, i = 2; while ([...names.values()].includes(n)) n = `${base}_${i++}`; return n; };
  for (const l of used) { const n = name(`${l.color.toUpperCase()}_LED`); names.set(l.id, n); consts.push(`const int ${n} = ${pin(l.pin)};`); setup.push(`pinMode(${n}, OUTPUT);`); }
  for (const b of buttons) { const n = name("BUTTON"); names.set(b.id, n); consts.push(`const int ${n} = ${pin(b.pin)};`); setup.push(b.mode === "input_pullup" ? `pinMode(${n}, INPUT_PULLUP);  // reads ${b.pressed ? "LOW" : "HIGH"} until pressed` : `pinMode(${n}, INPUT);`); }
  if (used.length) explain.push(`The top lines give each pin a name, so the rest of the code can say ${names.get(used[0].id)} instead of ${pin(used[0].pin)}.`, "pinMode(..., OUTPUT) tells the board that the code will switch that pin.");
  const flipped = used.filter((l) => !l.on);
  if (flipped.length) explain.push(`${andList(flipped.map((l) => names.get(l.id)!))} is wired from the + side, so LOW lights it and HIGH turns it off.`);
  if (plan.tasks.some((t) => [t.act, t.otherwise].some((a) => a?.do === "print" || a?.do === "report"))) { setup.push(serialBegin(rig.board)); explain.push("Serial.begin() opens the line to the Serial monitor, where printed text shows up."); }

  const lampOf = (id: string): Lamp => rig.lamps.find((l) => l.id === id)!;
  const set = (id: string, on: boolean) => `digitalWrite(${names.get(id)}, ${on === !!lampOf(id).on ? "HIGH" : "LOW"});`;
  const setIf = (id: string, cond: string) => `digitalWrite(${names.get(id)}, ${cond} ? ${lampOf(id).on ? "HIGH : LOW" : "LOW : HIGH"});`;
  const level = (id: string, v: string) => `analogWrite(${names.get(id)}, ${lampOf(id).on ? v : `255 - ${v}`});`;
  // LEDs lit by LOW would flash on for a moment as the sketch starts.
  for (const l of flipped) setup.push(set(l.id, false));
  const isDown = (b: Button) => `digitalRead(${names.get(b.id)}) == ${b.pressed ? "HIGH" : "LOW"}`;
  const pad = (lines: string[]) => lines.map((l) => (l ? `  ${l}` : l));

  const blinkLoop = (a: Extract<Action, { do: "blink" }>): string[] => {
    const once = [...a.lamps.map((id) => set(id, true)), `delay(${a.on});`, ...a.lamps.map((id) => set(id, false)), `delay(${a.off});`];
    return [...(a.times && a.times > 1 ? [`for (int i = 0; i < ${a.times}; i++) {`, ...pad(once), "}"] : once), ...(a.rest ? [`delay(${a.rest});`] : [])];
  };
  const loop: string[] = [];
  const [only] = plan.tasks;

  if (plan.tasks.length === 1 && only.when === "always" && only.act.do !== "report") {
    const a = only.act;
    if (a.do === "on" || a.do === "off") { setup.push(...a.lamps.map((id) => set(id, a.do === "on"))); loop.push("// Nothing to repeat: the pins stay as setup() left them."); explain.push("setup() runs once. The pins stay how it leaves them, so loop() has nothing to do."); }
    else if (a.do === "print") { const line = `Serial.println(${JSON.stringify(a.text)});`; if (a.every) { loop.push(line, `delay(${a.every});`); explain.push("loop() repeats forever: print the text, then wait."); } else { setup.push(line); loop.push("// Nothing to repeat."); explain.push("setup() runs once, so the text is printed once."); } }
    else if (a.do === "blink") {
      if (runsOnce(a)) { setup.push(...blinkLoop(a)); loop.push("// Done. Press Run to see it again."); explain.push("The blinking is in setup(), which runs once, so it stops when it's finished."); }
      else { loop.push(...blinkLoop(a)); explain.push("loop() repeats forever: LED on, wait, LED off, wait. delay() counts in milliseconds, so 1000 is one second."); }
      if (a.times && a.times > 1) explain.push(`The for line counts, repeating the lines inside it ${a.times} times.`);
    } else if (a.do === "fade") {
      const wait = Math.max(1, Math.round(a.ms / 52));
      const ramp = (head: string) => [`for (${head}) {`, ...pad([...a.lamps.map((id) => level(id, "level")), `delay(${wait});`]), "}"];
      loop.push(...ramp("int level = 0; level <= 255; level += 5"), ...ramp("int level = 255; level >= 0; level -= 5"));
      explain.push("analogWrite sets brightness from 0 (dark) to 255 (full). The first loop counts up and the second counts back down.");
    } else if (a.do === "chase") {
      const all = lampsOf(a);
      a.steps.forEach((s) => loop.push(...all.filter((id) => !s.lamps.includes(id)).map((id) => set(id, false)), ...s.lamps.map((id) => set(id, true)), `delay(${s.ms});`, ""));
      if (a.rest) loop.push(...all.map((id) => set(id, false)), `delay(${a.rest});`); else loop.pop();
      explain.push("Each block turns one light on and the others off, then waits. loop() starts over after the last block.");
    }
  } else if (plan.tasks.length === 1 && only.when === "hold" && runsOnce(only.act)) {
    const b = buttons[0];
    loop.push(`if (${isDown(b)}) {`, ...pad(blinkLoop(only.act as Extract<Action, { do: "blink" }>)), "}");
    if (only.otherwise) throw new Error("not supported");
    explain.push(`${b.pressed ? "HIGH" : "LOW"} means the button is pressed. Each press runs the blinks once.`);
  } else {
    timed(plan.tasks);
  }

  function timed(tasks: Task[]) {
    const helper = (key: "blinkOn" | "burstOn" | "fadeLevel") => {
      if (key === "burstOn") helper("blinkOn");
      helpers.set(key, {
        blinkOn: "// True during the \"on\" part of each blink.\nbool blinkOn(unsigned long onMs, unsigned long offMs) {\n  return millis() % (onMs + offMs) < onMs;\n}",
        burstOn: "// Blinks for burstMs, then stays dark for restMs.\nbool burstOn(unsigned long onMs, unsigned long offMs, unsigned long burstMs, unsigned long restMs) {\n  unsigned long t = millis() % (burstMs + restMs);\n  return t < burstMs && t % (onMs + offMs) < onMs;\n}",
        fadeLevel: "// Climbs from 0 to 255 in ms milliseconds, then back down.\nint fadeLevel(unsigned long ms) {\n  unsigned long t = millis() % (2 * ms);\n  if (t < ms) return t * 255 / ms;\n  return (2 * ms - t) * 255 / ms;\n}",
      }[key]);
    };
    let clock = false;
    const act = (a: Action, i: number): string[] => {
      switch (a.do) {
        case "on": case "off": return a.lamps.map((id) => set(id, a.do === "on"));
        case "blink": {
          clock = true;
          const burst = (a.on + a.off) * (a.times ?? 1);
          if (a.times && a.rest) { helper("burstOn"); return a.lamps.map((id) => setIf(id, `burstOn(${a.on}, ${a.off}, ${burst}, ${a.rest})`)); }
          helper("blinkOn");
          return a.lamps.map((id) => setIf(id, a.times ? `(millis() < ${burst} && blinkOn(${a.on}, ${a.off}))` : `blinkOn(${a.on}, ${a.off})`));
        }
        case "fade": clock = true; helper("fadeLevel"); return a.lamps.map((id) => level(id, `fadeLevel(${a.ms})`));
        case "chase": {
          clock = true;
          const t = `t${i || ""}`, total = a.steps.reduce((n, s) => n + s.ms, a.rest ?? 0);
          let from = 0;
          return [`unsigned long ${t} = millis() % ${total};`, ...a.steps.flatMap((s) => { const lo = from, hi = (from += s.ms); return s.lamps.map((id) => setIf(id, lo ? hi === total ? `(${t} >= ${lo})` : `(${t} >= ${lo} && ${t} < ${hi})` : `(${t} < ${hi})`)); })];
        }
        case "print": case "report": return [];
      }
    };
    const dark = (ids: string[], keep: string[]) => ids.filter((id) => !keep.includes(id)).map((id) => set(id, false));
    const edge = new Set(tasks.filter((t) => t.when === "toggle" || (t.when === "hold" && t.act.do === "print")).map((t) => t.button!));
    for (const t of tasks) if (t.act.do === "report") edge.add(t.act.button);
    const vars = new Map(buttons.map((b, i) => [b.id, i ? `pressed${i + 1}` : "pressed"]));
    for (const b of buttons) {
      const v = vars.get(b.id)!, was = `was${v[0].toUpperCase()}${v.slice(1)}`;
      loop.push(`bool ${v} = ${isDown(b)};`);
      if (edge.has(b.id)) state.push(`bool ${was} = false;`);
    }
    if (buttons.length) explain.push(`${buttons[0].pressed ? "HIGH" : "LOW"} means the button is pressed${buttons[0].mode === "input_pullup" ? ", because INPUT_PULLUP holds the pin HIGH until the button joins it to GND" : ""}.`);
    const after: string[] = [];
    tasks.forEach((t, i) => {
      const v = t.button && vars.get(t.button)!, was = v && `was${v[0].toUpperCase()}${v.slice(1)}`, a = t.act;
      if (a.do === "report") {
        const w = vars.get(a.button)!, ww = `was${w[0].toUpperCase()}${w.slice(1)}`;
        loop.push(`if (${w} && !${ww}) Serial.println("pressed");`, `if (!${w} && ${ww}) Serial.println("released");`);
        explain.push("Comparing the button with how it was last time finds the moment it changes, so each press prints one line.");
      } else if (a.do === "print") {
        const line = `Serial.println(${JSON.stringify(a.text)});`;
        if (t.when !== "always") { loop.push(`if (${v} && !${was}) ${line}`); explain.push("Checking that the button wasn't pressed last time makes it print once per press, not over and over."); }
        else if (a.every) { state.push(`unsigned long lastPrint${i || ""} = 0;`); setup.push(line); loop.push(`if (millis() - lastPrint${i || ""} >= ${a.every}) {`, `  lastPrint${i || ""} += ${a.every};`, `  ${line}`, "}"); }
        else setup.push(line);
      } else if (t.when === "always") loop.push(...act(a, i));
      else {
        const mine = lampsOf(a), theirs = lampsOf(t.otherwise);
        let cond = v!;
        if (t.when === "toggle") {
          cond = `running${i || ""}`;
          state.push(`bool ${cond} = false;`);
          loop.push(`if (${v} && !${was}) ${cond} = !${cond};  // each press flips it`);
          explain.push(`${cond} remembers whether it's switched on. Each new press flips it.`);
        } else explain.push("The if part runs while you hold the button, and the else part runs when you don't.");
        const elseBody = [...(t.otherwise ? act(t.otherwise, i + 20) : []), ...dark(mine, theirs)];
        loop.push(`if (${cond}) {`, ...pad([...act(a, i), ...dark(theirs, mine)]), "} else {", ...pad(elseBody), "}");
      }
    });
    for (const id of edge) { const v = vars.get(id)!; after.push(`was${v[0].toUpperCase()}${v.slice(1)} = ${v};`); }
    loop.push(...after, `delay(10);  // 100 checks a second is plenty${buttons.length ? ", and it hides button bounce" : ""}`);
    if (clock) explain.push("millis() is the board's stopwatch. Using it instead of long delays lets everything keep running at once.");
  }

  const code = [
    "// Written by the Lab TA.", ...consts, ...(state.length ? ["", ...state] : []),
    "", "void setup() {", ...pad(setup), "}", ...[...helpers.values()].flatMap((h) => ["", h]), "", "void loop() {", ...pad(loop), "}", "",
  ].join("\n");
  return { code, explain };
}
/** For a motor behind a transistor, in every language. */
export const VIA_NPN = "The pin only switches the transistor, and the transistor switches the motor. The motor's current comes from its own supply.";
