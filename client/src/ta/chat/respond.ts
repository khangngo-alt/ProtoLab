import type { ProjectDoc } from "@protolab/shared";
import { coach, type Advice } from "../../circuit/coach";
import { specOf } from "../../circuit/board";
import { readRig, type Rig } from "../../circuit/hardware";
import { hex } from "../../circuit/screenChecks";
import { boardPart, defOf } from "../../parts/registry";
import { sentence, type Idea } from "../../planner/ideas";
import { goalIn } from "../../planner/understand";
import { askedAbout, shortAnswer } from "../../explain/ask";
import { describeGadget, GADGET_NAME, gadgetsOn, partsOf, writeGadget } from "./gadgets";
import type { Board } from "../../parts/types";
import { isMotion, motionBlocked } from "./motion";
import { lampsOf, type Action, type Plan } from "./plan";
import { prove, watch, type Seen } from "./prove";
import { answerSignal } from "./signals";
import { understand, type Bench, type Choice } from "./understand";
import { howToAdd, howToWire } from "./wiring";
import { andList, describePlan, lampName, pinText, span, write, type Sketch } from "./write";

export interface ChatMemory { plan?: Plan; /** Earlier plans, for undo. */ past: Plan[]; asking?: { text: string; what: "lamp" | "button"; choice: Choice } }
export interface Reply { say: string; sketch?: Sketch; memory: ChatMemory; /** Put back the code that was there before the last "Use this code". */ undo?: boolean; /** The part whose page answers this in full. */ page?: string; /** A project to plan, as far as the goal gave it away. */ plan?: Partial<Idea>; /** It was a real request, and nothing here can do it. */ stuck?: boolean }

export const EXAMPLES = ["blink the red LED twice, then wait a second", "fade the LED slowly", "turn on the LED when I press the button", "make the LEDs take turns", "what's wrong?"];
const upper = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Answers that only need another word or two from the student. */
const ASKS = /^(?:What should|Which |Type what|Tell me|Try |Those are the same|I can only read plain|I didn't catch|I don't have a sketch)/;

