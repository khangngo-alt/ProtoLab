import type { Scalar } from "./cpp/parser";
import type { Native } from "./natives";
import type { Value } from "./ops";

/** An object a library adds to the language. Running code holds a number that stands for it. */
export type LibraryType = "Servo" | "DHT";
export interface Library {
  type: LibraryType;
  /** What goes in the brackets when one is created. Returns the object's number. */
  create: Native;
  /** The object is always the first argument. */
  methods: Record<string, Native>;
  /** The pin argument, for comparing the code with the wiring: which call names it, and whether the board drives that pin. */
  pin: { in: string; out: boolean };
  constants: Record<string, number>;
  example: string;
}
const n = (v: Value) => v as number;

/** The libraries ProtoLab knows, by the file a sketch includes. */
export const LIBRARIES: Record<string, Library> = {
  "Servo.h": {
    type: "Servo", example: "Servo arm;", constants: {}, pin: { in: "attach", out: true },
    create: { args: [], ret: "void", run: (h) => h.servoNew() },
    methods: {
      attach: { args: ["i16", "i16", "i16"], optional: 2, ret: "u8", us: 10, run: (h, [s, pin, min, max]) => h.servoAttach(n(s), n(pin), min === undefined ? 544 : n(min), max === undefined ? 2400 : n(max)) },
      write: { args: ["i16"], ret: "void", us: 10, run: (h, [s, v]) => h.servoWrite(n(s), n(v)) },
      writeMicroseconds: { args: ["i16"], ret: "void", us: 10, run: (h, [s, us]) => h.servoPulse(n(s), n(us)) },
      read: { args: [], ret: "i16", us: 5, run: (h, [s]) => h.servoRead(n(s)) },
      attached: { args: [], ret: "bool", us: 2, run: (h, [s]) => h.servoAttached(n(s)) },
      detach: { args: [], ret: "void", us: 5, run: (h, [s]) => h.servoDetach(n(s)) },
    },
  },
  "DHT.h": {
    type: "DHT", example: "DHT dht(2, DHT11);", constants: { DHT11: 11, DHT12: 12, DHT21: 21, DHT22: 22, AM2301: 21, AM2302: 22 }, pin: { in: "create", out: false },
    create: { args: ["u8", "u8", "u8"], optional: 1, ret: "void", run: (h, [pin, type]) => h.dhtNew(n(pin), n(type)) },
    methods: {
      begin: { args: ["u8"], optional: 1, ret: "void", us: 10, run: (h, [d]) => h.dhtBegin(n(d)) },
      readTemperature: { args: ["bool", "bool"], optional: 2, ret: "float", us: 20, run: (h, [d, fahrenheit]) => { const c = h.dhtRead(n(d), "temp"); return fahrenheit ? c * 1.8 + 32 : c; } },
      readHumidity: { args: ["bool"], optional: 1, ret: "float", us: 20, run: (h, [d]) => h.dhtRead(n(d), "humid") },
    },
  },
};
export const LIBRARY_TYPES = Object.values(LIBRARIES).map((l) => l.type);
export const libraryOf = (t: unknown): Library | undefined => Object.values(LIBRARIES).find((l) => l.type === t);
/** What to say when a sketch uses a library's type without including it. */
export function missingInclude(name: string): string | undefined {
  const file = Object.keys(LIBRARIES).find((f) => LIBRARIES[f].type === name);
  return file && `${name} comes from a library. Add #include <${file}> as the first line of your sketch.`;
}
export const isLibraryType = (t: Scalar): t is LibraryType => (LIBRARY_TYPES as string[]).includes(t);
