import type { Element, Interaction, PartDefinition } from "./types";

/** A small hobby servo such as the SG90. The defaults draw moving current, because that is what a supply has to survive. */
export const SERVO_MIN_US = 544, SERVO_MAX_US = 2400;
/** Degrees per second with no load: 60 degrees in 0.1 s. */
export const SERVO_SPEED = 600;
const MOVING_OHMS = 23, IDLE_OHMS = 500;
export const servo: PartDefinition = {
  type: "servo", name: "Servo motor", category: "Outputs", spoken: "servo",
  summary: "An arm that turns to the angle you ask for, from 0 to 180 degrees. Control it with the Servo library.",
  keywords: ["servo", "sg90", "motor", "arm", "angle", "movement"],
  pins: [
    { name: "GND", x: 0, y: 0, label: "GND (brown)", rating: "0V", about: "The return path. Join it to the board's GND even when the servo has its own supply." },
    { name: "VCC", x: 1, y: 0, label: "Power (red)", rating: "4.8-6V, about 220 mA moving", about: "Power for the motor. 5V can run one small servo; several need their own supply." },
    { name: "SIG", x: 2, y: 0, label: "Signal (orange)", rating: "5V signal", about: "Takes a pulse 50 times a second. The pulse's length sets the angle. Use any digital pin." },
  ],
  box: { x: -4, y: -13, w: 10, h: 13.6 },
  joined: [], pluggable: false, defaults: {}, fields: [],
  power: { plus: "VCC", minus: "GND", min: 4, max: 6.5, signals: ["SIG"] },
  elements: (_p, _pins, act) => [
    { kind: "R", a: "VCC", b: "GND", ohms: act.moving === false ? IDLE_OHMS : MOVING_OHMS, load: true },
    { kind: "R", a: "SIG", b: "GND", ohms: 1e7, leak: true },
  ],
};

export const MOTOR_OHMS = 6;
/** Volts used up by friction, and the least that gets a stopped motor going. */
export const MOTOR_DRAG_V = 0.6, MOTOR_START_V = 1;
/** Full speed, for drawing. */
export const MOTOR_FULL_V = 6;
export const dcMotor: PartDefinition = {
  type: "dc-motor", name: "DC motor", category: "Outputs", spoken: "motor",
  summary: "Spins when current flows, and backwards when you swap the wires. It needs far more current than a pin can give, so use a driver.",
  keywords: ["motor", "dc", "fan", "wheel", "spin", "movement"],
  pins: [
    { name: "1", x: 0, y: 0, rating: "3-6V, up to 1 A starting", about: "Either wire can be +. Swapping them reverses the direction." },
    { name: "2", x: 2, y: 0, rating: "3-6V, up to 1 A starting", about: "Either wire can be +. Swapping them reverses the direction." },
  ],
  box: { x: -2.5, y: -10, w: 7, h: 10.6 },
  joined: [], pluggable: false, defaults: {}, fields: [],
  elements: (_p, _pins, act) => [{ kind: "M", a: "1", b: "2", ohms: MOTOR_OHMS, emf: Number(act.emf ?? 0) }],
};

const HIGH_V = 2.3, DROP_V = 1;
const OUTS = [["OUT1", "IN1", "A"], ["OUT2", "IN2", "A"], ["OUT3", "IN3", "B"], ["OUT4", "IN4", "B"]] as const;
export const l298n: PartDefinition = {
  type: "l298n", name: "L298N motor driver", category: "Outputs", spoken: "motor driver",
  summary: "Lets small signals from the board control up to two motors that run from a battery. It uses up about 2 V on the way.",
  keywords: ["l298n", "motor", "driver", "h-bridge", "h bridge", "speed", "direction"],
  pins: [
    { name: "OUT1", x: 0, y: 5, about: "Motor A, one side." }, { name: "OUT2", x: 0, y: 8, about: "Motor A, other side." },
    { name: "OUT3", x: 17, y: 5, about: "Motor B, one side." }, { name: "OUT4", x: 17, y: 8, about: "Motor B, other side." },
    { name: "12V", x: 2, y: 17, label: "12V (motor supply)", rating: "5-12V", about: "The motors' own supply, such as a battery's + terminal. Despite the name, anything from about 5 V works." },
    { name: "GND", x: 4, y: 17, rating: "0V", about: "Joins the battery's - terminal and the board's GND. Both have to be here." },
    { name: "5V", x: 6, y: 17, label: "5V (out)", rating: "5V output", about: "The driver makes 5V here from the motor supply. It isn't where the motor's power goes in." },
    { name: "ENA", x: 9, y: 17, label: "ENA (speed A)", rating: "5V signal", about: "Switches motor A on. Take the jumper off and wire it to a PWM pin to set the speed." },
    { name: "IN1", x: 10, y: 17, rating: "5V signal", about: "Direction for motor A. IN1 HIGH with IN2 LOW turns it one way." },
    { name: "IN2", x: 11, y: 17, rating: "5V signal", about: "Direction for motor A. IN2 HIGH with IN1 LOW turns it the other way." },
    { name: "IN3", x: 12, y: 17, rating: "5V signal", about: "Direction for motor B." }, { name: "IN4", x: 13, y: 17, rating: "5V signal", about: "Direction for motor B." },
    { name: "ENB", x: 14, y: 17, label: "ENB (speed B)", rating: "5V signal", about: "Switches motor B on. Take the jumper off and wire it to a PWM pin to set the speed." },
  ],
  box: { x: -0.9, y: -0.9, w: 18.8, h: 18.8 },
  joined: [], pluggable: false,
  defaults: { ena: "on", enb: "on" },
  fields: [{ key: "ena", label: "ENA jumper", kind: "choice", choices: ["on", "off"] }, { key: "enb", label: "ENB jumper", kind: "choice", choices: ["on", "off"] }],
  power: { plus: "12V", minus: "GND", min: 4.4, max: 35, signals: ["IN1", "IN2", "IN3", "IN4", "ENA", "ENB"] },
  /** Reads its inputs and decides what each output does. An unconnected input counts as LOW. */
  logic(part, _act, see): Interaction {
    const on = see.volts("12V") - see.volts("GND") > 4;
    const high = (pin: string) => see.drivenWith(pin, "GND") && see.volts(pin) - see.volts("GND") > HIGH_V;
    const enabled = { A: part.props.ena !== "off" || high("ENA"), B: part.props.enb !== "off" || high("ENB") };
    return { on, ...Object.fromEntries(OUTS.map(([out, input, side]) => [out, !on || !enabled[side] ? -1 : high(input) ? 1 : 0])) };
  },
  elements: (_p, _pins, act) => [
    ...["IN1", "IN2", "IN3", "IN4", "ENA", "ENB"].map((a): Element => ({ kind: "R", a, b: "GND", ohms: 1e7, leak: true })),
    { kind: "R", a: "12V", b: "GND", ohms: 1000 },
    ...(act.on ? [{ kind: "V", p: "5V", n: "GND", volts: 5, rs: 1, role: "signal", pin: "5V" } as Element] : []),
    ...OUTS.map(([out]): Element => act[out] === 1 ? { kind: "V", p: out, n: "12V", volts: -DROP_V, rs: 0.5, role: "signal", pin: out }
      : act[out] === 0 ? { kind: "V", p: out, n: "GND", volts: DROP_V, rs: 0.5, role: "signal", pin: out } : { kind: "R", a: out, b: "GND", ohms: 1e7, leak: true }),
  ],
};
