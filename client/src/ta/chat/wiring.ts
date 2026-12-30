import { aBoard, pinLabel } from "../../circuit/board";
import { boardSpec } from "../../parts/registry";
import type { Board } from "../../parts/types";
import type { GadgetKind } from "./plan";
import { pinText } from "./write";

/** Good free pins on an ESP32, where the TA would say 2, 4, 9, 10 and 11 on another board. */
const FREE: Record<number, number> = { 2: 16, 4: 17, 9: 25, 10: 26, 11: 27 };
/** And on a Raspberry Pi, away from the I2C and SPI pins. */
const PI_FREE: Record<number, number> = { 2: 4, 4: 17, 9: 22, 10: 23, 11: 24 };
const CHIP = "CH0 on an Analog chip (MCP3008), because a Raspberry Pi can't measure voltage by itself. The Pi knob dimmer template shows how the chip is wired";

/** Which part to add, and how to wire it, when the bench doesn't have one. */
export function howToAdd(kind: GadgetKind, b: Board = boardSpec("arduino-uno")!): string {
  const pi = b.chip === "bcm2711", v = pinLabel(b.rails.signal), five = pinLabel(b.rails.five), pin = (n: number) => pinText(b.chip === "esp32" ? FREE[n] : pi ? PI_FREE[n] : n, b), [sda, scl] = b.i2c[0], analog = b.analog[0] ?? CHIP, low = b.vcc < 5;
  const i2c = (power: string) => `wire VCC to ${power}, GND to GND, SDA to ${sda} and SCL to ${scl}`;
  return {
    knob: `a knob on the bench. Add a Potentiometer, wire its outer legs to ${v} and GND, and its middle leg to ${analog}`,
    ldr: `a light sensor on the bench. Add a Light sensor (LDR) with a 10 kΩ resistor, and wire the point where they meet to ${analog}`,
    soil: `a soil sensor on the bench. Add a Soil moisture sensor, wire VCC to ${v}, GND to GND, and Aout to ${analog}`,
    switch: `a slide switch on the bench. Add one, wire its outer legs to ${v} and GND, and its middle leg to a pin`,
    buzzer: "a buzzer on the bench. Add one, and wire it between a pin and GND",
    rgb: `an RGB LED on the bench. Add one with three 220 Ω resistors, on pins ${pin(9)}, ${pin(10)} and ${pin(11)}`,
    digit: `a 7-segment display on the bench. The Digit counter template has one wired up${low ? " to an Uno" : ""} if you'd like a head start`,
    servo: `a servo on the bench. Add a Servo motor, wire red to ${five}, brown to GND and orange to a pin such as ${pin(9)}`,
    motor: "a motor on the bench. Add a DC motor and an L298N motor driver. The Temperature fan template shows how they go together",
    sonar: `a distance sensor on the bench. Add one, wire VCC to ${five}, GND to GND, and Trig ${low ? `to a pin. Echo puts out 5V, which is too much for this board, so wire it through 1 kΩ to another pin, with 2 kΩ from that pin to GND` : "and Echo to two pins"}`,
    climate: `a temperature sensor on the bench. Add one, wire VCC to ${v}, GND to GND, and Data to a pin such as ${pin(2)}`,
    motion: `a motion sensor on the bench. Add one, wire VCC to ${five}, GND to GND, and Out to a pin such as ${pin(4)}`,
    lcd: `a screen on the bench. Add an LCD screen (I2C), ${i2c(five)}${low && !pi ? ". It pulls those two wires up to 5V, so add 10 kΩ from each of them to GND. An OLED screen is easier here" : ""}`,
    oled: `an OLED screen on the bench. Add one, ${i2c(v)}`,
    tilt: `a tilt sensor on the bench. Add one, ${i2c(v)}`,
    stepper: `a stepper motor on the bench. Add a Stepper motor and a ULN2003 stepper driver. The motor's five wires go to OUT1 to OUT4 and COM, IN1 to IN4 go to four pins, + to ${five} and - to GND`,
    remote: `an IR receiver on the bench. Add one, wire VCC to ${v}, GND to GND, and Out to a pin such as ${pin(2)}`,
    pad: b.touch ? `a touch pad on the bench. Add a Touch pad and wire it straight to a touch pin such as ${b.touch[0]}` : `a touch pad on the bench. ${aBoard(b)} can't feel a touch, but an ESP32 can. Swap to the ESP32 DevKit, add a Touch pad and wire it to GPIO4`,
  }[kind];
}

/** What a part that is on the bench still needs. */
export function howToWire(kind: GadgetKind | undefined, b: Board): string | undefined {
  const v = pinLabel(b.rails.signal), five = pinLabel(b.rails.five), [sda, scl] = b.i2c[0], analog = b.analog[0] ?? CHIP, low = b.vcc < 5;
  const all: Partial<Record<GadgetKind, string>> = {
    rgb: "Each of its three colours needs its own pin, through its own resistor.", digit: "Segments a to g each need their own pin, through their own resistor.",
    knob: `Its outer legs go to ${v} and GND, and its middle leg to ${b.analog[0] ? `an analog pin such as ${analog}` : analog}.`, ldr: `It needs ${v} on one leg, and the other leg joined to a 10 kΩ resistor to GND and to ${analog}.`,
    soil: `VCC goes to ${v}, GND to GND, and Aout to ${b.analog[0] ? `an analog pin such as ${analog}` : analog}.`,
    servo: `Red goes to ${five}, brown to GND, and orange straight to a numbered pin.`, motor: "It needs a motor driver: its two wires go to OUT1 and OUT2, IN1 and IN2 go to two pins, a battery feeds 12V and GND, and the board's GND joins the driver's GND.",
    sonar: low ? `VCC goes to ${five}, GND to GND, and Trig to a pin. Echo goes through 1 kΩ to another pin, with 2 kΩ from that pin to GND.` : `VCC goes to ${five}, GND to GND, and Trig and Echo each to a numbered pin of their own.`,
    climate: `VCC goes to ${v}, GND to GND, and Data to a numbered pin.`, motion: `VCC goes to ${five}, GND to GND, and Out to a numbered pin.`,
    lcd: `The 4-pin kind needs VCC on ${five}, GND on GND, SDA on ${sda} and SCL on ${scl}. The 16-pin kind needs RS, E and D4 to D7 on a pin each, and RW on GND.`,
    oled: `VCC goes to ${v}, GND to GND, SDA to ${sda} and SCL to ${scl}.`, tilt: `VCC goes to ${v}, GND to GND, SDA to ${sda} and SCL to ${scl}.`,
    stepper: `It needs a ULN2003 driver: its blue, pink, yellow and orange wires go to OUT1 to OUT4 and red to COM. IN1 to IN4 go to four numbered pins, + to ${five} and - to GND.`,
    remote: `VCC goes to ${v}, GND to GND, and Out to a numbered pin.`,
    pad: b.touch ? `It goes straight to a touch pin such as ${b.touch[0]}, with nothing in between.` : `${aBoard(b)} can't feel a touch, but an ESP32 can. Swap to the ESP32 DevKit and wire the pad to GPIO4.`,
  };
  return kind && all[kind];
}
