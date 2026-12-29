import type { ProjectDoc } from "@protolab/shared";
import type { Rig } from "../../circuit/hardware";
import { buildNetlist } from "../../circuit/netlist";
import { pinNames } from "../../circuit/pinNames";
import { hex } from "../../circuit/screenChecks";
import { bursts, hertz, pulseAt, time } from "../../editor/signals";
import { edges, type Entry } from "../../runtime/signals";
import { Simulation } from "../../runtime/simulation";
import type { Board } from "../../parts/types";
import { andList, pinText } from "./write";

/** "bus" is the I2C pair and "serial" the pin text leaves by. A number is one of the board's pins, with A0 as 14 on an Arduino. */
export type SignalAsk = { pin: number | "bus" | "serial" };
/** Long enough to see a slow blink come round again. */
const RUN_MS = 4000, SETTLE_US = 100_000;

/** Questions about what a pin is doing. Null when the text is anything else, such as a request for code. */
export function understandSignal(text: string, board?: Board): SignalAsk | null {
  const s = text.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\bgp(?:io)? ?(\d)/g, "pin $1").replace(/\bpin pin\b/g, "pin").replace(/\s+/g, " ").trim();
  if (!/^(what|whats|how|hows|is|are|does|do|why|explain|describe|show( me)? (the |what )|tell me|look at|check|can you (tell|explain|see|show)|anything)\b/.test(s)) return null;
  // These have answers of their own.
  if (/\b(address(es)?|wrong|when|if|every|screen|lcd|oled|display)\b/.test(s) || /\bwh(at|ich) pins?\b(?! a?\d)/.test(s)) return null;
  const doing = /\b(doing|do|does|happening|going on|signals?|pwm|high|low|floating|switch(es|ing)?|puls(e|es|ing)|frequency|fast|duty|sending|sent|sends?|receiv\w*|look(s|ing)? like|explain|describe|waveform|busy|traffic|messages?|talk(ing)?|answer(s|ing)?|anything|whats|what is|look at|check)\b/.test(s);
  if (!doing) return null;
  if (/\b(i2c|sda|scl)\b/.test(s)) return { pin: "bus" };
  if (/\bserial (pin|line|wire|signal)\b/.test(s)) return { pin: "serial" };
  const pin = /\b(?:pin|on|is|explain) ?(a)?(\d{1,2})\b|\b(a)(\d)\b/.exec(s);
  if (!pin || !/\bpin\b|\ba\d\b|\bsignal\b/.test(s)) return null;
  const n = Number(pin[2] ?? pin[4]);
  if (!pin[1] && !pin[3]) return { pin: n };
  return { pin: board && board.chip !== "avr" ? board.numberOf(board.analog[n] ?? board.nameOf(99)) : n + 14 };
}

type Pins = Record<string, Entry[]>;
/** Runs the sketch on the student's circuit and says what it saw. */
export function answerSignal({ pin }: SignalAsk, doc: ProjectDoc, rig: Rig): string {
  const { io, pwm, nameOf, serial } = rig.board, name = pin === "bus" ? rig.bus[0] : pin === "serial" ? serial?.tx ?? "" : nameOf(pin), called = pinText(rig.board.numberOf(name), rig.board);
  if (pin === "serial" && !serial) return `On this board, print() sends its text through the USB cable, so there is no pin to watch. Look at the Serial tab instead.`;
  if (!io.includes(name)) return `This board has no pin ${typeof pin === "string" || pin < 14 || pin > 23 || !serial ? pin : name}.`;
  const run = (hold: boolean) => {
    const sim = new Simulation(doc);
    sim.record();
    if (hold) for (const b of rig.buttons) sim.interact(b.id, { pressed: true });
    sim.advance(RUN_MS);
    return { sim, pins: sim.recorder!.pins, now: sim.timeMs * 1000 };
  };
  const { sim, pins, now } = run(false);
  if (sim.error) return `I can't tell until the sketch runs. Line ${sim.error.line}: ${sim.error.message}`;
  if (sim.halted) return "I had to stop the sketch, because the circuit isn't safe. Ask me \"what's wrong?\" first.";
  if (pin === "bus") return bus(pins, rig.bus);
  const part = pinNames(doc, buildNetlist(doc))[name], list = pins[name], label = `Pin ${called}${part ? ` (${part})` : ""}`;
  if (!list) return `Nothing is wired to pin ${called}, and your sketch doesn't use it.`;
  if (list.some((e) => e.k === "i2c")) return `${label} is one of the two I2C wires. ${bus(pins, rig.bus)}`;
  const words = one(list, now, pwm[name], rig.board);
  const lines = [`${label} ${words}.`];
  if (rig.buttons.length) {
    const held = run(true), then = held.pins[name] && one(held.pins[name], held.now, pwm[name], rig.board);
    if (then && then !== words) lines.push(`While you hold the button, it ${then}.`);
  }
  return `I ran your sketch for ${RUN_MS / 1000} seconds. ${lines.join(" ")} You can see it in the Signals tab.`;
}

