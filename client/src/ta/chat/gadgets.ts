import { setDial, type DialKind, type Rig } from "../../circuit/hardware";
import type { Part } from "@protolab/shared";
import type { Board } from "../../parts/types";
import { DIGITS } from "../../parts/lights";
import type { LedState } from "../../runtime/simulation";
import { describeMotion, isMotion, motionParts, proveMotion, writeMotion } from "./motion";
import { describeExtra, extraParts, isExtra, proveExtra, writeExtra } from "./extras";
import { describeShow, isShow, proveShow, showParts, writeShow } from "./screens";
import type { ScreenView } from "../../runtime/devices";
import type { Gadget, GadgetKind, Job, Plan } from "./plan";
import type { Bench, Choice, Understood } from "./understand";
import type { Sketch } from "./write";
import { writeProgram } from "./piWriter";
import { howToAdd } from "./wiring";
import { andList, codePin, lampName, pinText, serialBegin, span, write } from "./write";

/** How much red, green and blue make each colour. The eye sees green as brighter, so mixes hold it back. */
export const MIXES: Record<string, [number, number, number]> = {
  red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], purple: [140, 0, 255], violet: [100, 0, 255], magenta: [255, 0, 255], pink: [255, 30, 110],
  orange: [255, 60, 0], yellow: [255, 150, 0], cyan: [0, 255, 255], turquoise: [0, 255, 140], teal: [0, 160, 120], white: [255, 255, 255],
};
/** What each dial measures. */
export const LEVEL: Record<DialKind, string> = { knob: "knob", ldr: "light level", soil: "soil moisture" };
export const PLAIN = ["red", "yellow", "green", "blue"];
export const GADGET_NAME: Record<GadgetKind, string> = { knob: "knob", ldr: "light sensor", soil: "soil sensor", switch: "switch", buzzer: "buzzer", rgb: "RGB LED", digit: "display", servo: "servo", motor: "motor", sonar: "distance sensor", climate: "temperature sensor", motion: "motion sensor", lcd: "LCD screen", oled: "OLED screen", tilt: "tilt sensor", pad: "touch pad", stepper: "stepper motor", remote: "IR receiver" };
const TYPES: Record<string, GadgetKind> = { potentiometer: "knob", ldr: "ldr", soil: "soil", "slide-switch": "switch", "buzzer-active": "buzzer", "buzzer-passive": "buzzer", "rgb-led": "rgb", "seven-segment": "digit", servo: "servo", "dc-motor": "motor", "hc-sr04": "sonar", dht: "climate", pir: "motion", "lcd-i2c": "lcd", "lcd-1602": "lcd", oled: "oled", mpu6050: "tilt", "touch-pad": "pad", stepper: "stepper", "ir-receiver": "remote" };

/** The new kinds of part on the bench, with the ones a pin can reach first. */
export function gadgetsOn(parts: Part[], rig: Rig): { id: string; kind: GadgetKind }[] {
  const wired = (id: string) => [...rig.dials, ...rig.switches, ...rig.buzzers, ...rig.rgbs, ...rig.digits, ...rig.servos, ...rig.motors, ...rig.sonars, ...rig.climates, ...rig.motions, ...rig.screens, ...rig.tilts, ...rig.pads, ...rig.steppers, ...rig.remotes].some((x) => x.id === id);
  return parts.filter((p) => TYPES[p.type]).map((p) => ({ id: p.id, kind: TYPES[p.type] })).sort((a, b) => Number(wired(b.id)) - Number(wired(a.id)));
}

// ---- understanding ----

export const FILLER = new Set(`please can could would you i we want need to the a an my our this that it its make makes let have so and of with using use by from when whenever while if is are be am should will just now for me in on at as based
  s turn turns turning turned gets get becomes goes go value values reading readings position out ta hey ok okay sketch code program write some number numbers then do does up only all time each through via long room outside there
  start starts pin serial monitor plotter terminal screen lets see what color colour set`.split(/\s+/));
