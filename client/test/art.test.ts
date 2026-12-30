import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PARTS } from "../src/parts/registry";
import { KEYS } from "../src/parts/remote";
import { Controls, setControl } from "../src/workbench/art/controls";
import { PartArt } from "../src/workbench/Scene";
import { part } from "./fixtures";

const draw = (type: string, props = {}, live?: Record<string, number>) => renderToStaticMarkup(createElement(PartArt, { part: part("p", type, 0, 0, props), running: true, ...(live && { snap: { live: { p: live }, pins: {}, leds: {}, sounds: {}, screens: {}, dead: [], starting: false } as never }) }));
test.each(PARTS.map((p) => [p.type, p.defaults]))("%s has a drawing", (type, defaults) => expect(draw(type, defaults).length).toBeGreaterThan(100));
test("the battery pack shows as many batteries as it holds", () => { for (const cells of ["2", "3", "4", "6"]) expect(draw("battery-aa", { cells }).match(/data-cell/g)).toHaveLength(Number(cells)); });
test("the converter shows its voltage", () => expect(draw("buck", { volts: 6.5 })).toContain("6.5"));
test("the stepper's pointer follows its angle", () => expect(draw("stepper", {}, { angle: 90 })).toContain("rotate(90 "));
test("the driver's lights show which coils are on", () => expect(draw("uln2003", {}, { 1: 1, 2: 1, 3: 0, 4: 0 }).match(/data-lit="1"/g)).toHaveLength(2));
test("the remote has every button, and each sends its own number", () => {
  const html = renderToStaticMarkup(createElement(Controls, { part: part("p", "ir-receiver", 0, 0), act: undefined, live: undefined }));
  for (const k of KEYS) { expect(html).toContain(`data-key="key:${k.code}"`); expect(setControl("ir-receiver", `key:${k.code}`, { x: 0, y: 0 })).toEqual({ key: k.code }); }
});