/** What one pin does, as the end of a sentence that starts with its name. */
export function one(list: Entry[], now: number, pwmHz: number | undefined, board?: Board): string {
  const sent = list.flatMap((e) => (e.k === "serial" ? e.bytes : []));
  if (sent.length) {
    const bit = list.find((e) => e.k === "serial")!.bit, text = String.fromCharCode(...sent.slice(0, 200)).split(/[\r\n]+/).find((l) => l.trim()) ?? "";
    return `sends Serial text at ${Math.round(1e6 / bit)} bits a second${text ? `, starting with "${text.slice(0, 40)}"` : ""}`;
  }
  const cycles = list.flatMap((e) => (e.k === "pwm" ? [{ hz: e.hz, share: e.flip ? 1 - e.duty : e.duty }] : []));
  if (cycles.length) {
    const rates = [...new Set(cycles.map((c) => Math.round(c.hz)))], hz = rates[0];
    if (hz === 50) {
      // Attaching a servo starts it off in the middle, before the sketch has said where to go.
      const us = (cycles.length > 1 && cycles[0].share === 0.075 ? cycles.slice(1) : cycles).map((c) => c.share * 20_000), [least, most] = [Math.min(...us), Math.max(...us)];
      return `sends a servo ${most - least < 5 ? `a pulse of ${time(most)}` : `pulses from ${time(least)} to ${time(most)} long`}, 50 times a second. The length sets the angle`;
    }
    // Inputs that follow someone else's PWM have no rate of their own.
    if (hz !== pwmHz && cycles.every((c) => Math.abs(c.share - 0.5) < 0.01)) return rates.length > 1 ? `plays ${rates.length} notes, from ${hertz(Math.min(...rates))} to ${hertz(Math.max(...rates))}` : `plays a tone: it goes HIGH and LOW ${hertz(hz).replace(/ (k?)Hz$/, (_, k) => (k ? " thousand" : ""))} times a second`;
    const began = list.findIndex((e) => e.k === "pwm"), all = [...cycles.map((c) => c.share), ...list.slice(began).flatMap((e) => (e.k === "level" && (e.v === 0 || e.v === 1) ? [e.v] : []))].map((v) => Math.round(v * 100)), [least, most] = [Math.min(...all), Math.max(...all)];
    return `uses PWM: it switches HIGH and LOW ${hz} times a second, and is HIGH ${least === most ? `${most}%` : `between ${least}% and ${most}%`} of the time`;
  }
  // The first moments are the sketch setting things up.
  const from = Math.max(list[0].t, Math.min(SETTLE_US, now)), seen = edges(list, from, now);
  if (seen.length < 2) {
    const v = seen[0]?.v, early = edges(list, list[0].t, from).filter((e) => e.v === 1).length;
    if (early > 2) return `goes HIGH ${early} times right at the start, then stays ${v === 1 ? "HIGH" : "LOW"}`;
    return v === -1 ? "is floating: nothing holds it HIGH or LOW, so reading it gives random answers" : v === 0.5 ? `sits between LOW and HIGH. ${board?.language === "python" ? "ADC() can measure that, but value()" : "analogRead() can measure that, but digitalRead()"} could give either` : `stays ${v ? "HIGH" : "LOW"}`;
  }
  const turns = seen.slice(1).filter((e) => e.v === 1), middle = turns[Math.floor(turns.length / 2)], p = middle && pulseAt(list, middle.t + 0.5, now);
  // Even all the way through, and not just for a moment.
  if (p?.hz && ((turns.length + 1) * 1e6) / p.hz > (now - from) * 0.6) { const cycle = 1e6 / p.hz; return `goes HIGH for ${time(round(p.duty! * cycle))}, then LOW for ${time(round((1 - p.duty!) * cycle))}, over and over`; }
  const wide = seen.slice(1).flatMap((e, i) => (e.v === 1 && seen[i + 2] ? [seen[i + 2].t - e.t] : [])), [least, most] = [Math.min(...wide), Math.max(...wide)];
  if (wide.length > 1) return `goes HIGH ${turns.length} times, for ${most < least * 1.3 ? `about ${time(round(most))}` : `between ${time(round(least))} and ${time(round(most))}`} at a time`;
  return `changes ${seen.length === 2 ? "once" : `${seen.length - 1} times`}, and ends up ${seen.at(-1)!.v === 1 ? "HIGH" : seen.at(-1)!.v === 0 ? "LOW" : "in between"}`;
}
/** The few microseconds a sketch spends between two lines aren't worth saying. */
const round = (us: number) => (us > 1000 ? Number(us.toPrecision(2)) : Math.round(us));

