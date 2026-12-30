import type { ProjectDoc, Shape, ShapeKind, Side } from "@protolab/shared";
import { freshId } from "../../circuit/ids";

/** Millimetres in one step of the bench, which is a tenth of an inch. */
export const MM = 2.54;
export type Size = "w" | "d" | "h" | "wall";
export interface SizeField { key: Size; label: string; min: number; max: number }
interface Kind { name: string; about: string; fields: SizeField[]; start: Pick<Shape, "w" | "d" | "h"> & Partial<Shape>; /** The sides that a hole can go through. */ sides: Side[] }
const f = (key: Size, label: string, min = 1, max = 500): SizeField => ({ key, label, min, max });

export type OwnKind = Exclude<ShapeKind, "model">;
export const KINDS: Record<OwnKind, Kind> = {
  plate: { name: "Plate", about: "A flat sheet to put things on.", fields: [f("w", "Width"), f("d", "Depth"), f("h", "Thickness", 0.8, 50)], start: { w: 100, d: 70, h: 3 }, sides: ["top"] },
  box: { name: "Project box", about: "A box with a lid, to put a circuit in.", fields: [f("w", "Width", 10), f("d", "Depth", 10), f("h", "Height", 10), f("wall", "Wall thickness", 0.8, 10)], start: { w: 110, d: 80, h: 40, wall: 2, lid: "hidden" }, sides: ["front", "back", "left", "right", "bottom", "top"] },
  block: { name: "Block", about: "A solid block.", fields: [f("w", "Width"), f("d", "Depth"), f("h", "Height")], start: { w: 30, d: 30, h: 20 }, sides: ["top", "front", "right"] },
  cylinder: { name: "Cylinder", about: "A round post or spacer.", fields: [f("w", "Diameter"), f("h", "Height")], start: { w: 20, d: 20, h: 30 }, sides: ["top"] },
  wheel: { name: "Wheel", about: "A wheel with a hole for a shaft.", fields: [f("w", "Diameter", 5), f("h", "Thickness", 0.8, 100)], start: { w: 60, d: 60, h: 8, holes: [{ id: "shaft", on: "top", round: true, x: 0, y: 0, w: 5, h: 5 }] }, sides: ["top"] },
  arm: { name: "Lever arm", about: "A bar with round ends and a hole at each.", fields: [f("w", "Length", 5), f("d", "Width"), f("h", "Thickness", 0.8, 50)], start: { w: 60, d: 14, h: 4, holes: [{ id: "a", on: "top", round: true, x: -23, y: 0, w: 5, h: 5 }, { id: "b", on: "top", round: true, x: 23, y: 0, w: 3.4, h: 3.4 }] }, sides: ["top"] },
};
export const OWN = Object.keys(KINDS) as OwnKind[];
export const isOwnKind = (k: string): k is OwnKind => k in KINDS;
export const COLORS = ["#8fa3b5", "#e8e4da", "#d8574f", "#e8a13a", "#4fae73", "#4a86d8", "#8a6bd1", "#3a434c"];
export const COLOR_WORDS = ["grey", "white", "red", "orange", "green", "blue", "purple", "black"];
/** Holes that a screw slides through, a little wider than the screw. */
export const SCREWS = [["M2", 2.4], ["M2.5", 2.9], ["M3", 3.4], ["M4", 4.5], ["M5", 5.5]] as const;

export const isOwn = (s: Shape): s is Shape & { kind: OwnKind } => s.kind !== "model";
export const makeShape = (kind: OwnKind, x: number, z: number): Shape => ({ id: freshId("shape"), kind, x, z, up: 0, spin: 0, down: "bottom", color: COLORS[0], holes: [], ...structuredClone(KINDS[kind].start) });
const plain = (s: Shape) => s.name?.trim() || (isOwn(s) ? KINDS[s.kind].name : "Model");
/** What to call each shape. Several with the same name are numbered. */
export function shapeNames(shapes: Shape[]): Map<string, string> {
  const all = shapes.map(plain), seen = new Map<string, number>();
  return new Map(shapes.map((s, i) => { const n = (seen.get(all[i]) ?? 0) + 1; seen.set(all[i], n); return [s.id, all.filter((a) => a === all[i]).length > 1 ? `${all[i]} ${n}` : all[i]]; }));
}

/** The project without its shapes, for the workers. They only look at the circuit, and an imported model is large. */
export function bare(doc: ProjectDoc): ProjectDoc { if (!doc.shapes) return doc; const { shapes: _left, ...rest } = doc; return rest; }
/** Puts the shapes back on a project that a worker sent back. */
export const dress = (doc: ProjectDoc, from: ProjectDoc): ProjectDoc => (from.shapes ? { ...doc, shapes: from.shapes } : doc);
