import type { Rig } from "../../circuit/hardware";
import { STEPS_PER_TURN } from "../../parts/motors";
import { KEYS } from "../../parts/remote";
import { absent, fail, FILLER, pickLamps, PLAIN, type Bench2Sim } from "./gadgets";
import type { Extra, Job, Plan } from "./plan";
import type { PiProgram } from "./piWriter";
import type { Program } from "./python";
import type { Bench, Choice, Understood } from "./understand";
import { andList, codePin, lampName, serialBegin, type Sketch } from "./write";

/** Jobs for the stepper motor and the remote control, in all three kinds of code. */
const JOBS = new Set(["turn", "remote", "keys"]);
export const isExtra = (g: Job): g is Extra => JOBS.has(g.do);
/** Turns a minute. The motor itself manages about 17. */
const SLOW = 5, USUAL = 12, FAST = 15;
const keyName = (code: number) => { const { name } = KEYS.find((k) => k.code === code)!; return /^\d$/.test(name) ? `button ${name}` : `the ${name} button`; };

// ---- understanding ----

const EXTRA = new Set("motor full whole complete round around once one rotate rotates rotation move moves spin spins run runs keep keeps continuously forever slowly rotor degree half quarter control controls controlled toggle toggles switch switches button buttons key keys which press pressed presses pressing every each time ir infrared signal receive received code codes any light led lamp".split(" "));
const NAMED: [RegExp, string][] = [
  [/\bvol(?:ume)? ?(?:up|\+)|\bplus\b/, "volume up"], [/\bvol(?:ume)? ?(?:down|-)|\bminus\b/, "volume down"], [/\bplay(?: ?\/? ?pause)?\b|\bpause\b/, "play"], [/\b(?:power|on\/off)\b/, "power"], [/\b(?:fast )?forward\b|\bnext\b/, "forward"],
  [/\b(?:back|rewind|previous)\b/, "back"], [/\bstop\b/, "stop"], [/\beq\b/, "EQ"], [/\brepeat\b/, "repeat"], [/\bup\b/, "up"], [/\bdown\b/, "down"],
];
/** Requests about a stepper motor or a remote control. Null when the text isn't about either. */
export function understandExtra(text: string, bench: Bench, last?: Plan, choice: Choice = {}): Understood | null {
  if (/["“”]/.test(text)) return null;
  let s = ` ${text.toLowerCase().replace(/['’]/g, "").replace(/°/g, " degrees ").replace(/(\d)([a-z])/g, "$1 $2").replace(/[^a-z0-9./+ -]/g, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim()} `;
  const plan = (gadget: Extra): Understood => ({ kind: "plan", plan: { tasks: [], gadget } });
  const old = last?.gadget?.do === "turn" ? last.gadget : null;
  if (old) {
    const pace = /^ (?:make it |go |spin |turn |a bit |much )*(faster|quicker|slower) $/.exec(s)?.[1], steps = [SLOW, USUAL, FAST], at = steps.indexOf(old.rpm);
    if (pace) return plan({ ...old, rpm: steps[Math.max(0, Math.min(2, at + (pace === "slower" ? -1 : 1)))] });
    if (/^ (?:make it |now |spin |go |turn |it )*(?:reverse|backwards?|the other way|other way)(?: it)? $/.test(s)) return plan({ ...old, way: old.way === 1 ? -1 : 1 });
  }
  const eat = (re: RegExp) => { const got = re.test(s); s = s.replace(new RegExp(re.source, "g"), " ").replace(/\s+/g, " "); return got; };
  const find = (kind: "stepper" | "remote") => bench.gadgets?.find((g) => g.kind === kind)?.id;
  const step = /\bstepper\b/.test(s) || (!!find("stepper") && !bench.gadgets?.some((g) => g.kind === "motor") && /\bmotor\b/.test(s)), far = /\b(?:remote|ir receiver|infrared)\b/.test(s);
  if (!step && !far) return null;
  if (/ (?:what|why|how|whats) /.test(s) || (/ which /.test(s) && !/ which (?:button|key)/.test(s))) return null;
  if (step && far) return fail("unknown", "That mixes two jobs, and I can only do one of them at a time with these parts so far. The Stepper dial template shows the remote and the motor working together.");
  const done = (g: Extra): Understood => {
    const w = s.trim().split(" ").filter(Boolean).find((x) => !FILLER.has(x) && !EXTRA.has(x));
    return !w ? plan(g) : fail("unknown", /^(not|dont|unless|until|except|without|never|when|if|while)$/.test(w) ? `With these parts I can do one job at a time, and "${w === "dont" ? "don't" : w}" would make it two.` : `I don't know ${/^-?[\d.]+$/.test(w) ? `what the ${w} is for` : `the word "${w}" yet`}.`);
  };
  if (step) {
    const stepper = find("stepper");
    if (!stepper) return absent("stepper");
    if (/ (?:when|if|while|whenever|knob|button) /.test(s)) return fail("unknown", "I can turn the stepper motor by itself so far, such as \"turn the stepper 90 degrees\" or \"turn the stepper slowly\".");
    eat(/\bstepper(?: motor)?\b/);
    const swing = eat(/\bback and forth\b|\bto and fro\b|\bthere and back\b/), back = eat(/\band (?:then )?(?:back|return)(?: again)?\b/) || swing;
    const way = eat(/\b(?:backwards?|reverse|the other way|other way|anticlockwise|counterclockwise)\b/) ? -1 : 1; eat(/\b(?:forwards?|clockwise)\b/);
    const rpm = eat(/\bslow(?:ly|er)?\b/) ? SLOW : eat(/\b(?:fast|quick(?:ly)?|faster)\b/) ? FAST : USUAL;
    let degrees = 0;
    s = s.replace(/ (-?\d+(?:\.\d+)?) (degrees?|deg|turns?|rotations?|times)(?= )/, (_, n, u) => { degrees = Number(n) * (/^d/.test(u) ? 1 : 360); return " "; });
    if (!degrees && eat(/\bhalf (?:a |of a )?(?:turn|circle|rotation|way)\b/)) degrees = 180;
    if (!degrees && eat(/\b(?:a )?quarter (?:of a )?(?:turn|circle|rotation)\b/)) degrees = 90;
    if (!degrees && eat(/\b(?:one|a|1)(?: (?:full|whole|complete))? (?:turn|circle|rotation)\b|\bonce\b|\ba full circle\b/)) degrees = 360;
    if (Math.abs(degrees) > 1080) return fail("unknown", "I test every sketch before I give it to you, so I keep it to 3 turns or fewer. Leave the number out and it keeps turning.");
    if (degrees && Math.abs(degrees) < 1) return fail("unknown", "Pick an angle of 1 degree or more.");
    return done({ do: "turn", stepper, degrees: Math.abs(degrees) || (back ? 180 : 0), back, way: degrees < 0 ? (way === 1 ? -1 : 1) : way, rpm });
  }
  const remote = find("remote");
  if (!remote) return absent("remote");
  eat(/\b(?:the |my |a )?(?:ir |infrared )?(?:remote(?: control)?|ir receiver|infrared receiver|infrared)\b/);
  if (eat(/\b(?:prints?|shows?|reads?|display|log|tell|list|report)\b/)) return done({ do: "keys", remote });
  let key: number | undefined;
  const lamps = (): string[] | Understood => { const colors = PLAIN.filter((c) => new RegExp(` ${c} `).test(s)); for (const c of colors) eat(new RegExp(`\\b${c}\\b`)); return pickLamps(bench, colors, /\b(?:leds|lights|lamps)\b/.test(s), choice); };
  eat(/\b(?:turn|switch|toggle)s? (?:it )?on and off\b|\bon and off\b/);
  s = s.replace(/ (?:button |key |number )?(\d)(?= )/, (_, n) => { key = KEYS.find((k) => k.name === n)!.code; return " "; });
  if (key === undefined) for (const [re, name] of NAMED) if (new RegExp(`(?:press\\w*|push\\w*|the|button|key|hit) (?:the )?(?:${re.source})`).test(s)) { key = KEYS.find((k) => k.name === name)!.code; eat(re); break; }
  if (/ \d+ /.test(s)) return fail("unknown", "The remote has a button for each digit, 0 to 9. Pick one of those.");
  if (/\b(?:blink|fade|flash|beep|motor|servo|buzzer)/.test(s)) return fail("unknown", "I can switch LEDs with the remote so far, such as \"toggle the LED when I press 1 on the remote\", or print which button you press.");
  const ids = lamps();
  if (!Array.isArray(ids)) return ids;
  eat(/\b(?:when|whenever|if|every time|each time|once)\b/); eat(/\b(?:leds?|lights?|lamps?|push|pushed|hit)\b/);
  return done({ do: "remote", remote, lamps: ids, key: key ?? KEYS[0].code });
}

export const extraParts = (g: Extra): string[] => (g.do === "turn" ? [g.stepper] : g.do === "keys" ? [g.remote] : [g.remote, ...g.lamps]);

// ---- describing ----

export function describeExtra(g: Extra, rig: Pick<Rig, "lamps">): string {
  if (g.do === "keys") return "prints the number of each button you press on the remote";
  if (g.do === "remote") return `switches the ${andList(g.lamps.map((id) => lampName(rig.lamps, id)))} on and off with ${keyName(g.key)} of the remote`;
  const way = g.way < 0 ? " backwards" : "", much = g.degrees % 360 ? `${g.degrees} degrees` : g.degrees === 360 ? "one whole turn" : `${g.degrees / 360} turns`;
  return `${!g.degrees ? `keeps the stepper motor turning${way}` : `turns the stepper motor ${much}${way}${g.back ? " and back, over and over" : ", then stops"}`}, at ${g.rpm} turns a minute`;
}

// ---- writing ----

const NUMBERS = "Each button on the remote sends a number of its own. Ask me to \"print the remote\" to see them. Another remote may use other numbers.";
export function writeExtra(g: Extra, rig: Rig): Sketch {
  const pin = (n: number) => codePin(n, rig.board), pad = (l: string[]) => l.map((x) => (x ? `  ${x}` : x));
  const head: string[] = [], top: string[] = [], setup: string[] = [], loop: string[] = [], explain: string[] = [];
  if (g.do === "turn") {
    const [a, b, c, d] = rig.steppers.find((x) => x.id === g.stepper)!.pins, steps = Math.round((g.degrees * STEPS_PER_TURN) / 360), sign = g.way < 0 ? "-" : "";
    head.push("#include <Stepper.h>"); top.push(`const int ONE_TURN = ${STEPS_PER_TURN};  // steps`, `Stepper motor(ONE_TURN, ${[a, c, b, d].map(pin).join(", ")});  // IN1, IN3, IN2, IN4`);
    setup.push(`motor.setSpeed(${g.rpm});  // turns a minute`);
    if (!g.degrees) loop.push(`motor.step(${sign}ONE_TURN);`);
    else if (g.back) loop.push(`motor.step(${sign}${steps});`, "delay(500);", `motor.step(${sign ? "" : "-"}${steps});`, "delay(500);");
    else { setup.push(`motor.step(${sign}${steps});  // ${g.degrees} degrees`); loop.push("// Nothing to repeat: the motor has arrived."); }
    explain.push(`This motor takes ${STEPS_PER_TURN} small steps for one turn. step() waits until they are all done, and a minus sign turns the other way.`, "The library wants the driver's pins in the order IN1, IN3, IN2, IN4. In any other order the motor only hums.");
  } else {
    head.push("#include <IRremote.hpp>"); top.push(`const int REMOTE = ${pin(rig.remotes.find((x) => x.id === g.remote)!.pin)};`); setup.push("IrReceiver.begin(REMOTE);");
    explain.push("decode() is true when a message from the remote has arrived. resume() makes room for the next one, so don't leave it out.");
    if (g.do === "keys") { setup.push(serialBegin(rig.board)); loop.push("if (IrReceiver.decode()) {", "  Serial.println(IrReceiver.decodedIRData.command);", "  IrReceiver.resume();", "}"); explain.push("While you hold a button, the remote repeats itself, so its number is printed again and again."); }
    else {
      const lines: string[] = [], names: string[] = [];
      for (const id of g.lamps) { const l = rig.lamps.find((x) => x.id === id)!; let n = `${l.color.toUpperCase()}_LED`; for (let i = 2; names.includes(n); i++) n = `${l.color.toUpperCase()}_LED_${i}`; names.push(n); top.push(`const int ${n} = ${pin(l.pin)};`); setup.push(`pinMode(${n}, OUTPUT);`, ...(l.on ? [] : [`digitalWrite(${n}, HIGH);`])); lines.push(`    digitalWrite(${n}, lit ? ${l.on ? "HIGH : LOW" : "LOW : HIGH"});`); }
      top.push(`const int BUTTON = ${g.key};  // ${keyName(g.key)}`, "", "bool lit = false;");
      loop.push("if (IrReceiver.decode()) {", "  bool held = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;", "  if (IrReceiver.decodedIRData.command == BUTTON && !held) {", "    lit = !lit;", ...lines, "  }", "  IrReceiver.resume();", "}");
      explain.push("A remote repeats itself while you hold a button. held is true for those repeats, so one long press counts once.", NUMBERS);
    }
  }
  return { explain, code: ["// Written by the Lab TA.", ...head, "", ...top, "", "void setup() {", ...pad(setup), "}", "", "void loop() {", ...pad(loop), "}", ""].join("\n") };
}

const PAIRS = ["STEPS = [(1, 0, 0, 0), (1, 1, 0, 0), (0, 1, 0, 0), (0, 1, 1, 0),", "         (0, 0, 1, 0), (0, 0, 1, 1), (0, 0, 0, 1), (1, 0, 0, 1)]"];
/** The same jobs in Python. `pi` is set on a Raspberry Pi, which has gpiozero in place of machine.Pin. */
export function extraPython(g: Extra, p: Program, pi?: PiProgram) {
  const { rig } = p, esp = rig.board.chip === "esp32";
  if (g.do === "turn") {
    const pins = rig.steppers.find((x) => x.id === g.stepper)!.pins.join(", "), all = STEPS_PER_TURN * 2, steps = Math.round((g.degrees * all) / 360), sign = g.way < 0 ? "-" : "", us = Math.round(60e6 / all / g.rpm);
    if (pi) pi.zeroOf("OutputDevice"); else p.import("time");
    p.top.push(`pins = [${pi ? "OutputDevice(n)" : "Pin(n, Pin.OUT)"} for n in (${pins})]  # IN1 to IN4`, `ONE_TURN = ${all}  # half steps`, "", "# Which coils are on, one row after another.", ...PAIRS, "place = 0");
    p.helper("turn", ["# A minus sign turns the other way.", "def turn(count):", "    global place", "    way = 1 if count > 0 else -1", "    for i in range(abs(count)):", "        place = (place + way) % 8", "        for pin, on in zip(pins, STEPS[place]):", `            ${pi ? "pin.value = on" : "pin.value(on)"}`, `        ${pi ? `time.sleep(${us / 1e6})` : `time.sleep_us(${us})`}`]);
    const rest = "time.sleep(0.5)";
    if (!g.degrees) p.loop.push(`turn(${sign}ONE_TURN)`);
    else if (g.back) p.loop.push(`turn(${sign}${steps})`, rest, `turn(${sign ? "" : "-"}${steps})`, rest);
    else { p.begin.push(`turn(${sign}${steps})  # ${g.degrees} degrees`); }
    p.tell("There are four coils around a magnet. Switching them on one after another pulls the magnet around, one half step at a time.", `${all} half steps make one turn. The short sleep gives the motor time to follow. With less than about ${pi ? "0.0009 seconds" : "900 microseconds"} it hums and stays put.`);
    return;
  }
  const at = rig.remotes.find((x) => x.id === g.remote)!.pin, keys = g.do === "keys";
  const names = keys ? [] : g.lamps;
  p.lamps(names);
  if (!keys) p.top.push(`BUTTON = ${g.key}  # ${keyName(g.key)}`, ...(pi ? [] : ["lit = False"]));
  const act = keys ? ["print(button)"] : ["if button == BUTTON:", ...(pi ? names.map((id) => `    ${p.of(id)}.toggle()`) : ["    lit = not lit", ...names.map((id) => `    ${p.setIf(id, "lit")}`)])];
  if (pi) {
    pi.zeroOf("DigitalInputDevice"); p.import("time");
    p.top.push(`remote = DigitalInputDevice(${at}, pull_up=True)`, "last = 0", "bits = []");
    p.helper("pressed", ["def pressed(button):", ...act.map((l) => `    ${l}`)]);
    p.helper("flash", ["# Runs at the start of each flash of the remote.", "def flash():", "    global last, bits", "    now = time.monotonic()", "    gap = now - last", "    last = now", "    if gap > 0.003:  # a new message begins", "        bits = []", "        return", "    bits.append(1 if gap > 0.0017 else 0)  # a longer gap means 1", "    if len(bits) == 32:", "        pressed(sum(bit << i for i, bit in enumerate(bits[16:24])))"]);
    p.begin.push("remote.when_activated = flash"); pi.wait();
    p.tell("The remote sends 32 bits as flashes of light. The time from one flash to the next says whether a bit is 0 or 1, and bits 16 to 23 are the button's number.", "A Raspberry Pi does other work at the same time, so on a real one it can miss a press now and then. Press again if nothing happens.");
  } else {
    p.library("ir_rx.nec", "NEC_8"); p.import("time");
    p.helper("pressed", ["def pressed(button, address, control):", ...(keys ? [] : ["    global lit"]), "    if button < 0:", "        return  # the button is still held", ...act.map((l) => `    ${l}`)]);
    p.begin.push(`remote = NEC_8(Pin(${at}, Pin.IN), pressed)`); p.loop.push("time.sleep(1)  # pressed() runs by itself");
    p.tell(`NEC_8 listens in the background, and calls pressed() for each button. While you hold one, it sends -1 instead of a number.${esp ? " Any free pin will do." : ""}`);
  }
  if (!keys) p.tell(NUMBERS);
}

// ---- proving ----

/** Watches the motor turn, or presses the remote's buttons, and checks that the right thing happens. */
export function proveExtra(g: Extra, sim: Bench2Sim): string | null {
  if (g.do === "turn") {
    const angle = () => sim.snapshot().live[g.stepper]?.angle ?? 0, ms = (g.degrees / 360 / g.rpm) * 60_000;
    if (!g.degrees) { sim.advance(3000); const a = angle(); return a * g.way > (3 / 60) * g.rpm * 360 * 0.6 ? null : "the motor didn't keep turning"; }
    if (g.back) { let most = 0; for (let t = 0; t < ms * 2.6 + 2500; t += 50) { sim.advance(50); most = Math.max(most, angle() * g.way); if (most > g.degrees - 3 && Math.abs(angle()) < 3) return null; } return "the motor didn't go there and back"; }
    sim.advance(ms * 1.4 + 1000); const a = angle(); sim.advance(500);
    return Math.abs(a - g.degrees * g.way) < 2 && Math.abs(angle() - a) < 0.1 ? null : "the motor stopped in the wrong place";
  }
  const press = (key: number, hold = 90) => { sim.interact(g.remote, { key }); sim.advance(hold); sim.interact(g.remote, { key: -1 }); sim.advance(350); };
  sim.advance(300);
  if (g.do === "keys") { for (const k of [KEYS[0], KEYS[12], KEYS[20]]) { sim.takeSerial(); press(k.code); if (!sim.takeSerial().split(/\D+/).includes(String(k.code))) return "it didn't print the right button"; } return null; }
  const lit = () => g.lamps.map((id) => (sim.snapshot().leds[id]?.brightness ?? 0) > 0.05), other = KEYS.find((k) => k.code !== g.key)!.code;
  const before = lit(); press(g.key, 400); const one = lit(); press(other); const same = lit(); press(g.key); const two = lit();
  return !before.includes(true) && !one.includes(false) && !same.includes(false) && !two.includes(true) ? null : "the LED didn't switch with each press";
}
