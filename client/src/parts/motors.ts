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
  joined: [], pluggable: false, defaults: {}, fields: [{ key: "shaft", label: "Shaft points (in 3D)", kind: "choice", choices: ["up", "sideways"] }],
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

/** The common 28BYJ-48. A step moves the magnet inside, and gears slow that down to 2048 steps for one turn of the shaft. */
export const STEPS_PER_TURN = 2048, COIL_OHMS = 50;
/** Half steps a second it can follow, which is a little over 17 turns a minute. */
export const STEPPER_FASTEST = 1200;
/** Amps in a coil before it pulls on the magnet. */
export const COIL_A = 0.04;
const WIRES = [["1", "Blue"], ["2", "Pink"], ["3", "Yellow"], ["4", "Orange"]] as const;
export const stepper: PartDefinition = {
  type: "stepper", name: "Stepper motor (28BYJ-48)", category: "Outputs", spoken: "stepper motor",
  summary: `Turns in small, exact steps: ${STEPS_PER_TURN} of them make one turn. It needs a ULN2003 driver between it and the pins.`,
  keywords: ["stepper", "step", "28byj-48", "28byj", "motor", "turn", "movement", "dial"],
  pins: [
    ...WIRES.map(([name, color], i) => ({ name, x: i, y: 0, label: `${color} wire`, rating: "5V, 100 mA", about: `One end of coil ${name}. Wire it to OUT${name} on the driver.` })),
    { name: "5", x: 4, y: 0, label: "Red wire", rating: "5V", about: "The other end of all four coils. Wire it to COM on the driver." },
  ],
  box: { x: -3, y: -11.4, w: 10, h: 12 },
  joined: [], pluggable: false, defaults: {}, fields: [{ key: "shaft", label: "Shaft points (in 3D)", kind: "choice", choices: ["up", "sideways"] }],
  elements: () => WIRES.map(([a]): Element => ({ kind: "R", a, b: "5", ohms: COIL_OHMS, load: true })),
};

const FOUR = ["1", "2", "3", "4"] as const;
export const uln2003: PartDefinition = {
  type: "uln2003", name: "ULN2003 stepper driver", category: "Outputs", spoken: "stepper driver",
  summary: "Four strong switches that small signals can control. Each one joins a coil of the stepper motor to GND, and lights a small LED.",
  keywords: ["uln2003", "stepper", "driver", "darlington", "motor", "28byj-48"],
  pins: [
    ...FOUR.map((n, i) => ({ name: `IN${n}`, x: 0, y: 3 + i, rating: "3.3-5V signal", about: `HIGH switches coil ${n} on. Wire it to a numbered pin.` })),
    { name: "-", x: 0, y: 9, rating: "0V", about: "Joins the board's GND, and the battery's - if there is one." },
    { name: "+", x: 0, y: 10, rating: "5V", about: "Power for the motor: the board's 5V, or a battery pack of 4 AAs." },
    ...FOUR.map((n, i) => ({ name: `OUT${n}`, x: 13, y: 3 + i, about: `Joins coil ${n} to GND while IN${n} is HIGH.` })),
    { name: "COM", x: 13, y: 7, label: "COM (red)", rating: "5V", about: "The motor's red wire goes here. It is joined to + inside." },
  ],
  box: { x: -0.9, y: -0.9, w: 14.8, h: 13 },
  joined: [["+", "COM"]], pluggable: false, defaults: {}, fields: [],
  power: { plus: "+", minus: "-", min: 4, max: 6.5, signals: FOUR.map((n) => `IN${n}`) },
  logic: (_p, _act, see) => Object.fromEntries(FOUR.map((n) => [`on${n}`, see.drivenWith(`IN${n}`, "-") && see.volts(`IN${n}`) - see.volts("-") > 2])),
  elements: (_p, _pins, act) => FOUR.flatMap((n): Element[] => [
    { kind: "R", a: `IN${n}`, b: "-", ohms: 1e7, leak: true },
    // Two transistors in a row, which take about 0.8 V and only pass current downwards.
    act[`on${n}`] ? { kind: "D", a: `OUT${n}`, k: "-", vf: 0.8, rs: 1, junction: true } : { kind: "R", a: `OUT${n}`, b: "-", ohms: 1e8, leak: true },
  ]),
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
