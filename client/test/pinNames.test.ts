import { expect, test } from "vitest";
import { buildNetlist } from "../src/circuit/netlist";
import { pinNames } from "../src/circuit/pinNames";
import { TEMPLATES } from "../src/lib/templates";

const names = (t: string) => { const d = TEMPLATES.find((x) => x.name === t)!.doc(); return pinNames(d, buildNetlist(d)); };
test("pins are named after what they lead to", () => {
  expect(names("Button and LED")).toEqual({ D2: "button", D9: "green LED" });
  expect(names("Parking sensor")).toMatchObject({ D9: expect.stringMatching(/^Trig, /), D10: expect.stringMatching(/^Echo, /) });
  expect(names("I2C detective").A4).toMatch(/^SDA, .* and /);
  expect(names("Dimmer knob")).toMatchObject({ A0: "knob" });
});
