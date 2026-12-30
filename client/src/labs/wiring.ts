import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { LIT_A, readRig } from "../circuit/hardware";
import { buildNetlist, type Netlist, type PlacedPin } from "../circuit/netlist";
import { analogSpots } from "../circuit/partChecks";
import { checkCircuit, netsInUse } from "../circuit/rules";
import { solveDoc } from "../circuit/solveDoc";
import { boardPart, defOf, findDef } from "../parts/registry";
import { MCP_WIRES } from "../parts/mcp3008";
import { kitOf } from "./boards";
import { groupNeed } from "../planner/bench";
import type { Goal } from "./labs";

/** The next thing a circuit still needs. `at` says which leg has to land on which connection. */
export type Need =
  | { place: string; move?: string; props?: Part["props"]; at?: { leg: string; net: number }; /** For parts that don't plug in. */ spot?: [x: number, y: number] }
  | { join: [PinRef, PinRef]; /** This wire is moved instead of a new one being added. */ instead?: string }
  | { set: string; props: Part["props"] };
type Wiring = Exclude<Goal, { run: string }>;

/** One circuit, with the questions a lab asks about it. */
class Look {
  readonly net: Netlist;
  readonly kit;
  readonly board: string;
  constructor(readonly doc: ProjectDoc) { this.net = buildNetlist(doc); this.kit = kitOf(doc); this.board = boardPart(doc)!.id; }
  parts(...types: string[]) { return this.doc.parts.filter((p) => types.includes(p.type)); }
  at(part: string, pin: string) { return this.net.netOf(part, pin); }
  /** On a breadboard, with every separate leg in a row of its own. */
  plugged(p: Part): boolean {
    const legs = defOf(p.type).pins.map((d) => this.net.pin(p.id, d.name)!), joined = defOf(p.type).joined;
    const onBoard = legs.every((l) => this.net.pins.some((h) => h.strip === l.strip && findDef(this.doc.parts.find((x) => x.id === h.ref.part)!.type)?.isBreadboard));
    const same = (a: string, b: string) => joined.some((g) => g.includes(a) && g.includes(b));
    return onBoard && !legs.some((a, i) => legs.some((b, j) => j > i && a.strip === b.strip && !same(a.ref.pin, b.ref.pin)));
  }
  /** Every connection reached from here through resistors, farthest last. */
  reach(from: number): number[] {
    const seen = [from];
    for (let i = 0; i < seen.length; i++) for (const r of this.parts("resistor")) {
      const [a, b] = [this.at(r.id, "1"), this.at(r.id, "2")];
      for (const [x, y] of [[a, b], [b, a]]) if (x === seen[i] && !seen.includes(y) && !this.isRail(x)) seen.push(y);
    }
    return seen;
  }
  get gnd() { return this.at(this.board, "GND1"); }
  get rails() { const { rails } = this.kit.board; return [rails.signal, rails.five, "3V3"].filter((r) => this.net.pin(this.board, r)).map((r) => this.at(this.board, r)); }
  isRail(n: number) { return n === this.gnd || this.rails.includes(n); }
  /** The board pin on this connection, if it leads to one. */
  pinOn(n: number) { return this.isRail(n) ? undefined : this.kit.board.io.find((p) => this.at(this.board, p) === n); }
  /** The pin a lab suggests, or another free one if it is taken. */
  free(name: string, ok: (pin: string) => boolean = () => true): PinRef {
    const used = netsInUse(this.doc, this.net), { io, analogOnly, inputOnly = [] } = this.kit.board;
    const plugged = defOf(this.doc.parts.find((p) => p.id === this.board)!.type).pluggable, taken = (p: string) => plugged ? this.doc.wires.some((w) => [w.from, w.to].some((r) => this.net.pin(r.part, r.pin)?.net === this.at(this.board, p))) : used.has(this.at(this.board, p));
    return { part: this.board, pin: !taken(name) ? name : io.find((p) => !taken(p) && ok(p) && !analogOnly.includes(p) && !inputOnly.includes(p)) ?? name };
  }
  /** Lies on the bench with nothing joined to it. */
  loose(p: Part) {
    return !defOf(p.type).pins.some((d) => { const pin = this.net.pin(p.id, d.name)!; return this.net.pinsOnNet(pin.net).some((o) => o.ref.part !== p.id && !findDef(this.doc.parts.find((x) => x.id === o.ref.part)!.type)?.isBreadboard) || this.doc.wires.some((w) => [w.from, w.to].some((r) => this.net.pin(r.part, r.pin)?.net === pin.net)); });
  }
  safe() { return !checkCircuit(this.doc).some((f) => f.severity === "danger"); }
}
const ref = (part: string, pin: string): PinRef => ({ part, pin });

