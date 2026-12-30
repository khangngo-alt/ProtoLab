import type { Element, PartDefinition } from "./types";

/** A sensor's output pin: driven when `volts` is known, otherwise not connected to anything inside. */
const output = (pin: string, volts: number | undefined, ohms = 1000): Element => volts === undefined ? { kind: "R", a: pin, b: "GND", ohms: 1e8, leak: true } : { kind: "V", p: pin, n: "GND", volts, rs: ohms, role: "signal", pin };
const uses = (amps: number): Element => ({ kind: "R", a: "VCC", b: "GND", ohms: 5 / amps });
const VCC = (rating: string, about = "Power for the sensor. Wire it to 5V.") => ({ name: "VCC", x: 0, y: 0, rating, about });

/** Centimetres. Past `max` there is nothing to bounce off. */
export const RANGE = { min: 2, max: 400, start: 50, none: 500 };
/** There and back at the speed of sound in a room. */
export const US_PER_CM = 58.3;
export const ultrasonic: PartDefinition = {
  type: "hc-sr04", name: "Distance sensor (HC-SR04)", category: "Inputs", spoken: "distance sensor",
  summary: "Sends out a sound too high to hear and times the echo. While it runs, drag the object in front of it.",
  keywords: ["ultrasonic", "distance", "hc-sr04", "sonar", "echo", "range", "sensor"],
  pins: [
    VCC("5V, 15 mA"), { name: "TRIG", x: 1, y: 0, label: "Trig", rating: "5V signal", about: "Input. Hold it HIGH for 10 microseconds to send a ping. Wire it to an output pin." },
    { name: "ECHO", x: 2, y: 0, label: "Echo", rating: "5V signal", about: "Output. Stays HIGH for as long as the sound was travelling. Read it with pulseIn(), or time_pulse_us() in Python. Pico, ESP32 and Raspberry Pi pins only take 3.3V, so there it needs two resistors in between." },
    { name: "GND", x: 3, y: 0, rating: "0V", about: "Wire it to GND." },
  ],
  box: { x: -5.5, y: -7.4, w: 14, h: 7.8 },
  joined: [], pluggable: true, defaults: {},
  fields: [{ key: "cm", label: "Distance", kind: "range", live: true, min: RANGE.min, max: RANGE.none, step: 1, start: RANGE.start, unit: "cm" }],
  power: { plus: "VCC", minus: "GND", min: 4.5, max: 5.5, signals: ["TRIG", "ECHO"] },
  elements: (_p, _pins, act) => [uses(0.015), { kind: "R", a: "TRIG", b: "GND", ohms: 1e7, leak: true }, output("ECHO", act.off ? undefined : act.echo ? 5 : 0, 300)],
};

export const CLIMATE = { temp: 22, humid: 45 };
export const DHT_LIMITS = { DHT11: { temp: [0, 50], humid: [20, 80], step: 1 }, DHT22: { temp: [-40, 80], humid: [0, 100], step: 0.1 } } as const;
export const dhtKind = (p: { props: Record<string, unknown> }): "DHT11" | "DHT22" => (p.props.kind === "DHT22" ? "DHT22" : "DHT11");
export const dht: PartDefinition = {
  type: "dht", name: "Temperature sensor (DHT11/22)", category: "Inputs", spoken: "temperature sensor",
  summary: "Measures temperature and humidity. Read it with the DHT library, at most once every 2 seconds. The blue one is a DHT11, the white one a DHT22.",
  keywords: ["dht11", "dht22", "temperature", "humidity", "climate", "weather", "sensor"],
  pins: [
    VCC("3.3-5V", "Power for the sensor. Wire it to 5V, or to 3.3V on a Pico, ESP32 or Raspberry Pi."), { name: "DATA", x: 1, y: 0, label: "Data", rating: "Same voltage as VCC", about: "Carries both readings. A 10 kΩ resistor from here to VCC keeps long wires reliable." },
    { name: "NC", x: 2, y: 0, label: "Not used", about: "Not connected to anything inside. Leave it empty." }, { name: "GND", x: 3, y: 0, rating: "0V", about: "Wire it to GND." },
  ],
  box: { x: -1.4, y: -7.4, w: 5.8, h: 7.8 },
  joined: [], pluggable: true, defaults: { kind: "DHT11" },
  fields: [
    { key: "kind", label: "Type", kind: "choice", choices: ["DHT11", "DHT22"] },
    { key: "temp", label: "Temperature", kind: "range", live: true, min: -10, max: 50, step: 1, start: CLIMATE.temp, unit: "°C" },
    { key: "humid", label: "Humidity", kind: "range", live: true, min: 0, max: 100, step: 1, start: CLIMATE.humid, unit: "%" },
  ],
  power: { plus: "VCC", minus: "GND", min: 3, max: 5.5, signals: ["DATA"] },
  // On a 3.3V board it matters that the sensor rests its wire at its own supply. `high` turns that on.
  elements: (_p, _pins, act) => [uses(0.001), act.high ? { kind: "R", a: "DATA", b: "VCC", ohms: 5000 } : { kind: "R", a: "DATA", b: "GND", ohms: 1e8, leak: true }],
};

