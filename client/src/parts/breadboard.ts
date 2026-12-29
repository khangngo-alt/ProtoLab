import type { PartDefinition, PinDef } from "./types";

/** y position of each lettered row; e and f sit either side of the centre gap. */
export const ROWS = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 } as const;
const UPPER = ["a", "b", "c", "d", "e"] as const;
const LOWER = ["f", "g", "h", "i", "j"] as const;
export const RAILS = [
  { id: "tn", y: 1, sign: "-" }, { id: "tp", y: 2, sign: "+" },
  { id: "bn", y: 19, sign: "-" }, { id: "bp", y: 20, sign: "+" },
] as const;

function build(cols: number, railHoles: number, about: Pick<PartDefinition, "type" | "name" | "summary" | "keywords">): PartDefinition {
  const pins: PinDef[] = [];
  const joined: string[][] = [];
  for (let c = 1; c <= cols; c++) for (const half of [UPPER, LOWER]) {
    joined.push(half.map((r) => `${r}${c}`));
    for (const r of half) pins.push({
      name: `${r}${c}`, x: 1 + c, y: ROWS[r],
      about: `Connected inside the board to ${half[0]}${c}-${half[4]}${c}. The centre gap separates it from the other side.`,
    });
  }
  for (const rail of RAILS) {
    const names = Array.from({ length: railHoles }, (_, i) => `${rail.id}${i + 1}`);
    names.forEach((name, i) => pins.push({
      name, x: 3 + i + Math.floor(i / 5), y: rail.y, label: `${rail.sign} rail`,
      about: `Every hole along this ${rail.sign} rail is connected. The rail has no power until you wire it to a supply.`,
    }));
    joined.push(names);
  }
  return {
    ...about, category: "Prototyping", pins, joined, box: { x: 0, y: 0, w: cols + 3, h: 21 },
    pluggable: false, isBreadboard: true, defaults: {}, fields: [], elements: () => [],
  };
}

export const breadboardHalf = build(30, 25, {
  type: "breadboard-half", name: "Half-size breadboard", keywords: ["breadboard", "protoboard", "400"],
  summary: "Push parts in to connect them without soldering. Hover a hole to see what it joins.",
});
export const breadboardFull = build(63, 50, {
  type: "breadboard-full", name: "Full-size breadboard", keywords: ["breadboard", "protoboard", "830", "large", "big"],
  summary: "Twice the room of the half-size board, and it works the same way. The rails run the full length.",
});
