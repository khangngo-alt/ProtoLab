import type { ProjectDoc } from "@protolab/shared";
import { coach } from "../circuit/coach";
import { checkCircuit } from "../circuit/rules";
import { newProjectDoc } from "../lib/starter";
import { boardPart, findDef } from "../parts/registry";
import { setProp } from "../workbench/edit";
import { stepsOf, type Goal } from "./labs";
import { link, put } from "./place";
import { need, type Need } from "./wiring";

/** How many of the lab's wiring steps hold, or -1 for something dangerous. */
const worth = (doc: ProjectDoc) => (checkCircuit(doc).some((f) => f.severity === "danger") ? -1 : stepsOf(doc).filter((s) => "on" in s.goal && !need(s.goal, doc)).length);
/** Mistakes that have to be put right before anything new is added. */
const FIRST = new Set(["led-reversed", "light-stuck"]);
/** The bench with the next part or wire in place, or null when there is nothing to draw. */
export function show(goal: Goal, doc: ProjectDoc): ProjectDoc | null {
  const board = boardPart(doc);
  if (!board) return null;
  if (!doc.parts.some((p) => findDef(p.type)?.isBreadboard)) {
    const fresh = newProjectDoc(board.type).parts.find((p) => findDef(p.type)?.isBreadboard);
    return fresh ? { ...doc, parts: [fresh, ...doc.parts] } : null;
  }
  const n = "on" in goal ? need(goal, doc) : null, mine = n && draw(doc, n);
  const wrong = coach(doc).find((a) => a.kind === "danger" || FIRST.has(a.rule));
  // A missing wire can be the whole danger. Then the lab's own next step beats general advice.
  if (mine && wrong?.kind === "danger" && worth(mine) >= 0) return mine;
  const move = wrong?.moves.find((m) => m.doc.parts !== doc.parts || m.doc.wires !== doc.wires);
  if (move) return move.doc;
  if (!("run" in goal)) return mine;
  const r = goal.run === "dimmer" && doc.parts.find((p) => p.type === "resistor");
  return r ? setProp(doc, r.id, "ohms", 1000) : null;
}
const draw = (doc: ProjectDoc, n: Need): ProjectDoc | null =>
  "place" in n ? put(doc, n, worth) : "join" in n ? (n.join.every((r) => findDef(doc.parts.find((p) => p.id === r.part)?.type ?? "")?.pins.some((p) => p.name === r.pin)) ? link(doc, n.join, n.instead) : null) : { ...doc, parts: doc.parts.map((p) => (p.id === n.set ? { ...p, props: { ...p.props, ...n.props } } : p)) };