/** A real one can need a minute to settle. Nobody wants to wait that long here. */
export const PIR_WARM_S = 5, PIR_HOLD_S = 3;
export const pir: PartDefinition = {
  type: "pir", name: "Motion sensor (PIR)", category: "Inputs", spoken: "motion sensor",
  summary: `Goes HIGH for a few seconds when something warm moves. It warms up for ${PIR_WARM_S} seconds first; a real one needs up to a minute. While it runs, press Wave.`,
  keywords: ["pir", "motion", "movement", "hc-sr501", "infrared", "alarm", "sensor"],
  pins: [VCC("5-12V"), { name: "OUT", x: 1, y: 0, label: "Out", rating: "3.3V signal", about: "HIGH after movement, LOW otherwise. Read it like a button." }, { name: "GND", x: 2, y: 0, rating: "0V", about: "Wire it to GND." }],
  box: { x: -3, y: -8.4, w: 8, h: 8.8 },
  joined: [], pluggable: true, defaults: {}, fields: [{ key: "wave", label: "Wave at it", kind: "press", live: true }],
  power: { plus: "VCC", minus: "GND", min: 4.5, max: 20, signals: ["OUT"] },
  elements: (_p, _pins, act) => [uses(0.001), output("OUT", act.off ? undefined : act.out ? 3.3 : 0)],
};

/** Volts out of the soil sensor when bone dry and when soaked. It has its own regulator, so the supply doesn't matter. */
export const SOIL = { wet: 60, dry: 2.8, soaked: 1.2 };
export const soil: PartDefinition = {
  type: "soil", name: "Soil moisture sensor", category: "Inputs", spoken: "soil sensor",
  summary: "Tells how wet the soil is. Push the blade into a plant pot. The voltage drops as the soil gets wetter.",
  keywords: ["soil", "moisture", "plant", "water", "garden", "capacitive", "sensor"],
  pins: [
    { name: "GND", x: 0, y: 0, rating: "0V", about: "Wire it to GND." }, { ...VCC("3.3-5V, 5 mA", "Power for the sensor. Wire it to 5V, or to 3.3V on a Pico, ESP32 or Raspberry Pi."), x: 1 },
    { name: "AOUT", x: 2, y: 0, label: "Aout", rating: "Up to 3V", about: "A voltage that is high in dry soil and low in wet soil. Wire it to an analog pin." },
  ],
  box: { x: -2.4, y: -10.4, w: 6.8, h: 10.8 },
  joined: [], pluggable: true, defaults: {},
  fields: [{ key: "wet", label: "Moisture", kind: "range", live: true, min: 0, max: 100, step: 1, start: SOIL.wet, unit: "%" }],
  power: { plus: "VCC", minus: "GND", min: 3, max: 5.5, signals: ["AOUT"] },
  logic: (_p, _act, see) => ({ on: see.volts("VCC") - see.volts("GND") > 2.9 }),
  elements: (_p, _pins, act) => [uses(0.005), output("AOUT", act.on ? SOIL.dry - ((SOIL.dry - SOIL.soaked) * Math.min(100, Math.max(0, Number(act.wet ?? SOIL.wet)))) / 100 : undefined)],
};