/** Python people say "program", not "sketch". What the student put in quotes stays as it is. */
const inWordsOf = (board: Board, say: string) => (board.language === "python" ? say.replace(/"[^"]*"|\bsketch\b/g, (m) => (m === "sketch" ? "program" : m)) : say);
export function respond(text: string, doc: ProjectDoc, memory: ChatMemory): Reply {
  const about = askedAbout(text, doc);
  if (about) return { say: shortAnswer(about, doc), page: about.type, memory };
  if (!boardPart(doc)) return { say: "Add a board to the bench first, such as an Arduino Uno. It's the part that runs the code.", memory };
  const r = reply(text, doc, memory);
  if (!r.sketch && !r.undo && !r.memory.asking) {
    // Nothing to do on this bench. It may be a whole project that they're after.
    const type = boardPart(doc)!.type, g = goalIn(text, type);
    if (g) return { say: `${g.kind === "idea" ? `Here's a project for that: ${sentence(g.start as Idea)}` : g.say}${g.kind === "idea" && g.say ? ` ${g.say}` : ""}${g.start.notice && g.start.does && g.kind !== "two" ? ` The plan has the parts, the wiring for your ${defOf(type).name}, and the code.` : ""}`, plan: g.start, memory };
  }
  return { ...r, say: inWordsOf(specOf(doc), r.say) };
}
function reply(text: string, doc: ProjectDoc, memory: ChatMemory): Reply {
  const rig = readRig(doc), bench = benchOf(doc, rig);
  const { asking, ...rest } = memory;
  let ask = text, choice: Choice = {}, u = understand(text, bench, memory.plan);
  if (asking) {
    const picked = pick(text, asking.what, bench);
    if (picked) { ask = asking.text; choice = { ...asking.choice, ...picked }; u = understand(ask, bench, memory.plan, choice); }
  }
  switch (u.kind) {
    case "ask": {
      const names = u.options.map((id) => (u.kind === "ask" && u.what === "lamp" ? `the ${lampName(bench.lamps, id)}` : `the one on pin ${pinText(bench.buttons.find((b) => b.id === id)!.pin ?? 0, rig.board)}`));
      return { say: `Which ${u.what === "lamp" ? "LED" : "button"} do you mean: ${names.slice(0, -1).join(", ")} or ${names.at(-1)}?`, memory: { ...rest, asking: { text: ask, what: u.what, choice } } };
    }
    case "unknown": case "missing": return { say: u.kind === "missing" ? (u.lacks ? `I don't see ${howToAdd(u.lacks, rig.board)}. Then ask me again.` : u.why) : `${u.why} Type "help" to see what I can do.`, memory: rest, ...(u.kind === "unknown" && !ASKS.test(u.why) && { stuck: true }) };
    case "undo": {
      const plan = memory.past.at(-1);
      return { say: "", undo: true, memory: { past: memory.past.slice(0, -1), ...(plan && { plan }) } };
    }
    case "signal": return { say: answerSignal(u.ask, doc, rig), memory: rest };
    case "question": return { say: answer(u.about, doc, rig, bench), memory: rest };
    case "plan": return offer(u.plan, doc, rig, bench, rest);
  }
}

function benchOf(doc: ProjectDoc, rig: Rig): Bench {
  return {
    lamps: doc.parts.filter((p) => p.type === "led").map((p) => ({ id: p.id, color: String(p.props.color ?? "red"), pin: rig.lamps.find((l) => l.id === p.id)?.pin, at: rig.lamps.find((l) => l.id === p.id)?.at })),
    buttons: doc.parts.filter((p) => p.type === "pushbutton").map((p) => ({ id: p.id, pin: rig.buttons.find((b) => b.id === p.id)?.pin })),
    gadgets: gadgetsOn(doc.parts, rig), board: rig.board,
  };
}
/** Reads a reply to "which one?", such as "the green one", "pin 9" or "both". Null when it's something else entirely. */
function pick(text: string, what: "lamp" | "button", bench: Bench): Choice | null {
  const t = text.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
  if (/\b(blink|fade|turn|print|flash|when|what|why|help|undo)\b/.test(t)) return null;
  const pin = /\b(?:gp(?:io)?)?(\d+)\b/.exec(t)?.[1], list = what === "lamp" ? bench.lamps : bench.buttons;
  let ids = pin ? list.filter((x) => x.pin === Number(pin)).map((x) => x.id) : /\b(all|both|every)\b/.test(t) ? list.map((x) => x.id) : what === "lamp" ? bench.lamps.filter((l) => t.includes(l.color)).map((l) => l.id) : [];
  if (what === "button") ids = ids.slice(0, 1);
  return ids.length ? (what === "lamp" ? { lamps: ids } : { button: ids[0] }) : null;
}

const actsOf = (plan: Plan) => plan.tasks.flatMap((t) => [t.act, ...(t.otherwise ? [t.otherwise] : [])]);

function offer(asked: Plan, doc: ProjectDoc, rig: Rig, bench: Bench, memory: ChatMemory): Reply {
  // ---- is the bench ready for it? ----
  const no = (say: string): Reply => ({ say, memory });
  const advice = coach(doc), danger = advice.find((a) => a.kind === "danger");
  if (danger) return no(`Let's make the circuit safe before we add code. ${tell(danger)}`);
  if (asked.gadget) {
    const g = asked.gadget, ready = [...rig.lamps, ...rig.buttons, ...rig.switches, ...rig.dials, ...rig.buzzers, ...rig.rgbs, ...rig.digits, ...rig.servos, ...rig.motors, ...rig.sonars, ...rig.climates, ...rig.motions, ...rig.screens, ...rig.tilts, ...rig.pads, ...rig.steppers, ...rig.remotes];
    for (const id of partsOf(g)) {
      if (ready.some((x) => x.id === id)) continue;
      const kind = bench.gadgets!.find((x) => x.id === id)?.kind, name = kind ? GADGET_NAME[kind] : bench.lamps.some((l) => l.id === id) ? lampName(bench.lamps, id).replace(" that isn't wired yet", "") : "button";
      const why = advice.find((a) => a.goal.includes(id) || a.parts.includes(id));
      return no(`The code is the easy part, but your ${name} isn't ready for it yet. ${why ? tell(why) : howToWire(kind, rig.board) ?? "Check that it has its own path from a numbered pin to GND."} Ask me again once it's wired.`);
    }
    const slow = g.do === "dim" ? g.lamps.map((id) => rig.lamps.find((l) => l.id === id)!.pin) : g.do === "color" ? (["red", "green", "blue"] as const).filter((_, i) => g.mix[i] % 255).map((c) => rig.rgbs.find((x) => x.id === g.rgb)!.pins[c]) : [];
    const stuck = slow.find((p) => !(rig.board.nameOf(p) in rig.board.pwm));
    if (stuck !== undefined) return no(`Setting a brightness needs a pin that can switch very fast, and pin ${pinText(stuck, rig.board)} can't. Move that wire to pin 3, 5, 6, 9, 10 or 11, then ask me again.`);
    const blocked = isMotion(g) && motionBlocked(g, rig);
    if (blocked) return no(blocked);
    const sketch = writeGadget(g, rig), wrong = prove(doc, rig, asked, sketch.code);
    if (wrong) return no(`I wrote something for that, but when I tested it on your circuit it didn't work (${wrong}), so I won't hand it to you. Check the wiring with "what's wrong?" and try again.`);
    return { say: `This sketch ${describeGadget(g, rig)}. I ran it on your circuit and it did just that.`, sketch, memory: { plan: asked, past: [...memory.past, ...(memory.plan ? [memory.plan] : [])].slice(-30) } };
  }
  const lamps = [...new Set(actsOf(asked).flatMap(lampsOf))], buttons = [...new Set(asked.tasks.flatMap((t) => [t.button, t.act.do === "report" ? t.act.button : undefined]).filter((b) => b !== undefined))];
  for (const id of [...lamps, ...buttons]) {
    if (rig.lamps.some((l) => l.id === id) || rig.buttons.some((b) => b.id === id)) continue;
    const name = lamps.includes(id) ? lampName(bench.lamps, id).replace(" that isn't wired yet", "") : "button", why = advice.find((a) => a.goal.includes(id) || a.parts.includes(id));
    return no(`The code is the easy part, but no pin can ${name === "button" ? "sense" : "switch"} your ${name} yet. ${why ? tell(why) : `Check that it has its own path from a numbered pin ${name === "button" ? "to GND" : "through the LED and back to GND"}.`} Ask me again once it's wired.`);
  }
  const fading = [...new Set(actsOf(asked).flatMap((a) => (a.do === "fade" ? a.lamps : [])))].map((id) => rig.lamps.find((l) => l.id === id)!).find((l) => !(rig.board.nameOf(l.pin) in rig.board.pwm));
  if (fading) return no(`Fading needs a pin that can switch very fast, and pin ${pinText(fading.pin, rig.board)} can't. Move your ${lampName(bench.lamps, fading.id)}'s wire to pin 3, 5, 6, 9, 10 or 11, then ask me again.`);

  // ---- LEDs on one pin can only act together ----
  const notes: string[] = [];
  const twins = (ids: string[]) => { const pins = new Set(ids.map((id) => rig.lamps.find((l) => l.id === id)!.pin)); return rig.lamps.filter((l) => pins.has(l.pin)).map((l) => l.id); };
  const extra = twins(lamps).filter((id) => !lamps.includes(id));
  const spread = (a: Action): Action => (a.do === "chase" ? { ...a, steps: a.steps.map((s) => ({ ...s, lamps: twins(s.lamps) })) } : "lamps" in a ? { ...a, lamps: twins(a.lamps) } : a);
  const plan: Plan = { tasks: asked.tasks.map((t) => ({ ...t, act: spread(t.act), ...(t.otherwise && { otherwise: spread(t.otherwise) }) })) };
  const all = twins(lamps), pins = new Set(all.map((id) => rig.lamps.find((l) => l.id === id)!.pin));
  if (extra.length) notes.push(`Your ${andList(all.map((id) => lampName(bench.lamps, id).replace(/ on pin .*/, "")))} share a pin, so they always light together.`);
  const shares = plan.tasks.flatMap((t) => [...new Set([...lampsOf(t.act), ...lampsOf(t.otherwise)])]);
  if (new Set(shares).size !== shares.length || plan.tasks.some((t) => t.act.do === "chase" && t.act.steps.flatMap((s) => s.lamps).length > pins.size && extra.length + lamps.length > pins.size && !t.act.traffic))
    return no("Two of those LEDs share a pin, so no code can make them do different things. Give each one its own pin, then ask me again.");

  // ---- write it, then prove it ----
  const sketch = write(plan, rig), wrong = prove(doc, rig, plan, sketch.code);
  if (wrong) return no(`I wrote something for that, but when I tested it on your circuit it didn't work (${wrong}), so I won't hand it to you. Try asking for a simpler version.`);
  const where = rig.lamps.filter((l) => lamps.includes(l.id)).map((l) => `your ${l.color} LED is on pin ${pinText(l.pin, rig.board)}`);
  const intro = where.length ? `${upper(andList(where))}. ` : "";
  return {
    say: `${intro}This sketch ${describePlan(plan, rig)}. ${notes.length ? `${notes.join(" ")} ` : ""}I ran it on your circuit and it did just that.`,
    sketch, memory: { plan: asked, past: [...memory.past, ...(memory.plan ? [memory.plan] : [])].slice(-30) },
  };
}
const tell = (a: Advice) => `${/[.!?]$/.test(a.title) ? a.title : `${a.title}.`} ${a.message}`;

function answer(about: string, doc: ProjectDoc, rig: Rig, bench: Bench): string {
  switch (about) {
    case "hello": return "Hi! Tell me what you want your circuit to do, and I'll write the code for it.";
    case "thanks": return "Any time. What should it do next?";
    case "help": return `Describe what you want and I'll write the sketch to match your wiring. You could try:\n${[...EXAMPLES, ...(rig.board.touch ? ["turn on the LED when I touch the pad"] : []), ...(rig.steppers.length ? ["turn the stepper 90 degrees"] : []), ...(rig.remotes.length ? ["turn on the LED with the remote"] : [])].map((e) => `  ${e}`).join("\n")}\nThen adjust it with "faster", "make it 2 seconds", "the green one instead" or "undo". With the right parts I also know "dim the LED with the knob", "turn on the LED when it's dark", "turn on the LED when the soil is dry", "beep when I press the button", "make the RGB LED purple", "count from 0 to 9", "sweep the servo", "print the distance", "beep when something is close", "turn on the LED when something moves", "turn on the motor when it's hot", "write hello on the screen", "show the temperature on the LCD", "draw a smiley", "print the tilt" and "find the I2C address". Ask "what is pin 9 doing?" or "is anything on the I2C wires?" and I'll run your sketch and look.\nFor a new project, tell me what it should be: "I want to make a night light".`;
    case "pins": {
      const parts = [...bench.lamps.map((l) => ({ name: lampName(bench.lamps, l.id), pin: l.pin })), ...bench.buttons.map((b) => ({ name: "button", pin: b.pin })),
        ...(bench.gadgets ?? []).filter((g) => !["rgb", "digit", "lcd", "oled", "tilt", "stepper"].includes(g.kind) && !rig.motors.some((m) => m.id === g.id) && !rig.sonars.some((x) => x.id === g.id)).map((g) => ({ name: GADGET_NAME[g.kind], pin: [...rig.dials, ...rig.switches, ...rig.buzzers, ...rig.servos, ...rig.climates, ...rig.motions, ...rig.pads, ...rig.remotes].find((x) => x.id === g.id)?.pin, at: rig.dials.find((x) => x.id === g.id)?.at }))];
      const bus = [...rig.screens.filter((x) => x.address), ...rig.tilts].map((x) => `the ${GADGET_NAME[bench.gadgets!.find((g) => g.id === x.id)!.kind]} (address ${hex(x.address!)})`);
      const wide = [...(bus.length ? [`${upper(andList(bus))} ${bus.length > 1 ? "share" : "uses"} the I2C pins, ${rig.bus[0]} for SDA and ${rig.bus[1]} for SCL.`] : []), ...rig.screens.filter((x) => x.pins).map((x) => `Your LCD has ${andList(x.pins!.map((p, i) => `${(x.pins!.length === 7 ? ["RS", "RW", "E", "D4", "D5", "D6", "D7"] : ["RS", "E", "D4", "D5", "D6", "D7"])[i]} on pin ${pinText(p, rig.board)}`))}.`), ...rig.sonars.map((x) => `Your distance sensor has Trig on pin ${pinText(x.trig, rig.board)} and Echo on pin ${pinText(x.echo, rig.board)}.`), ...rig.motors.map((x) => x.b === undefined ? `Your motor is switched by pin ${pinText(x.a, rig.board)}, through the transistor.` : `Your motor's direction is set by pins ${pinText(x.a, rig.board)} and ${pinText(x.b, rig.board)}${x.speed === undefined ? "" : `, and its speed by pin ${pinText(x.speed, rig.board)}`}.`),
        ...rig.steppers.map((x) => `Your stepper motor's driver has IN1 to IN4 on pins ${andList(x.pins.map((p) => pinText(p, rig.board)))}.`),
        ...rig.rgbs.map((x) => `Your RGB LED uses ${andList(Object.entries(x.pins).map(([c, p]) => `pin ${pinText(p, rig.board)} for ${c}`))}.`), ...rig.digits.map((x) => `Your display's segments a to g are on pins ${andList([..."abcdefg"].map((c) => pinText(x.pins[c], rig.board)))}.`)];
      if (!parts.length && wide.length) return wide.join(" ");
      if (!parts.length) return "There's nothing wired up yet. Add an LED or a button and I'll tell you which pin it's on.";
      return upper(`${andList(parts.map((p) => (p.pin === undefined ? `your ${p.name.replace(" that isn't wired yet", "")} isn't on a pin yet` : `your ${p.name.replace(/ on pin .*/, "")} is on ${"at" in p && p.at ? `${p.at} of the analog chip` : `pin ${pinText(p.pin, rig.board)}`}`)))}.${wide.length ? ` ${wide.join(" ")}` : ""}`);
    }
    case "wrong": {
      const [first, ...more] = coach(doc);
      if (first) return `${tell(first)}${more.length ? ` There ${more.length === 1 ? "is one more thing" : `are ${more.length} more things`} to look at after that.` : ""} The Lab TA tab can show you where.`;
      const seen = watch(doc, rig, span);
      if (seen.error) return `Your wiring looks right. The code has a mistake on line ${seen.error.line}: ${seen.error.message}`;
      const dark = rig.lamps.filter((l) => seen.lamps.get(l.id) === "stays off" && !seen.held.has(l.id));
      if (dark.length) return `Your wiring looks right. The ${andList(dark.map((l) => lampName(rig.lamps, l.id)))} ${dark.length > 1 ? "stay" : "stays"} dark because the code never turns ${dark.length > 1 ? "them" : "it"} on. Tell me what it should do and I'll write it.`;
      return "Your wiring looks right, and the code does something with every part it can reach. Press Run to watch it.";
    }
    default: {
      const seen = watch(doc, rig, span);
      if (seen.error) return `It doesn't run yet. Line ${seen.error.line}: ${seen.error.message}`;
      const lines = sayings(seen, rig);
      return lines.length ? `I ran it on your circuit for ${seen.seconds} seconds. ${lines.join(" ")}` : `I ran it for ${seen.seconds} seconds and nothing on your bench reacted. Wire up an LED and ask me again.`;
    }
  }
}
/** What a program did while it was watched, one sentence for each thing that reacted. */
export function sayings(seen: Seen, rig: Rig): string[] {
  const lines = rig.lamps.map((l) => `The ${lampName(rig.lamps, l.id)} ${seen.lamps.get(l.id)}.${seen.held.has(l.id) ? ` While you hold the button, it ${seen.held.get(l.id)}.` : ""}`);
  lines.push(...seen.others);
  if (seen.serial.length) lines.push(`It prints ${andList(seen.serial.slice(0, 3).map((t) => `"${t}"`))}${seen.serial.length > 3 ? " and more" : ""} to the Serial monitor.`);
  return lines;
}
