import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../../src/circuit/coach";
import { readRig } from "../../src/circuit/hardware";
import { buildNetlist } from "../../src/circuit/netlist";
import { kitOf } from "../../src/labs/boards";
import { boardPart, boardSpec, defOf } from "../../src/parts/registry";
import { speak } from "../../src/lib/starter";
import type { Language } from "../../src/parts/types";
import { itemsOf, jobOf, NOTICES, noticesOn, partsFor, planId, sentence, wiringOf, type Idea } from "../../src/planner/ideas";
import { finished, stepByStep } from "../../src/planner/make";
import { checkGoal, checkLab } from "../../src/labs/check";
import { stepsOf } from "../../src/labs/labs";
import { missing } from "../../src/labs/missing";
import { show } from "../../src/labs/show";
import { codeFor } from "../../src/labs/wired";
import { prove } from "../../src/ta/chat/prove";

export const PAIRS: [string, Language][] = [["arduino-uno", "cpp"], ["arduino-nano", "cpp"], ["raspberry-pi-pico", "python"], ["esp32-devkit", "cpp"], ["esp32-devkit", "python"], ["raspberry-pi-4", "python"]];
/** Every plan that a board can carry out. */
export const ideasOn = (board: string): Idea[] => noticesOn(board).flatMap((notice) => NOTICES[notice].does.map((does) => ({ notice, does })));
export const named = (board: string) => ideasOn(board).map((i): [string, Idea] => [planId(i), i]);
const count = (doc: ProjectDoc) => { const n: Record<string, number> = {}; for (const p of doc.parts) { const k = p.type === "resistor" ? `resistor ${p.props.ohms}` : p.type; n[k] = (n[k] ?? 0) + 1; } return n; };
/** Every plan a board can carry out, opened finished. */
export const finishedOn = (board: string, language: Language) => describe(`finished plans on ${board} in ${language}`, () => {
  test.each(named(board))("%s fits, does what it says, and leaves the Lab TA nothing to say", (_id, idea) => {
    const doc = finished(idea, board, language), rig = readRig(doc), job = jobOf(idea, rig)!;
    expect(doc.files.map((f) => f.language).sort()).toEqual([...boardSpec(board)!.languages].sort()); expect(doc.files[0].language).toBe(language); expect(doc.lab).toBeUndefined();
    expect(coach(doc).filter((a) => a.rule !== "library-file").map((a) => a.title)).toEqual([]);
    expect(prove(doc, rig, { tasks: [], gadget: job }, doc.files[0].content)).toBeNull();
    for (const f of doc.files.slice(1)) { const other = speak(doc, f.language); expect(prove(other, readRig(other), { tasks: [], gadget: jobOf(idea, readRig(other))! }, f.content), f.language).toBeNull(); }
    // The list of parts is what's on the bench.
    const listed: Record<string, number> = {};
    for (const n of partsFor(idea, board)) listed[n.type === "resistor" ? `resistor ${parseFloat(n.value!) * (n.value!.includes("k") ? 1000 : 1)}` : n.type] = n.count;
    expect(count(doc)).toEqual(listed);
    // And so are the lines about wiring: every wire in the recipe is really there.
    const net = buildNetlist(doc), own = boardPart(doc)!, { rails } = boardSpec(own.type)!, of = (id: string) => doc.parts.filter((p) => p.type === id), rows = wiringOf(idea, board, language).flatMap((r) => r.rows.map((x) => `${r.type} ${x.leg}: ${x.to}`));
    for (const s of itemsOf(idea, kitOf(doc))) if ("wire" in s && !/undefined/.test(s.to)) {
      const [id, leg] = s.wire.split("."), type = itemsOf(idea, kitOf(doc)).flatMap((x) => ("add" in x && x.as === id ? [x.add] : []))[0]; if (type === "resistor" || !(s.to[0] === "@" || s.to in { V: 1, "5V": 1, GND: 1 })) continue;
      expect(net.netOf(of(type)[0].id, leg), s.wire).toBe(net.netOf(own.id, { V: rails.signal, "5V": rails.five, GND: "GND1" }[s.to] ?? s.to.slice(1)));
    }
    expect(rows.join()).not.toMatch(/undefined|\bnull\b/); expect(rows.length).toBeGreaterThan(2);
    expect(sentence(idea)).toMatch(/^[A-Z].*\.$/); expect(defOf(own.type).board).toBeTruthy();
  });
});

const withCode = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }, ...d.files.slice(1)] });
/** Follows "Show me where" from an empty bench to the last wire. */
export function follow(start: ProjectDoc): ProjectDoc {
  let d = start;
  for (const s of stepsOf(start)) if ("on" in s.goal) for (let i = 0; i < 14; i++) { const next = show(s.goal, d); if (!next) break; d = next; }
  return d;
}
/** Every plan a board can carry out, built step by step. */
export const stepsOn = (board: string, language: Language) => describe(`plans step by step on ${board} in ${language}`, () => {
  test.each(named(board))("%s: following the help finishes it", (id, idea) => {
    const start = stepByStep(idea, board, language), steps = stepsOf(start), wiring = steps.filter((s) => "on" in s.goal);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length); expect(start.lab).toEqual({ id, done: [] });
    expect(checkLab(start, true).done, "nothing is ticked at the start").toEqual([]);
    const d = follow(start), open = wiring.filter((s) => !checkGoal(s.goal, d).ok).map((s) => `${s.id}: ${missing(s.goal, d)}`);
    expect(open, d.wires.map((w) => `${w.from.part}.${w.from.pin} > ${w.to.part}.${w.to.pin}`).join("\n")).toEqual([]);
    expect(coach(d).filter((a) => a.kind === "danger").map((a) => a.title)).toEqual([]);
    const code = codeFor(d, "code")!; expect(code).toBeTruthy(); expect(checkLab(withCode(d, code), true)).toEqual({ done: steps.map((s) => s.id) });
    // The blank program it starts with does nothing, and never counts.
    expect(checkLab(d, true).done).toEqual(wiring.map((s) => s.id));
    // The finished project counts as well, although its parts were put down another way.
    const other = { ...finished(idea, board, language), lab: { id, done: [] } }; expect(checkLab(other, true).done).toEqual(steps.map((s) => s.id));
    // Without its last wire it isn't finished any more, and says which one is gone.
    const cut = { ...withCode(d, code), wires: d.wires.slice(0, -1) }, left = checkLab(cut, true).done; expect(left.length).toBeLessThan(steps.length); expect(left).not.toContain("code");
    const lost = wiring.find((s) => !left.includes(s.id))!; expect(missing(lost.goal, cut)).toMatch(/^Nothing joins .+ to .+\.$/);
  }, 30_000);
});
