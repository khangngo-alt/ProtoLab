import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { buildNetlist } from "../../src/circuit/netlist";
import { PARTS } from "../../src/parts/registry";
import { diagram } from "../../src/schematic/diagram";
import { SchematicDrawing, printed } from "../../src/schematic/SchematicDrawing";
import { blinkDoc, doc, part } from "../fixtures";

const draw = (d = blinkDoc(), more = {}) => renderToStaticMarkup(createElement("svg", null, createElement(SchematicDrawing, { g: diagram(d, buildNetlist(d)), ...more })));
test.each(PARTS.filter((p) => !p.isBreadboard).map((p) => [p.type, p.defaults]))("%s is drawn with its name and pins", (type, props) => {
  const d = doc([part("p", type, 0, 0, props)], []), html = draw(d); expect(html).toContain('data-symbol="p"'); expect(html).not.toMatch(/NaN|undefined/);
  expect(html.match(/data-terminal=/g)).toHaveLength(diagram(d, buildNetlist(d)).symbols[0].terminals.length); expect(html).toMatch(/>[A-Z]{1,2}1</);
});
test("blink shows two wires, two GND symbols, and what each part is", () => { const html = draw(); expect(html.match(/data-net-wire=/g)).toHaveLength(2); expect(html.match(/data-flag="gnd"/g)).toHaveLength(2); for (const t of ["R1", "220 Ω", "D1", "Arduino Uno R3", "D13"]) expect(html).toContain(`>${t}<`); });
test("only a loose end or a split in a wire gets a dot", () => { const html = draw(); expect(html.match(/data-loose=/g)).toHaveLength(diagram(blinkDoc(), buildNetlist(blinkDoc())).symbols.flatMap((s) => s.terminals).length - 6); });
test("an LED that is on glows", () => { expect(draw(blinkDoc(), { leds: { led1: { brightness: 0.8 } } })).toContain('data-glow="0.80"'); expect(draw()).not.toContain("data-glow"); });
test("a saved picture has no colours that only work on the page", () => { expect(draw()).toContain("var(--sch-"); expect(printed(draw())).not.toContain("var("); });