function bus(pins: Pins, wired: [sda: string, scl: string]): string {
  // Where a board lets the code choose, the messages may be on other pins than the wires.
  const own = Object.keys(pins).find((p) => pins[p].some((e) => e.k === "i2c" && e.line === "sda")), first = own ? pins[own].find((e) => e.k === "i2c") : undefined, [sda, scl] = first?.k === "i2c" ? [own!, first.mate] : wired;
  const all = bursts(pins[sda] ?? [], 0, Infinity);
  if (!all.length) return pins[sda] && pins[scl] && [pins[sda], pins[scl]].some((l) => l.at(-1)!.k === "level" && (l.at(-1) as { v: number }).v === 0)
    ? `The I2C wires are silent, and one of them is held LOW. Both have to rest HIGH before anything can be sent. Check that SDA (${sda}) and SCL (${scl}) don't touch GND.`
    : `The I2C wires, ${sda} and ${scl}, are silent. Your sketch doesn't send anything on them.`;
  const calls = new Map<number, { yes: number; no: number }>();
  for (const e of pins[sda]) if (e.k === "i2c") { const c = calls.get(e.bytes[0] >> 1) ?? { yes: 0, no: 0 }; c[e.heard ? "yes" : "no"]++; calls.set(e.bytes[0] >> 1, c); }
  const yes = [...calls].filter(([, c]) => c.yes), no = [...calls].filter(([, c]) => !c.yes);
  const lines = [yes.length ? `${andList(yes.map(([a]) => hex(a)))} ${yes.length > 1 ? "answer" : "answers"}.` : "Nobody answers.", no.length > 5 ? `The sketch also calls ${no.length} addresses where nobody is, as a scan does.` : no.length ? `The sketch ${yes.length ? "also " : ""}calls ${andList(no.map(([a]) => hex(a)))}, but nobody is there. Check that address, and the wires of the part you expect.` : ""];
  return `I ran your sketch for ${RUN_MS / 1000} seconds and saw ${all.length} message${all.length > 1 ? "s" : ""} on the I2C wires. ${lines.filter(Boolean).join(" ")} You can read them on ${sda} in the Signals tab.`;
}