export const PRESSING = "(?:press(?:ed|ing|es)?|push(?:ed|ing|es)?|hold(?:ing|s)?|held|click(?:ed)?|tap(?:ped)?)";
type Fail = (kind: "missing" | "unknown", why: string) => Understood;
export const fail: Fail = (kind, why) => ({ kind, why });
export const absent = (kind: GadgetKind): Understood => ({ kind: "missing", why: `I don't see ${howToAdd(kind)}. Then ask me again.`, lacks: kind });
/** The LEDs a request means, or what to say when that isn't clear. */
export function pickLamps(bench: Bench, colors: string[], many: boolean, choice: Choice): string[] | Understood {
  if (!bench.lamps.length) return fail("missing", "I don't see an LED on the bench. Add an LED and a resistor, wire them to a pin and GND, then ask me again.");
  const lost = colors.find((c) => !bench.lamps.some((l) => l.color === c));
  if (lost) return fail("missing", `I don't see a ${lost} LED on the bench. Add an LED and set its colour to ${lost}, or pick one you have.`);
  let pick = colors.length ? bench.lamps.filter((l) => colors.includes(l.color)) : many || bench.lamps.length === 1 ? bench.lamps : bench.lamps.filter((l) => choice.lamps?.includes(l.id));
  if (choice.lamps && pick.some((l) => choice.lamps!.includes(l.id))) pick = pick.filter((l) => choice.lamps!.includes(l.id));
  if (!pick.length || (pick.length > colors.length && colors.length > 0 && !choice.lamps)) return { kind: "ask", what: "lamp", options: (pick.length ? pick : bench.lamps).map((l) => l.id) };
  return pick.map((l) => l.id);
}