/** What this circuit still needs for the goal, or null once it has everything. */
export function need(goal: Wiring, doc: ProjectDoc): Need | null {
  const l = new Look(doc), { kit, board } = l;
  const placed = (...types: string[]): Need | Part => {
    const all = l.parts(...types), ready = all.find((p) => l.plugged(p));
    return ready ?? { place: all[0]?.type ?? types[0], ...(all[0] && { move: all[0].id }) };
  };
  const isNeed = (x: Need | Part): x is Need => !("id" in x);
  const wire = (part: string, leg: string, to: PinRef): Need | null => (l.at(part, leg) === l.at(to.part, to.pin) ? null : { join: [ref(part, leg), to] });
  const lamp = (): Need | Part => placed("led");
  /** An LED that has a resistor, if there is one, or else any LED. */
  const chosen = (): Need | Part => {
    const all = l.parts("led").filter((p) => l.plugged(p));
    const score = (p: Part) => Number(l.reach(l.at(p.id, "A")).length > 1 || l.reach(l.at(p.id, "K")).length > 1) + Number(l.reach(l.at(p.id, "A")).some((n) => l.pinOn(n)));
    return all.sort((a, b) => score(b) - score(a))[0] ?? lamp();
  };
  const join = (): Need | null => {
    const led = chosen(); if (isNeed(led)) return led;
    const ends = [l.at(led.id, "A"), l.at(led.id, "K")];
    const has = l.parts("resistor").some((r) => { const legs = [l.at(r.id, "1"), l.at(r.id, "2")]; return legs[0] !== legs[1] && legs.filter((n) => ends.includes(n)).length === 1; });
    if (has) return null;
    const spare = l.parts("resistor").find((r) => l.loose(r));
    return { place: "resistor", ...(spare && { move: spare.id }), props: { ohms: 220 }, at: { leg: "2", net: ends[0] } };
  };
  /** The free end of the LED's chain on this side, as a leg to wire from. */
  const end = (led: Part, side: "A" | "K"): PinRef => {
    const n = l.reach(l.at(led.id, side)).at(-1)!, r = l.parts("resistor").find((x) => [l.at(x.id, "1"), l.at(x.id, "2")].includes(n) && l.at(led.id, side) !== n);
    return r ? ref(r.id, l.at(r.id, "1") === n ? "1" : "2") : ref(led.id, side);
  };
  const ground = (): Need | null => { const led = chosen(); return isNeed(led) ? led : l.reach(l.at(led.id, "K")).includes(l.gnd) ? null : { join: [end(led, "K"), ref(board, "GND1")] }; };

  switch (goal.on) {
    case "group": return groupNeed(goal, l);
    case "led": { const p = lamp(); return isNeed(p) ? p : null; }
    case "join": return join();
    case "power": { const led = chosen(); return isNeed(led) ? led : l.reach(l.at(led.id, "A")).some((n) => l.rails.includes(n)) ? null : { join: [end(led, "A"), ref(board, kit.board.rails.signal)] }; }
    case "ground": return ground();
    case "lamp": {
      const works = (pin: string) => !goal.pwm || pin in kit.board.pwm;
      if (!join() && readRig(doc).lamps.some((x) => works(kit.board.nameOf(x.pin))) && l.safe()) return null;
      const led = chosen(); if (isNeed(led)) return led;
      const missing = join(); if (missing) return missing;
      const side = l.reach(l.at(led.id, "A")), on = side.map((n) => l.pinOn(n)).find(Boolean), target = l.free(goal.pwm ? kit.pins.dimmed : kit.pins.led, works);
      if (on && works(on)) return ground();
      const from = end(led, "A"), wrong = doc.wires.find((w) => [w.from, w.to].some((r) => r.part === board) && side.includes(l.net.pin(w.from.part, w.from.pin)!.net) || (side.some((n) => l.rails.includes(n)) && [w.from, w.to].some((r) => l.rails.includes(l.net.pin(r.part, r.pin)!.net)) && side.includes(l.net.pin(w.from.part, w.from.pin)!.net)));
      return { join: [from, target], ...(wrong && { instead: wrong.id }) };
    }
    case "button": { const p = placed("pushbutton"); return isNeed(p) ? p : null; }
    case "press": {
      if (readRig(doc).buttons.length) return null;
      const b = placed("pushbutton"); if (isNeed(b)) return b;
      const [a, z] = [l.at(b.id, "1a"), l.at(b.id, "2a")], pin = l.free(kit.pins.button);
      if (a === l.gnd) return { join: [ref(b.id, "2a"), pin] };
      if (z === l.gnd) return { join: [ref(b.id, "1a"), pin] };
      return l.pinOn(z) ? { join: [ref(b.id, "1a"), ref(board, "GND1")] } : l.pinOn(a) ? { join: [ref(b.id, "2a"), ref(board, "GND1")] } : { join: [ref(b.id, "1a"), pin] };
    }
    case "knob": { const p = placed("potentiometer"); return isNeed(p) ? p : null; }
    case "knobPower": {
      const p = placed("potentiometer"); if (isNeed(p)) return p;
      const v = ref(board, kit.board.rails.signal), g = ref(board, "GND1"), [a, z] = [l.at(p.id, "1"), l.at(p.id, "2")];
      if (a === l.gnd || l.rails.includes(z)) return wire(p.id, "1", g) ?? (l.rails.includes(z) ? null : { join: [ref(p.id, "2"), v] });
      if (z === l.gnd || l.rails.includes(a)) return wire(p.id, "2", g) ?? (l.rails.includes(a) ? null : { join: [ref(p.id, "1"), v] });
      return { join: [ref(p.id, "1"), g] };
    }
    case "knobPin": {
      if (readRig(doc).dials.some((d) => d.kind === "knob")) return null;
      const p = placed("potentiometer"); if (isNeed(p)) return p;
      const chip = l.parts("mcp3008")[0], spots = analogSpots(doc).map((s) => s.ref), open = spots.find((s) => !doc.wires.some((w) => [w.from, w.to].some((r) => l.net.pin(r.part, r.pin)?.net === l.at(s.part, s.pin))));
      const at = kit.chip ? chip && open : l.free(kit.pins.knob);
      return at ? { join: [ref(p.id, "W"), at] } : { place: "mcp3008" };
    }
    case "chip": { const p = placed("mcp3008"); return isNeed(p) ? p : null; }
    case "chipPower": {
      const c = placed("mcp3008"); if (isNeed(c)) return c;
      for (const [leg, pin] of [["VDD", "3V3"], ["VREF", "3V3"], ["AGND", "GND1"], ["DGND", "GND1"]]) { const n = wire(c.id, leg, ref(board, pin)); if (n) return n; }
      return null;
    }
    case "chipData": {
      const c = placed("mcp3008"); if (isNeed(c)) return c;
      for (const [leg, n] of Object.entries(MCP_WIRES)) { const w = wire(c.id, leg, ref(board, kit.board.nameOf(n))); if (w) return w; }
      return null;
    }
    case "buzzer": { const p = placed("buzzer-passive", "buzzer-active"); return isNeed(p) ? p : null; }
    case "sound": {
      if (readRig(doc).buzzers.length) return null;
      const b = placed("buzzer-passive", "buzzer-active"); if (isNeed(b)) return b;
      return l.pinOn(l.at(b.id, "P")) ? wire(b.id, "N", ref(board, "GND1")) : { join: [ref(b.id, "P"), l.free(kit.pins.buzzer)] };
    }
    case "sonar": { const p = placed("hc-sr04"); return isNeed(p) ? p : null; }
    case "sonarPower": { const s = placed("hc-sr04"); return isNeed(s) ? s : wire(s.id, "VCC", ref(board, kit.board.rails.five)) ?? wire(s.id, "GND", ref(board, "GND1")); }
    case "trig": { const s = placed("hc-sr04"); return isNeed(s) ? s : l.pinOn(l.at(s.id, "TRIG")) ? null : { join: [ref(s.id, "TRIG"), l.free(kit.pins.trig)] }; }
    case "echo": {
      const s = placed("hc-sr04"); if (isNeed(s)) return s;
      const echo = l.at(s.id, "ECHO");
      if (readRig(doc).sonars.length && l.safe()) return null;
      if (!kit.low) return l.pinOn(echo) ? null : { join: [ref(s.id, "ECHO"), l.free(kit.pins.echo)] };
      const legs = (r: Part) => [l.at(r.id, "1"), l.at(r.id, "2")], put = (ohms: number, leg: string, net: number): Need => { const spare = l.parts("resistor").find((r) => l.loose(r)); return { place: "resistor", ...(spare && { move: spare.id }), props: { ohms }, at: { leg, net } }; };
      const one = l.parts("resistor").find((r) => legs(r).includes(echo)); if (!one) return put(1000, "1", echo);
      if (Number(one.props.ohms) < 900) return { set: one.id, props: { ohms: 1000 } };
      const near = legs(one)[0] === echo ? "2" : "1", mid = l.at(one.id, near), two = l.parts("resistor").find((r) => r !== one && legs(r).includes(mid));
      if (!two) return put(2000, "1", mid);
      if (Math.abs(Number(two.props.ohms) / Number(one.props.ohms) - 2) > 0.35) return { set: two.id, props: { ohms: Number(one.props.ohms) * 2 } };
      const far = legs(two)[0] === mid ? "2" : "1";
      return wire(two.id, far, ref(board, "GND1")) ?? (l.pinOn(mid) ? null : { join: [ref(one.id, near), l.free(kit.pins.echo)] });
    }
  }
}
/** The current through each LED with the board on and no code running. */
export function resting(doc: ProjectDoc): number {
  const s = solveDoc(doc, {}, buildNetlist(doc));
  return Math.max(0, ...s.elements.map((e, k) => (e.el.kind === "D" && !e.el.silent && !e.el.junction ? s.amps[k] : 0)));
}
export { LIT_A };
export type { PlacedPin };
