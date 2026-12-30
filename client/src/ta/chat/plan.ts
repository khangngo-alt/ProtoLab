import type { DialKind } from "../../circuit/hardware";

/** What the student asked for, in a form that can be adjusted, written as code and checked. Times are in milliseconds. */
export type Action =
  | { do: "on" | "off"; lamps: string[] }
  /** Repeats forever, unless `times` is set. `times` without `rest` runs once; with `rest` it repeats after a pause. */
  | { do: "blink"; lamps: string[]; on: number; off: number; times?: number; rest?: number }
  /** `ms` is the time to go from dark to full, and again back to dark. */
  | { do: "fade"; lamps: string[]; ms: number }
  | { do: "chase"; steps: { lamps: string[]; ms: number }[]; rest?: number; traffic?: boolean }
  | { do: "print"; text: string; every?: number }
  /** Prints a line whenever the button changes. */
  | { do: "report"; button: string };
export interface Task {
  /** `hold` runs while the button is down (or once per press for things that finish). `toggle` starts and stops with each press. */
  when: "always" | "hold" | "toggle";
  button?: string;
  act: Action;
  otherwise?: Action;
}
export type GadgetKind = DialKind | "switch" | "buzzer" | "rgb" | "digit" | "servo" | "motor" | "sonar" | "climate" | "motion" | "lcd" | "oled" | "tilt" | "pad" | "stepper" | "remote";
/** One whole job for a knob, sensor, buzzer, RGB LED or display. `button` may be a pushbutton or a slide switch. */
export type Gadget =
  | { do: "dim"; lamps: string[]; dial: string; kind: DialKind; /** Judges a student's own program: any amount in either direction will do. */ wide?: boolean }
  | { do: "readout"; dial: string; kind: DialKind; every: number }
  | { do: "sense"; lamps: string[]; dial: string; on: "dark" | "bright" }
  | { do: "follow"; lamps: string[]; button: string }
  | { do: "beep"; buzzer: string; button?: string; every?: number; times?: number }
  | { do: "color"; rgb: string; name: string; mix: [number, number, number] }
  | { do: "count"; digit: string; from: number; to: number; ms: number }
  | { do: "digit"; digit: string; n: number };
/** One whole job for a servo, a motor, or a distance, temperature or motion sensor. */
export type Motion =
  /** `ms` is the time from one end to the other. */
  | { do: "sweep"; servo: string; from: number; to: number; ms: number }
  | { do: "angle"; servo: string; angle: number }
  | { do: "steer"; servo: string; dial: string; kind: DialKind; wide?: boolean }
  | { do: "measure"; sonar: string; every: number }
  | { do: "weather"; climate: string; what: "temperature" | "humidity" | "both"; every: number }
  /** Each touch of the pad flips the LEDs. */
  | { do: "tap"; pad: string; lamps: string[] }
  | { do: "feel"; pad: string; every: number }
  /** Percent of full speed. Below zero is backwards. */
  | { do: "spin"; motor: string; speed: number }
  | { do: "throttle"; motor: string; dial: string; kind: DialKind; wide?: boolean }
  /** Switches things on when a sensor notices something, or off if `off` is set. */
  | { do: "react"; sensor: string; on: Event; limit: number; off: boolean; lamps: string[]; buzzer?: string; motor?: string; /** Swings to 90 degrees, and back to 0. */ servo?: string; /** Tested with the sensor far to each side, so the student may pick a limit of their own. */ wide?: boolean };
export type Event = "near" | "hot" | "cold" | "moved" | "pressed" | "touched" | "dark" | "bright" | "dry" | "wet" | "tilted";
/** Events read off a dial: which one, and whether they are at its low end. */
export const DIAL_EVENTS: Partial<Record<Event, { kind: DialKind; low: boolean }>> = { dark: { kind: "ldr", low: true }, bright: { kind: "ldr", low: false }, dry: { kind: "soil", low: true }, wet: { kind: "soil", low: false } };
/** One whole job for a screen or the tilt sensor. `lcd` is false for the OLED. */
export type Show =
  | { do: "words"; screen: string; lcd: boolean; text: string; scroll: boolean }
  /** Keeps a reading on the screen up to date. `part` is what it comes from. */
  | { do: "live"; what: "temperature" | "humidity" | "weather" | "distance" | "knob" | "light" | "soil" | "seconds" | "tilt"; screen: string; lcd: boolean; part?: string; wide?: boolean }
  | { do: "smile"; screen: string; lcd: boolean }
  | { do: "tilts"; tilt: string }
  /** Looks for every I2C address that answers. */
  | { do: "scan" };
/** One whole job for a stepper motor or a remote control. */
export type Extra =
  /** `degrees` of 0 keeps turning. `back` goes there and back, over and over. */
  | { do: "turn"; stepper: string; degrees: number; back: boolean; way: 1 | -1; rpm: number }
  /** Each press of one button flips the LEDs. */
  | { do: "remote"; remote: string; lamps: string[]; key: number }
  | { do: "keys"; remote: string };
export type Job = Gadget | Motion | Show | Extra;
/** Either ordinary LED and button tasks, or one gadget job. */
export interface Plan { tasks: Task[]; gadget?: Job }

export const lampsOf = (a?: Action): string[] => !a ? [] : a.do === "chase" ? [...new Set(a.steps.flatMap((s) => s.lamps))] : "lamps" in a ? a.lamps : [];
export const runsOnce = (a: Action) => a.do === "blink" && a.times !== undefined && a.rest === undefined;
/** Length of one full cycle. */
export const cycle = (a?: Action): number => !a ? 0 : a.do === "blink" ? (a.on + a.off) * (a.times ?? 1) + (a.rest ?? 0) : a.do === "fade" ? a.ms * 2
  : a.do === "chase" ? a.steps.reduce((n, s) => n + s.ms, a.rest ?? 0) : a.do === "print" ? a.every ?? 0 : 0;