/** The soil sensor and what it reads. */
const SOIL = /\b(?:how (?:wet|dry|moist|damp) (?:is )?(?:the |my )?(?:soil|plant|dirt)(?: is)?|(?:soil |plant )?moisture(?: sensor| level| reading)?|soil(?: sensor| level| reading| wetness)?)\b/;
/** Requests about knobs, sensors, buzzers, colours and digits. Null when the text isn't about any of those. */
export function understandGadget(text: string, bench: Bench, last?: Plan, choice: Choice = {}): Understood | null {
  if (/["“”]/.test(text)) return null; // quoted text is for printing
  let s = ` ${text.toLowerCase().replace(/['’]/g, "").replace(/(\d)\s*(ms|s|sec|secs)\b/g, "$1 $2").replace(/[^a-z0-9. ]/g, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim()} `;
  const speed = /^ (?:make it |go |count |beep |a bit |much )*(faster|quicker|slower) $/.exec(s)?.[1];
  if (speed && last?.gadget && !isMotion(last.gadget)) {
    const g = last.gadget, k = speed === "slower" ? 2 : 0.5, scale = (ms: number, least: number) => Math.min(60_000, Math.max(least, Math.round(ms * k)));
    if (g.do === "count") return plan({ ...g, ms: scale(g.ms, 100) });
    if (g.do === "readout") return plan({ ...g, every: scale(g.every, 20) });
    if (g.do === "beep" && g.every) return plan({ ...g, every: scale(g.every, 300) });
    return fail("unknown", "There's no timing to change in that one.");
  }

  // ---- phrases to tokens ----
  const sub = (re: RegExp, to: string | ((...m: string[]) => string)) => { s = s.replace(new RegExp(re.source, "g"), to as string).replace(/\s+/g, " "); };
  const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, zero: 0 };
  sub(/\b(?:7|seven) ?seg(?:ment)?(?: led)?(?: display)?\b/, "@digit"); sub(/\b(?:digit|number) display\b/, "@digit"); sub(/\b(on|with|using) (?:the |my |a )?(?:display|digit)\b/, "$1 @digit");
  sub(/\brgb(?: (?:leds?|lights?|lamp))?\b/, "@rgb");
  sub(SOIL, "@soil");
  sub(/\b(?:knob|potentiometer|pot|dial)s?\b/, "@knob");
  sub(/\b(?:light sensor|ldr|photo ?resistor|photocell|light level|light reading|(?:amount|level) of light|light intensity|room light)\b/, "@ldr");
  sub(/\b(?:buzzer|speaker|piezo)\b/, "@buzzer"); sub(/\b(?:beep|beeps|beeping|buzz|buzzes|alarm|noise|sound|sounds|tone|ring)\b/, "@beep");
  sub(/\b(?:dark|darkness|night|nighttime|dim out)\b/, "@dark"); sub(/\b(?:bright|sunny|daytime|daylight|light out|light again)\b/, "@bright");
  sub(new RegExp(`\\b(?:(?:when|whenever|while|if|as long as|every time|each time) )?(?:(?:i|you|we|the|my|a|is|am|its|on) )*(?:${PRESSING} (?:down )?(?:on )?(?:the |my |a )?button(?: down)?|button (?:is |gets )?(?:being )?(?:${PRESSING}|down)(?: down)?)\\b`), "@press");
  sub(/\b(?:when|whenever|while|if) (?:i )?(?:the |my |a )?(?:slide )?switch (?:is |gets )?(?:turned |flipped |slid )?(?:on|over)\b/, "@switched");
  sub(/\b(?:when|while|if) i (?:flip|slide|turn on) (?:the |my |a )?(?:slide )?switch\b/, "@switched"); sub(/\b(?:with|using) (?:the |my |a )?(?:slide )?switch\b/, "@switched");
  // Not one of ours: leave it to the LED and button phrases.
  const about = (w: string) => s.includes(` ${w} `);
  const counting = /\bcount(?:s|ing|er|down)?\b/.test(s), named = Object.keys(MIXES).filter((c) => new RegExp(`\\b${c}\\b`).test(s));
  const has = (kind: GadgetKind) => bench.gadgets?.some((g) => g.kind === kind) ?? false;
  const colorOnly = has("rgb") && named.length > 0 && !named.some((c) => bench.lamps.some((l) => l.color === c)) && !/@(?!rgb)/.test(s) && !/\b(?:blink|flash|fade|print)/.test(s);
  const showing = has("digit") && /^ (?:please )?(?:show|display) (?:the |a )?(?:number |digit )?\d $/.test(s);
  if (!["@digit", "@rgb", "@knob", "@ldr", "@soil", "@buzzer", "@beep", "@dark", "@bright", "@switched"].some(about) && !counting && !colorOnly && !showing) return null;
  if (/ (?:what|why|how|which|whats) /.test(s)) return null;

  let every: number | undefined, times: number | undefined;
  const ms = (n: string, u: string) => Math.round(Number(n) * (/^m(s|illi)/.test(u) ? 1 : /^min/.test(u) ? 60_000 : 1000));
  sub(/\b(?:every|each|once a|once every|once per|one per) half(?: a)? second\b/, () => { every = 500; return " "; });
  sub(/\b(?:every|each|once a|once per|one per|a|per|1) second\b/, () => { every = 1000; return " "; });
  sub(new RegExp(`\\b(${Object.keys(words).join("|")})(?= (?:times?|seconds?|minutes?)\\b)`), (w) => String(words[w]));
  sub(/\b(?:every |each |for )?(\d+(?:\.\d+)?) (ms|milliseconds?|seconds?|secs?|s|minutes?)\b/, (_, n, u) => { every = ms(n, u); return " "; });
  sub(/\bonce\b/, () => { times = 1; return " "; }); sub(/\btwice\b/, () => { times = 2; return " "; }); sub(/\b(\d+) times?\b/, (_, n) => { times = Number(n); return " "; });
  if (every !== undefined && (every < 20 || every > 60_000)) return fail("unknown", every < 20 ? "That's too quick. Try 20 ms or more." : "I test every sketch before I give it to you, so I keep times to a minute or less.");

  const used = new Set<string>();
  const saw = (re: RegExp) => { const m = s.match(new RegExp(re.source, "g")); m?.forEach((w) => w.trim().split(" ").forEach((x) => used.add(x))); return !!m; };
  const strange = () => s.trim().split(" ").filter(Boolean).find((w) => !used.has(w) && !FILLER.has(w));
  const done = (g: Gadget): Understood => { const w = strange(); return w ? fail("unknown", w.startsWith("@") || PLAIN.includes(w) ? "That mixes two jobs, and I can only do one of them at a time with these parts so far." : /^(not|dont|unless|until|except|without|never)$/.test(w) ? `I can't work with "${w === "dont" ? "don't" : w}" yet. Try saying what you do want to happen.` : `I don't know the word "${w}" yet.`) : plan(g); };
  const need = (kind: GadgetKind) => bench.gadgets?.find((g) => g.kind === kind)?.id;
  const lamps = (): string[] | Understood => {
    const many = saw(/\b(?:leds|lights|lamps)\b/); saw(/\b(?:led|light|lamp|it|one)\b/);
    const colors = named.filter((c) => PLAIN.includes(c)); colors.forEach((c) => used.add(c));
    return pickLamps(bench, colors, many, choice);
  };

  // ---- one job each ----
  const dial = about("@knob") ? "knob" as const : about("@ldr") ? "ldr" as const : about("@soil") ? "soil" as const : null;
  if (dial) {
    used.add(`@${dial}`);
    const id = need(dial);
    if (!id) return absent(dial);
    if (saw(/\b(?:dim|dims|dimming|dimmer|fade|fades|control|controls|controlled|adjust|adjusts|change|changes|sets|brightness|brighter|brighten|follow|follows|match|matches|vary)\b/) || (dial === "knob" && /\b(?:led|light|lamp)s?\b/.test(s))) {
      const ids = lamps();
      return Array.isArray(ids) ? done({ do: "dim", lamps: ids, dial: id, kind: dial }) : ids;
    }
    if (saw(/\b(?:print|prints|show|shows|read|reads|plot|plots|graph|display|log|report|tell|send|draw|say)\b/)) return done({ do: "readout", dial: id, kind: dial, every: every ?? 100 });
    return fail("unknown", dial === "knob" ? "What should the knob do? Try \"dim the LED with the knob\" or \"print the knob\"." : dial === "soil" ? "What should the soil sensor do? Try \"print the soil moisture\" or \"turn on the LED when the soil is dry\"." : "What should the light sensor do? Try \"turn on the LED when it's dark\" or \"print the light level\".");
  }
  if (about("@beep") || about("@buzzer")) {
    used.add("@beep"); used.add("@buzzer"); saw(/\b(?:play|plays|note)\b/);
    const buzzer = need("buzzer");
    if (!buzzer) return absent("buzzer");
    if (times !== undefined && (times < 1 || times > 20)) return fail("unknown", "I can beep between 1 and 20 times.");
    if (about("@switched")) { used.add("@switched"); const sw = need("switch"); return sw ? done({ do: "beep", buzzer, button: sw }) : absent("switch"); }
    if (about("@press")) {
      used.add("@press");
      if (times !== undefined || every !== undefined) return fail("unknown", "I can beep while you hold the button, or beep on a timer, but not both together yet.");
      const [b, more] = choice.button ? bench.buttons.filter((x) => x.id === choice.button) : bench.buttons;
      if (!b) return fail("missing", "I don't see a button on the bench. Add a Pushbutton, wire one side to a pin and the other to GND, then ask me again.");
      return more ? { kind: "ask", what: "button", options: bench.buttons.map((x) => x.id) } : done({ do: "beep", buzzer, button: b.id });
    }
    if (every !== undefined && times !== undefined) return fail("unknown", "I can beep every so often, or a set number of times, but not both together yet.");
    return done({ do: "beep", buzzer, ...(every !== undefined ? { every: Math.max(300, every) } : { times: times ?? 1 }) });
  }
  if (about("@dark") || about("@bright")) {
    const id = need("ldr");
    if (!id) return absent("ldr");
    const dark = about("@dark"); used.add(dark ? "@dark" : "@bright");
    const off = saw(/\b(?:off|out)\b/); saw(/\b(?:on|lit|light|lights|shine|glow|switch|switches|come|comes)\b/);
    const ids = lamps();
    return Array.isArray(ids) ? done({ do: "sense", lamps: ids, dial: id, on: dark !== off ? "dark" : "bright" }) : ids;
  }
  if (about("@switched")) {
    used.add("@switched"); saw(/\b(?:on|light|lights|lit|control|controls|switch)\b/);
    const id = need("switch");
    if (!id) return absent("switch");
    if (/\b(?:off|blink|flash|fade)/.test(s)) return fail("unknown", "I can turn an LED on with the switch, such as \"turn on the LED when the switch is on\".");
    const ids = lamps();
    return Array.isArray(ids) ? done({ do: "follow", lamps: ids, button: id }) : ids;
  }
  if (counting || about("@digit") || showing) {
    const digit = need("digit");
    if (!digit) return absent("digit");
    used.add("@digit"); saw(/\b(?:repeat|repeatedly|forever|loop|digits?|again)\b/);
    const n = [...s.matchAll(/ (\d+)(?= )/g)].map((m) => Number(m[1])); n.forEach((x) => used.add(String(x)));
    if (n.some((x) => x > 9)) return fail("unknown", "One display shows a single digit, so I can use 0 to 9.");
    if (counting) {
      saw(/\bcount(?:s|ing|er|down)?\b/);
      const down = saw(/\bdown\b|\bbackwards?\b/) || /\bcountdown\b/.test(s), [a, b] = n.length > 1 ? n : n.length ? (down ? [n[0], 0] : [0, n[0]]) : down ? [9, 0] : [0, 9];
      if (a === b) return fail("unknown", "Those are the same number. Try \"count from 0 to 9\".");
      return done({ do: "count", digit, from: a, to: b, ms: Math.max(100, every ?? 1000) });
    }
    saw(/\b(?:show|shows|display|displays|digit|write)\b/);
    return n.length === 1 ? done({ do: "digit", digit, n: n[0] }) : fail("unknown", "What should the display show? Try \"count from 0 to 9\" or \"show 5 on the display\".");
  }
  const rgb = need("rgb");
  if (!rgb) return absent("rgb");
  used.add("@rgb"); saw(/\b(?:led|light|lamp|glow|shine|on|change|show|be)\b/);
  if (named.length !== 1) return fail("unknown", `Which colour? I can mix ${andList(["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "white"])}.`);
  used.add(named[0]);
  return done({ do: "color", rgb, name: named[0], mix: MIXES[named[0]] });
}
const plan = (gadget: Gadget): Understood => ({ kind: "plan", plan: { tasks: [], gadget } });

/** Every part this job needs a pin for. */
export const partsOf = (g: Job): string[] => isMotion(g) ? motionParts(g) : isShow(g) ? showParts(g) : isExtra(g) ? extraParts(g) : ["lamps" in g ? g.lamps : [], "dial" in g ? g.dial : [], "buzzer" in g ? g.buzzer : [], "button" in g ? g.button ?? [] : [], "rgb" in g ? g.rgb : [], "digit" in g && typeof g.digit === "string" ? g.digit : []].flat();

// ---- describing ----

export function describeGadget(g: Job, rig: Pick<Rig, "lamps" | "switches">): string {
  if (isMotion(g)) return describeMotion(g, rig);
  if (isShow(g)) return describeShow(g);
  if (isExtra(g)) return describeExtra(g, rig);
  const the = (ids: string[]) => `the ${andList(ids.map((id) => lampName(rig.lamps, id)))}`;
  const held = (id: string) => (rig.switches.some((s) => s.id === id) ? "while the switch is slid to the right" : "while you hold the button");
  switch (g.do) {
    case "dim": return `sets the brightness of ${the(g.lamps)} from the ${GADGET_NAME[g.kind]}`;
    case "readout": return `prints the ${g.kind === "knob" ? "knob's position" : LEVEL[g.kind]} every ${span(g.every).replace(/^1 /, "")}, which you can watch on the Plotter${g.kind === "soil" ? ". The number drops as the soil gets wetter" : ""}`;
    case "sense": return `turns on ${the(g.lamps)} when it's ${g.on}, and off when it's ${g.on === "dark" ? "bright" : "dark"}`;
    case "follow": return `turns on ${the(g.lamps)} ${held(g.button)}`;
    case "beep": return g.button ? `sounds the buzzer ${held(g.button)}` : g.every ? `beeps every ${span(g.every).replace(/^1 /, "")}` : `beeps ${g.times === 1 ? "once" : g.times === 2 ? "twice" : `${g.times} times`}, then stops`;
    case "color": return `mixes ${g.name} on the RGB LED`;
    case "count": return `counts from ${g.from} to ${g.to} on the display, one digit every ${span(g.ms).replace(/^1 /, "")}, then starts again`;
    case "digit": return `shows ${g.n} on the display`;
  }
}

// ---- writing ----

const BEEP_MS = 150;
/** What the simulator leaves out about measuring with an ESP32. */
export const roughly = (board: Board) => (board.chip === "esp32" ? ["On a real ESP32 the numbers are a little off close to 0 V and 3.3 V, and a knob reaches the top before the end of its turn."] : []);
export function writeGadget(g: Job, rig: Rig): Sketch {
  if (rig.board.language === "python") return writeProgram({ tasks: [], gadget: g }, rig);
  if (isMotion(g)) return writeMotion(g, rig);
  if (isShow(g)) return writeShow(g, rig);
  if (isExtra(g)) return writeExtra(g, rig);
  const pin = (n: number) => codePin(n, rig.board), full = rig.board.reading;
  const top: string[] = [], setup: string[] = [], loop: string[] = [], helper: string[] = [], explain: string[] = [];
  const names = new Map<string, string>();
  const lampIds = "lamps" in g ? g.lamps : [];
  for (const id of lampIds) {
    const l = rig.lamps.find((x) => x.id === id)!;
    let n = `${l.color.toUpperCase()}_LED`; for (let i = 2; [...names.values()].includes(n); i++) n = `${l.color.toUpperCase()}_LED_${i}`;
    names.set(id, n); top.push(`const int ${n} = ${pin(l.pin)};`); setup.push(`pinMode(${n}, OUTPUT);`);
  }
  const lampSet = (on: boolean) => lampIds.map((id) => `digitalWrite(${names.get(id)}, ${on === !!rig.lamps.find((l) => l.id === id)!.on ? "HIGH" : "LOW"});`);
  const dial = "dial" in g ? rig.dials.find((d) => d.id === g.dial)! : null;
  const input = dial && (dial.kind === "knob" ? "KNOB" : "SENSOR");
  if (dial) { top.unshift(`const int ${input} = ${pin(dial.pin)};`); explain.push(`analogRead(${input}) measures the voltage on ${pinText(dial.pin, rig.board)} as a number from 0 (0 V) to ${full} (${rig.board.vcc} V).`, ...roughly(rig.board)); }
  const held = "button" in g && g.button ? [...rig.buttons, ...rig.switches].find((b) => b.id === g.button)! : null;
  const isSwitch = rig.switches.some((s) => s.id === held?.id), hold = isSwitch ? "SWITCH" : "BUTTON";
  if (held) { top.push(`const int ${hold} = ${pin(held.pin)};`); setup.push(`pinMode(${hold}, ${held.mode === "input" ? "INPUT" : "INPUT_PULLUP"});`); explain.push(`${held.pressed ? "HIGH" : "LOW"} means the ${isSwitch ? "switch is slid to the right" : "button is pressed"}.`); }
  const isHeld = held && `digitalRead(${hold}) == ${held.pressed ? "HIGH" : "LOW"}`;
  const either = (cond: string, yes: string[], no: string[]) => loop.push(`if (${cond}) {`, ...yes.map((l) => `  ${l}`), "} else {", ...no.map((l) => `  ${l}`), "}");

  switch (g.do) {
    case "dim": {
      loop.push(`int reading = analogRead(${input});`, `int level = map(reading, 0, ${full}, ${dial!.rising ? "0, 255" : "255, 0"});`, ...lampIds.map((id) => `analogWrite(${names.get(id)}, ${rig.lamps.find((l) => l.id === id)!.on ? "level" : "255 - level"});`), "delay(10);");
      explain.push("map() rescales that to 0-255, which is the range analogWrite uses for brightness.");
      break;
    }
    case "readout":
      setup.push(serialBegin(rig.board)); loop.push(`Serial.println(analogRead(${input}));`, `delay(${g.every});`);
      explain.push("Serial.println sends each reading to the computer. The Serial monitor lists them and the Plotter draws them.");
      break;
    case "sense":
      top.push(`const int LIMIT = ${dial!.limit};  // where dark ends and bright begins`);
      loop.push(`int light = analogRead(${input});`); either(`light ${(g.on === "dark") === dial!.rising ? "<" : ">"} LIMIT`, lampSet(true), lampSet(false)); loop.push("delay(20);");
      explain.push(`With your wiring, a ${dial!.rising ? "higher" : "lower"} number means more light. LIMIT is halfway between a dim room and a normal one. Change it to make the LED switch sooner or later.`);
      break;
    case "follow": either(isHeld!, lampSet(true), lampSet(false)); loop.push("delay(10);"); break;
    case "beep": {
      const b = rig.buzzers.find((x) => x.id === g.buzzer)!, on = b.active ? `digitalWrite(BUZZER, ${b.on ? "HIGH" : "LOW"});` : "tone(BUZZER, 880);", off = b.active ? `digitalWrite(BUZZER, ${b.on ? "LOW" : "HIGH"});` : "noTone(BUZZER);";
      top.unshift(`const int BUZZER = ${pin(b.pin)};`); setup.unshift("pinMode(BUZZER, OUTPUT);", ...(b.active && !b.on ? [off] : []));
      explain.push(b.active ? "Your buzzer is the active kind, so it makes its own note whenever its pin gives it power." : "Your buzzer is the passive kind. tone(BUZZER, 880) switches the pin 880 times a second, and you hear that as a note.");
      if (held) { either(isHeld!, [on], [off]); loop.push("delay(10);"); }
      else if (g.every) loop.push(on, `delay(${BEEP_MS});`, off, `delay(${g.every - BEEP_MS});`);
      else {
        const one = [on, `delay(${BEEP_MS});`, off, `delay(${BEEP_MS});`];
        setup.push(...(g.times === 1 ? one.slice(0, 3) : [`for (int i = 0; i < ${g.times}; i++) {`, ...one.map((l) => `  ${l}`), "}"])); loop.push("// Done. Press Run to hear it again.");
        explain.push("The beeping is in setup(), which runs once, so it stops when it's finished.");
      }
      break;
    }
    case "color": {
      const r = rig.rgbs.find((x) => x.id === g.rgb)!, legs = ["red", "green", "blue"] as const;
      legs.forEach((c, i) => {
        const n = `${c.toUpperCase()}_PIN`, v = r.on ? g.mix[i] : 255 - g.mix[i];
        top.push(`const int ${n} = ${pin(r.pins[c])};`); setup.push(`pinMode(${n}, OUTPUT);`); loop.push(`analogWrite(${n}, ${v});`);
      });
      // Setting the colour once is enough.
      setup.push(...loop.splice(0)); loop.push("// Nothing to repeat: the colour stays as setup() left it.");
      explain.push(`Each analogWrite sets how much of one colour goes in, from 0 to 255. ${r.on ? "" : "Yours is a common anode LED, so the numbers are upside down: 0 is full and 255 is off. "}Try other numbers to mix your own.`);
      break;
    }
    case "count": case "digit": {
      const d = rig.digits.find((x) => x.id === g.digit)!, segs = [..."abcdefg"], digits = g.do === "digit" ? [g.n] : Array.from({ length: 10 }, (_, i) => i);
      top.push(`const int PINS[7] = {${segs.map((s) => pin(d.pins[s])).join(", ")}};  // segments a to g`);
      top.push("", "// One row per digit. 1 lights that segment.", `const byte DIGITS[${digits.length}][7] = {`, ...digits.map((n) => `  {${segs.map((s) => (DIGITS[n].includes(s) ? 1 : 0)).join(", ")}},  // ${n}`), "};");
      setup.push("for (int i = 0; i < 7; i++) {", "  pinMode(PINS[i], OUTPUT);", "}");
      helper.push("void show(int digit) {", "  for (int i = 0; i < 7; i++) {", `    digitalWrite(PINS[i], ${d.on ? "DIGITS[digit][i]" : "!DIGITS[digit][i]"});`, "  }", "}");
      if (g.do === "digit") { setup.push("show(0);  // the only row in the table"); loop.push("// Nothing to repeat."); }
      else { const up = g.to > g.from; loop.push(`for (int digit = ${g.from}; digit ${up ? "<=" : ">="} ${g.to}; digit${up ? "++" : "--"}) {`, "  show(digit);", `  delay(${g.ms});`, "}"); }
      explain.push("The table says which of the seven bars to light for each digit, and show() copies one row of it to the pins.", ...(d.on ? [] : ["Yours is a common anode display, so a pin goes LOW to light its bar. The ! flips each value."]));
      break;
    }
  }
  const pad = (l: string[]) => l.map((x) => (x ? `  ${x}` : x));
  return { explain, code: ["// Written by the Lab TA.", ...top, "", "void setup() {", ...pad(setup), "}", ...(helper.length ? ["", ...helper] : []), "", "void loop() {", ...pad(loop), "}", ""].join("\n") };
}

// ---- proving ----

export interface Bench2Sim { advance(ms: number): void; interact(id: string, act: Record<string, number | boolean>): void; takeSerial(): string; snapshot(): { leds: Record<string, LedState>; sounds: Record<string, number>; live: Record<string, Record<string, number>>; screens: Record<string, ScreenView>; restarts: number; findings: { severity: string }[] }; error: { message: string; line: number } | null; halted: boolean }
/** How bright each LED gets with its pin fully on. Blue and white ones need nearly 3.3V, so on some boards that isn't much. */
export function fullOn(rig: Rig, lamps: string[], start: (code: string) => Bench2Sim): Map<string, number> {
  const sim = start(write({ tasks: [{ when: "always", act: { do: "on", lamps } }] }, rig).code); sim.advance(100);
  const { leds } = sim.snapshot(); return new Map(lamps.map((id) => [id, leds[id]?.brightness ?? 0]));
}
/** Runs the sketch, working the knobs and sensors, and checks it does the job. `start` makes a fresh run of any sketch on this bench. */
export function proveGadget(g: Job, rig: Rig, code: string, start: (code: string) => Bench2Sim): string | null {
  const sim = start(code);
  const bright = (id: string) => sim.snapshot().leds[id]?.brightness ?? 0;
  const problem = (): string | null => sim.error ? `line ${sim.error.line}: ${sim.error.message}` : sim.halted || sim.snapshot().findings.some((f) => f.severity === "danger") ? "it put the circuit in danger" : sim.snapshot().restarts ? "it drew so much power that the board restarted" : null;
  if (problem()) return problem();
  const check = (): string | null => {
    if (isMotion(g)) return proveMotion(g, sim);
    if (isShow(g)) return proveShow(g, rig, sim);
    if (isExtra(g)) return proveExtra(g, sim);
    switch (g.do) {
      case "dim": {
        const dial = rig.dials.find((d) => d.id === g.dial)!;
        const seen = [0, 0.3, 0.6, 1].map((v) => { sim.interact(dial.id, setDial(dial.kind, v)); sim.advance(80); return g.lamps.map(bright); });
        const most = fullOn(rig, g.lamps, start);
        if (g.wide && seen[0][0] > seen[3][0]) seen.reverse();
        return g.lamps.every((id, i) => seen[0][i] < 0.3 * most.get(id)! && seen[3][i] > 0.6 * most.get(id)! && seen.every((s, k) => !k || s[i] >= seen[k - 1][i] - 0.02)) ? null : "the brightness didn't follow it";
      }
      case "readout": {
        const dial = rig.dials.find((d) => d.id === g.dial)!, read = (v: number) => { sim.interact(dial.id, setDial(dial.kind, v)); sim.advance(g.every * 2 + 60); return Number(sim.takeSerial().trim().split("\n").at(-1)); };
        const [a, b] = [read(0), read(1)];
        return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > 50 ? null : "the printed number didn't change";
      }
      case "sense": {
        const at = (light: number) => { sim.interact(g.dial, { light }); sim.advance(120); return g.lamps.map((id) => bright(id) > 0.05); };
        const dark = at(0.1), room = at(0.6), again = at(0.1);
        return [...dark, ...again].every((x) => x === (g.on === "dark")) && room.every((x) => x === (g.on === "bright")) ? null : "the LED didn't react to the light";
      }
      case "follow": case "beep": {
        const quiet = () => (g.do === "beep" ? !(g.buzzer in sim.snapshot().sounds) : g.lamps.every((id) => bright(id) < 0.05));
        if (g.button) {
          const sw = rig.switches.some((x) => x.id === g.button), set = (on: boolean) => { sim.interact(g.button!, sw ? { side: on ? 1 : 0 } : { pressed: on }); sim.advance(120); };
          set(false); const before = quiet(); set(true); const during = quiet(); set(false);
          return before && !during && quiet() ? null : `it didn't react to the ${sw ? "switch" : "button"}`;
        }
        if (g.do !== "beep") return null;
        let beeps = 0, was = false;
        for (let t = 0; t < (g.every ? g.every * 3 : g.times! * BEEP_MS * 2 + 600); t += 10) { sim.advance(10); const now = !quiet(); if (now && !was) beeps++; was = now; }
        return beeps === (g.every ? 3 : g.times) && !was ? null : "it didn't beep the right number of times";
      }
      case "color": {
        const r = rig.rgbs.find((x) => x.id === g.rgb)!, legs = ["red", "green", "blue"] as const;
        const full = start(rig.board.chip === "bcm2711" ? `import RPi.GPIO as GPIO\nGPIO.setmode(GPIO.BCM)\n${legs.map((c) => `GPIO.setup(${r.pins[c]}, GPIO.OUT, initial=${r.on})`).join("\n")}` : rig.board.language === "python" ? `from machine import Pin\n${legs.map((c) => `Pin(${r.pins[c]}, Pin.OUT, value=${r.on})`).join("\n")}` : `void setup() { ${legs.map((c) => `pinMode(${r.pins[c]}, OUTPUT); digitalWrite(${r.pins[c]}, ${r.on ? "HIGH" : "LOW"});`).join(" ")} } void loop() {}`);
        full.advance(60); sim.advance(60);
        const now = sim.snapshot().leds, most = full.snapshot().leds;
        return legs.every((c, i) => Math.abs(now[`${g.rgb}.${c}`].current / most[`${g.rgb}.${c}`].current - g.mix[i] / 255) < 0.08) ? null : "the colours didn't mix as planned";
      }
      case "count": case "digit": {
        const shown = () => { const { leds } = sim.snapshot(); return DIGITS.indexOf([..."abcdefg"].filter((s) => (leds[`${g.digit}.${s}`]?.brightness ?? 0) > 0.05).join("")); };
        const wanted = g.do === "digit" ? [g.n, g.n] : [...Array.from({ length: Math.abs(g.to - g.from) + 1 }, (_, i) => g.from + i * Math.sign(g.to - g.from)), g.from], each = g.do === "digit" ? 200 : g.ms;
        sim.advance(each / 2);
        for (const n of wanted) { if (shown() !== n) return `it showed ${shown() < 0 ? "something that isn't a digit" : shown()} instead of ${n}`; sim.advance(each); }
        return null;
      }
    }
  };
  return check() ?? problem();
}
