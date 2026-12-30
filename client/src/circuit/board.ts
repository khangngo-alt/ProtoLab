import type { Part } from "@protolab/shared";
import { boardPart, boardSpec } from "../parts/registry";
import type { Board, Language, PartDefinition } from "../parts/types";

const inPython = new Map<Board, Board>();
/** The board as it is when its code is in this language. A language it can't run changes nothing. */
export function runs(board: Board, language: Language | undefined): Board {
  if (!language || language === board.language || !board.languages.includes(language)) return board;
  const made = inPython.get(board) ?? { ...board, ...board.inPython, language };
  inPython.set(board, made);
  return made;
}
/** The board on the bench, in the language its code is written in. Without one, advice is written for an Uno. */
export const specOf = (doc: { parts: Part[]; files?: { language: Language }[] }): Board => runs(boardSpec(boardPart(doc)?.type) ?? boardSpec("arduino-uno")!, doc.files?.[0]?.language);
/** How a pin is called in a sentence. */
export const pinLabel = (pin: string) => pin.replace(/^D(\d+)$/, "pin $1").replace(/^GND\d$/, "GND").replace("3V3", "3.3V").replace("VBUS", "VBUS (5V)").replace(/^(5V|3.3V)_2$/, "$1");
export const isRail = (board: Board, pin: string) => /^(3V3|5V)(_2)?$/.test(pin) || Object.values(board.rails).includes(pin);
/** The board pin that should power a part: the signal voltage when that's enough, or else 5V. */
export const feedOf = (board: Board, def: PartDefinition): string => (board.vcc >= (def.power?.min ?? 0) ? board.rails.signal : board.rails.five);
/** "A0 to A5" */
export const analogRange = (board: Board) => (board.chip === "esp32" ? `GPIO${pinRuns(board.analog.map(board.numberOf))}` : `${board.analog[0]} to ${board.analog.at(-1)}`);

const article = (short: string) => (/^[AEIOU]/.test(short) ? "An" : "A");
/** "A Pico" or "An ESP32". */
export const aBoard = (b: Board) => `${article(b.short)} ${b.short}`;
/** "1 to 5, 12 to 19 and 21" */
export function pinRuns(numbers: number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) { const last = runs.at(-1); if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]); }
  const said = runs.map(([a, b]) => (a === b ? String(a) : `${a} to ${b}`));
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0];
}
/** What to say when code names a pin this board doesn't have. */
export function noPin(b: Board, n: number): string {
  if (b.chip === "rp2040") return `A Pico has no pin ${n} you can use. Its pins are GP0 to GP22 and GP26 to GP28, and the number is the one after GP, not the position on the board.`;
  if (b.chip === "esp32") return `${n === 0 ? "GPIO0 is the BOOT button, and this board has no pin for it." : n > 5 && n < 12 ? `GPIO${n} is busy running the board's own memory, so it can't be used.` : `An ESP32 has no GPIO${n} you can use.`} Use ${pinRuns(b.io.map(b.numberOf))}.`;
  if (b.chip === "bcm2711") return `${n === 0 || n === 1 ? `GPIO${n} is kept for add-on boards.` : `A Raspberry Pi has no GPIO${n}.`} Use GPIO2 to GPIO27. The number is the one after GPIO, not the position on the header.`;
  return `${aBoard(b)} has no pin ${n > 13 && n < 22 ? b.nameOf(n) : n}. Use 0 to 13, or A0 to ${b.io.at(-1)}.`;
}
