import type { ProjectDoc } from "@protolab/shared";
import { pinLabel, specOf } from "../circuit/board";
import { boardPart, defOf } from "../parts/registry";
import type { Board } from "../parts/types";

/** The pins a lab suggests. Any other pin that does the job counts just as well. */
interface Pins { led: string; button: string; knob: string; dimmed: string; buzzer: string; trig: string; echo: string }
const AVR: Pins = { led: "D13", button: "D2", knob: "A0", dimmed: "D9", buzzer: "D8", trig: "D9", echo: "D10" };
const PINS: Record<Board["chip"], Pins> = {
  avr: AVR,
  rp2040: { led: "GP15", button: "GP14", knob: "GP26", dimmed: "GP15", buzzer: "GP14", trig: "GP17", echo: "GP15" },
  esp32: { led: "GPIO23", button: "GPIO22", knob: "GPIO34", dimmed: "GPIO23", buzzer: "GPIO23", trig: "GPIO26", echo: "GPIO27" },
  bcm2711: { led: "GPIO17", button: "GPIO25", knob: "CH0", dimmed: "GPIO21", buzzer: "GPIO12", trig: "GPIO23", echo: "GPIO24" },
};
export type Style = "arduino" | "micropython" | "gpiozero";

/** Everything a lab's words and programs need to know about the board on the bench. */
export interface Kit {
  board: Board; style: Style; pins: Pins;
  /** The power pin parts are run from: "5V" or "3V3". */
  v: string;
  /** Pins that take 3.3V, so a 5V signal needs two resistors. */
  low: boolean;
  /** Measures through an analog chip. */
  chip: boolean;
  /** The board is pushed into the breadboard. */
  plugged: boolean;
  /** A pin the way a person would say it: "pin 13", "GP15". */
  say(name: string): string;
  /** A pin the way code says it: "13", "A0". */
  num(name: string): string;
}
export function kitOf(doc: ProjectDoc): Kit {
  const board = specOf(doc), own = boardPart(doc), avr = board.chip === "avr";
  return {
    board, style: board.language === "cpp" ? "arduino" : board.chip === "bcm2711" ? "gpiozero" : "micropython", pins: PINS[board.chip],
    v: pinLabel(board.rails.signal), low: board.vcc < 5, chip: !board.analog.length, plugged: !!own && defOf(own.type).pluggable,
    say: (n) => (avr && n.startsWith("D") ? `pin ${n.slice(1)}` : pinLabel(n)),
    num: (n) => (avr && n.startsWith("A") ? n : n.startsWith("CH") ? n.slice(2) : String(board.numberOf(n))),
  };
}
export const hasBoard = (doc: ProjectDoc) => !!boardPart(doc);
