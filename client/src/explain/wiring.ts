import { pinLabel } from "../circuit/board";
import { newProjectDoc, speak } from "../lib/starter";
import { kitOf, type Kit } from "../labs/boards";
import { MCP_WIRES } from "../parts/mcp3008";
import { boardSpec, defOf } from "../parts/registry";
import type { Language } from "../parts/types";

/** One line of "How to wire it". `check` says what it claims, so the tests can compare it with the finished example. */
export interface Row { leg: string; to: string; check?: { legs: string[]; on: "V" | "5V" | "GND" } | { legs: string[]; pins: string[]; /** Reached through a resistor. */ through?: true } }
export interface Wiring { rows: Row[]; note?: string }

/** Where each leg of a part goes on this board. The usual I2C pins can depend on the language. */
export function wiringFor(type: string, boardType: string, language?: Language): Wiring {
  const own = boardSpec(type) ? type : boardType, langs = boardSpec(own)!.languages, k = kitOf(speak(newProjectDoc(own), language && langs.includes(language) ? language : langs[0])), { board: b, pins, say } = k;
  const five = pinLabel(b.rails.five), [sda, scl] = b.i2c[0];
  const to = (rail: "V" | "5V" | "GND", leg: string, legs: string[]): Row => ({ leg, to: { V: k.v, "5V": five, GND: "GND" }[rail], check: { legs, on: rail } });
  const pin = (leg: string, legs: string[], ps: string[], text?: string, through?: true): Row => ({ leg, to: text ?? `Any numbered pin, such as ${ps.map(say).join(", ")}`, check: { legs, pins: ps, ...(through && { through }) } });
  const power = (rail: "V" | "5V", plus = "VCC", minus = "GND") => [to(rail, plus, [plus]), to("GND", minus, [minus])];
  const bus = [pin("SDA", ["SDA"], [sda], say(sda)), pin("SCL", ["SCL"], [scl], say(scl))];
  const rows = (...r: (Row | Row[])[]): Wiring => ({ rows: r.flat() });
  const analog = k.chip ? "CH0 on an analog chip (MCP3008), because this board can't measure voltage" : `An analog pin, such as ${say(pins.knob)}`;

  switch (type) {
    case "battery-9v": { const vin = b.most[b.rails.outside] >= 9 ? pinLabel(b.rails.outside) : ""; return { rows: [{ leg: "+", to: vin ? `${vin} on the board, or a motor driver's 12V pin` : "A motor driver's 12V pin" }, { leg: "−", to: "GND, on the driver and the board" }], note: vin ? `Never wire it to ${k.v}${k.low ? "" : " or 3.3V"}. That leads straight to the chip.` : `Never wire it to the ${b.short} itself. Even its power pin only takes about 5 V.` }; }
    case "battery-aa": return { rows: [{ leg: "+ (red)", to: "One side of a motor, or a driver's power pin" }, { leg: "− (black)", to: "GND, on the driver and the board" }], note: b.most[b.rails.outside] >= 9 ? `To run the board itself from it, use 6 batteries on ${pinLabel(b.rails.outside)}.` : `Don't run the ${b.short} itself from more than 3 batteries.` };
    case "buck": return { rows: [{ leg: "IN+", to: "The battery's +" }, { leg: "IN−", to: "The battery's −" }, { leg: "OUT+", to: "The power leg of your part" }, { leg: "OUT−", to: "The part's GND, and the board's GND" }], note: "Set the output voltage before you connect it." };
    case "npn": return { rows: [pin("Base (middle)", ["B"], [pins.trig], `Through ${k.low ? "470 Ω" : "1 kΩ"} to a pin, such as ${say(pins.trig)}`, true), to("GND", "Emitter", ["E"]), { leg: "Collector", to: "The motor's second wire" }, { leg: "Motor's first wire", to: "The battery's +" }, { leg: "Battery's −", to: "GND" }], note: "With the flat side facing you, the legs are emitter, base and collector." };
    case "ir-receiver": return rows(power("V"), pin("Out", ["OUT"], [pins.button]));
    case "stepper": return { rows: [{ leg: "Blue", to: "OUT1 on a ULN2003 driver" }, { leg: "Pink", to: "OUT2" }, { leg: "Yellow", to: "OUT3" }, { leg: "Orange", to: "OUT4" }, { leg: "Red", to: "COM" }], note: "A real one has a plug that fits the driver. The driver's page shows the rest." };
    case "uln2003": return { rows: [to("5V", "+", ["+"]), to("GND", "−", ["-"]), ...FOUR[b.chip].map((p, i) => pin(`IN${i + 1}`, [`IN${i + 1}`], [p])), { leg: "OUT1 to OUT4, COM", to: "The motor's five wires" }], note: "With a battery for the motor, join the battery's − to the board's GND." };
    case "bench-supply": return { rows: [{ leg: "+", to: "The power leg of your part" }, { leg: "−", to: "The part's GND, and the board's GND" }], note: "Set the voltage before you connect it." };
    case "breadboard-half": case "breadboard-full": return { rows: [{ leg: "+ rail", to: k.v }, { leg: "− rail", to: "GND" }, { leg: "Rows a to e", to: "The five holes with the same number are joined" }, { leg: "Rows f to j", to: "Joined the same way, but separate from a to e" }], ...(defOf(own).pluggable && { note: `Push the ${b.short} in across the centre gap, so its two rows of legs stay apart.` }) };
    case "resistor": return { rows: [{ leg: "One leg", to: "The same row as the LED's long leg" }, { leg: "Other leg", to: `${say(pins.led)}, or ${k.v} to keep the LED on` }], note: "Either way round is fine." };
    case "capacitor": return { rows: [{ leg: "Long leg (+)", to: "The side with the higher voltage" }, { leg: "Short leg (−)", to: "GND" }], note: "To smooth the power, put it between power and GND, close to the part. A ceramic one works either way round." };
    case "pushbutton": return { rows: [pin("One side", ["1a", "2a"], [pins.button]), to("GND", "Other side", ["1a", "2a"])], note: `Place it across the centre gap. Set the pin as an input with a pull-up${k.style === "gpiozero" ? ", which Button does for you" : ""}.` };
    case "touch-pad": return b.touch ? { rows: [{ leg: "Pad", to: `A touch pin, such as ${b.touch[0]}` }], note: "Nothing goes in between, and it needs no GND." } : { rows: [{ leg: "Pad", to: "GPIO4 on an ESP32" }], note: `${/^[AEIOU]/.test(b.short) && b.short !== "Uno" ? "An" : "A"} ${b.short} can't feel a touch. Swap to an ESP32 DevKit to use it.` };
    case "slide-switch": return { rows: [to("GND", "Left leg", ["1"]), to("V", "Right leg", ["2"]), pin("Middle leg", ["C"], [pins.button])] };
    case "potentiometer": return { rows: [to("V", "One outer leg", ["1", "2"]), to("GND", "Other outer leg", ["1", "2"]), k.chip ? { leg: "Middle leg", to: analog } : pin("Middle leg", ["W"], [pins.knob], analog)] };
    case "ldr": return { rows: [to("V", "One leg", ["1", "2"]), k.chip ? { leg: "Other leg", to: analog } : pin("Other leg", ["1", "2"], [pins.knob], analog), { leg: "10 kΩ resistor", to: "From that second leg to GND" }] };
    case "soil": return rows(power("V"), k.chip ? { leg: "Aout", to: analog } : pin("Aout", ["AOUT"], [pins.knob], analog));
    case "mcp3008": {
      const pi = kitOf(newProjectDoc("raspberry-pi-4")), rail = (leg: string, name: "3V3" | "GND"): Row => ({ leg, to: name === "GND" ? "GND" : pi.v, check: { legs: [leg], on: name === "GND" ? "GND" : "V" } });
      return { rows: [rail("VDD", "3V3"), rail("VREF", "3V3"), rail("AGND", "GND"), rail("DGND", "GND"), ...Object.entries(MCP_WIRES).map(([leg, n]): Row => { const name = pi.board.nameOf(n); return { leg, to: name, check: { legs: [leg], pins: [name] } }; }), { leg: "CH0 to CH7", to: "What you want to measure" }], note: k.chip ? "The notch marks the end with pin 1." : `These are Raspberry Pi pins. Your ${b.short} can measure voltage by itself, so it doesn't need this chip.` };
    }
    case "hc-sr04": return k.low
      ? { rows: [...power("5V"), pin("Trig", ["TRIG"], [pins.trig]), pin("Echo", ["ECHO"], [pins.echo], `Through 1 kΩ to a pin, such as ${say(pins.echo)}`, true), { leg: "2 kΩ resistor", to: "From that pin to GND" }], note: "Echo gives 5V. The two resistors bring it down to 3.3V, which this board can take." }
      : rows(power("5V"), pin("Trig", ["TRIG"], [pins.trig]), pin("Echo", ["ECHO"], [pins.echo]));
    case "dht": return rows(power("V"), pin("Data", ["DATA"], [pins.button]));
    case "pir": return { ...rows(power("5V"), pin("Out", ["OUT"], [pins.button])), ...(k.low && { note: "It runs from 5V, but its signal is only 3.3V, so it's safe for this board." }) };
    case "mpu6050": case "oled": return rows(power("V"), bus);
    case "lcd-i2c": return { ...rows(power("5V"), bus), ...(k.low && b.chip !== "bcm2711" && { note: "This screen holds SDA and SCL at 5V. Add 10 kΩ from each of them to GND, or use an OLED screen, which is easier here." }) };
    case "led": return { rows: [pin("Long leg", ["A"], [pins.led], `Through a 220 Ω resistor to a pin, such as ${say(pins.led)}`, true), to("GND", "Short leg", ["K"])] };
    case "rgb-led": return { rows: [...(["R", "G", "B"] as const).map((leg, i) => pin(["Red", "Green", "Blue"][i], [leg], [THREE[b.chip][i]], `Through 220 Ω to a pin that can dim, such as ${say(THREE[b.chip][i])}`, true)), to("GND", "Longest leg", ["COM"])], note: "On a common anode LED, the longest leg goes to power instead." };
    case "seven-segment": return { rows: [{ leg: "a to g", to: "Each through its own 220 Ω to its own pin" }, { leg: "Dot (dp)", to: "The same, if you want the dot" }, to("GND", "A middle leg", ["COM1"])], note: "Place it across the centre gap. On a common anode display, the middle leg goes to power instead." };
    case "buzzer-active": case "buzzer-passive": return { rows: [pin(type === "buzzer-active" ? "Long leg (+)" : "One leg", ["P"], [pins.buzzer]), to("GND", type === "buzzer-active" ? "Short leg (−)" : "Other leg", ["N"])] };
    case "servo": return rows(to("5V", "Red", ["VCC"]), to("GND", "Brown", ["GND"]), pin("Orange", ["SIG"], [pins.dimmed]));
    case "dc-motor": return { rows: [{ leg: "One wire", to: "OUT1 on a motor driver" }, { leg: "Other wire", to: "OUT2 on the driver" }], note: "Never wire it straight to a pin. The driver's page shows the rest." };
    case "l298n": return { rows: [{ leg: "OUT1, OUT2", to: "The motor's two wires" }, { leg: "12V", to: "The battery's +" }, { leg: "GND", to: "The battery's −, and the board's GND", check: { legs: ["GND"], on: "GND" } }, pin("IN1", ["IN1"], [pins.trig]), pin("IN2", ["IN2"], [pins.echo])], note: "To set the speed, take the ENA jumper off and wire ENA to a PWM pin." };
    case "lcd-1602": return { rows: [to("GND", "VSS, RW, K", ["VSS", "RW", "K"]), to("5V", "VDD", ["VDD"]), { leg: "V0", to: `The middle of a 10 kΩ knob between ${five} and GND` }, { leg: "RS, E, D4 to D7", to: "A numbered pin each" }, { leg: "A", to: `Through 220 Ω to ${five}` }, { leg: "D0 to D3", to: "Leave them empty" }], ...(k.low && { note: "It runs from 5V, but it understands 3.3V signals, because RW is on GND and it never answers." }) };
    default: return onBoard(k);
  }
}
/** Four free pins for a stepper motor's driver. */
export const FOUR: Record<Kit["board"]["chip"], [string, string, string, string]> = { avr: ["D8", "D9", "D10", "D11"], rp2040: ["GP10", "GP11", "GP12", "GP13"], esp32: ["GPIO16", "GPIO17", "GPIO18", "GPIO19"], bcm2711: ["GPIO17", "GPIO18", "GPIO27", "GPIO22"] };
/** Pins that can dim, for the three colours of an RGB LED. */
export const THREE: Record<Kit["board"]["chip"], [string, string, string]> = { avr: ["D9", "D10", "D11"], rp2040: ["GP13", "GP14", "GP15"], esp32: ["GPIO19", "GPIO22", "GPIO23"], bcm2711: ["GPIO22", "GPIO23", "GPIO24"] };

/** What a board's own pins are for. */
function onBoard(k: Kit): Wiring {
  const b = k.board, [sda, scl] = b.i2c[0], five = pinLabel(b.rails.five);
  return { rows: [
    { leg: k.v, to: k.low ? "Power for parts on its pins" : "Power for your parts" }, ...(k.low ? [{ leg: five, to: "Only for parts that need more power, such as a servo" }] : []),
    { leg: "GND", to: "Where every circuit ends" }, { leg: k.say(k.pins.led), to: "Switch an LED, through a 220 Ω resistor" }, { leg: k.say(k.pins.button), to: "Read a button that goes to GND" },
    { leg: k.chip ? "No analog pins" : k.say(k.pins.knob), to: k.chip ? "Add an analog chip (MCP3008) to read a knob" : "Read a knob or a light sensor" }, { leg: `${k.say(sda)}, ${k.say(scl)}`, to: "SDA and SCL, for screens and tilt sensors" },
  ], note: "Most numbered pins do the same job. These are good ones to start with." };
}
