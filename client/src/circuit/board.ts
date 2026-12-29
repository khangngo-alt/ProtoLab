import type { Part } from "@protolab/shared";
import { boardPart, boardSpec } from "../parts/registry";
import type { Board, PartDefinition } from "../parts/types";

/** The board on the bench. Without one, advice is written for an Uno. */
export const specOf = (doc: { parts: Part[] }): Board => boardSpec(boardPart(doc)?.type) ?? boardSpec("arduino-uno")!;
/** How a pin is called in a sentence. */
export const pinLabel = (pin: string) => pin.replace(/^D(\d+)$/, "pin $1").replace(/^GND\d$/, "GND").replace("3V3", "3.3V").replace("VBUS", "VBUS (5V)");
export const isRail = (board: Board, pin: string) => pin === "3V3" || Object.values(board.rails).includes(pin);
/** The board pin that should power a part: the signal voltage when that's enough, or else 5V. */
export const feedOf = (board: Board, def: PartDefinition): string => (board.vcc >= (def.power?.min ?? 0) ? board.rails.signal : board.rails.five);
/** "A0 to A5" */
export const analogRange = (board: Board) => `${board.analog[0]} to ${board.analog.at(-1)}`;
