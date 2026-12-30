import type { Part } from "@protolab/shared";

export interface PinDef {
  name: string;
  /** Position in 0.1-inch units, relative to the part's origin. */
  x: number;
  y: number;
  /** What the student sees: "D9 (PWM)", "5V". Defaults to `name`. */
  label?: string;
  rating?: string;
  about: string;
}

export interface PinState { mode: "input" | "input_pullup" | "input_pulldown" | "output"; level: 0 | 1; /** 0..1 while the pin is switching by itself, from PWM or tone() */ duty?: number; /** How often it switches, for tone(). PWM uses the board's own rate. */ hz?: number }
export type PinStates = Record<string, PinState>;
/** What the student is doing to the part right now, e.g. holding a button. Never saved. */
export type Interaction = Record<string, number | boolean>;

/** Electrical primitives. `a`, `b`, `p`, `n`, `k` are pin names on the same part. */
export type Element =
  | { kind: "R"; a: string; b: string; ohms: number; leak?: boolean; /** A motor inside, which pulls a lot of current. */ load?: boolean }
  /** A motor: its winding, and the voltage it makes against its supply while it spins. */
  | { kind: "M"; a: string; b: string; ohms: number; emf: number }
  | { kind: "V"; p: string; n: string; volts: number; rs: number; role: "supply" | "io" | /** Driven by a sensor or driver chip. */ "signal"; pin: string; /** Holds this current by lowering its voltage, like a bench supply. */ limit?: number }
  /** `name` tells apart the lights in one part, such as an RGB LED's three. `silent` marks a diode that isn't a light, and `junction` one that is only part of a transistor. */
  | { kind: "D"; a: string; k: string; vf: number; rs: number; name?: string; silent?: boolean; junction?: boolean }
  | { kind: "C"; a: string; b: string; farads: number };

export type Language = "cpp" | "python";
export interface Board {
  /** How messages refer to it: "Uno". */
  short: string;
  /** Which chip runs the code. It decides the size of an int, among other things. */
  chip: "avr" | "rp2040" | "esp32" | "bcm2711";
  /** Every language it can run. A new project starts in the first. */
  languages: Language[];
  /** The language in use. `specOf` sets this to match the project's code. */
  language: Language;
  /** What differs when it runs Python, on a board that can do both. */
  inPython?: Partial<Pick<Board, "reading" | "i2c">>;
  /** Pins a sketch can use, digital first. */
  io: string[];
  /** Pins that only reach something on the board itself. */
  inner: string[];
  /** The pin's number in code, and back again. */
  numberOf(name: string): number;
  nameOf(n: number): string;
  /** Pins that measure voltage, and what they give at full voltage. A Raspberry Pi has none. */
  analog: string[];
  reading: number;
  /** Pins that only work with analogRead(). */
  analogOnly: string[];
  /** Pins that can read but never switch anything. */
  inputOnly?: string[];
  /** Pins that can feel a finger. */
  touch?: string[];
  /** PWM pins and how many times a second each one switches. */
  pwm: Record<string, number>;
  /** The voltage its pins work at. */
  vcc: number;
  /** Its power pins: the one signals are measured against, the 5V one, and the one for outside supplies. */
  rails: { signal: string; five: string; outside: string };
  /** The most each power pin survives, in volts. Every other pin survives half a volt over `vcc`. */
  most: Record<string, number>;
  /** Amps a pin is happy to give, and the most before damage. */
  amps: { good: number; most: number };
  /** Pairs of pins that can be SDA and SCL. The first is the usual one. */
  i2c: [sda: string, scl: string][];
  /** The pin behind the board's own LED, or "" when code can't reach one. */
  led: string;
  /** Pins that carry Serial, if it uses any. */
  serial?: { rx: string; tx: string };
}

/** What a chip can tell about its own pins. `drivenWith` is true when something sets this pin's voltage relative to the other. */
export interface Senses { volts(pin: string): number; drivenWith(pin: string, ref: string): boolean; /** What the chip's own source at this pin gives, in amps. */ amps(pin: string): number }

export interface PropField { key: string; label: string; kind: "ohms" | "choice" | "number" | "range" | /** A button that does something once. */ "press" | /** A remote control's buttons. */ "keys"; /** What the student is doing right now, so it is never saved. */ live?: boolean; choices?: string[]; min?: number; max?: number; step?: number; unit?: string; /** Where a live setting begins. */ start?: number }

export interface PartDefinition {
  type: string;
  name: string;
  category: "Boards" | "Power" | "Prototyping" | "Basic components" | "Inputs" | "Outputs";
  /** Set on parts that run a sketch. */
  board?: Board;
  /** What the Lab TA calls it in a sentence: "knob", "RGB LED". Defaults to the name. */
  spoken?: string;
  summary: string;
  keywords: string[];
  pins: PinDef[];
  /** Bounding box in grid units, relative to the origin. */
  box: { x: number; y: number; w: number; h: number };
  /** Pins that are permanently the same piece of metal. */
  joined: string[][];
  /** True when the leads push into breadboard holes. */
  pluggable: boolean;
  isBreadboard?: boolean;
  defaults: Part["props"];
  fields: PropField[];
  /** Where its power goes in, for parts that need some. */
  power?: { plus: string; minus: string; min: number; max: number; signals: string[] };
  /** For chips whose outputs depend on their inputs. The answer is handed to `elements` until it stops changing. */
  logic?(part: Part, act: Interaction, see: Senses): Interaction;
  elements(part: Part, pins: PinStates, act: Interaction): Element[];
}
