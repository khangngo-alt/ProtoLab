import type { PartDefinition } from "./types";

const DIGITS = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];

/** Four-band code: two digits, multiplier, 5% tolerance. */
export function resistorBands(ohms: number): [string, string, string, string] {
  let exp = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exp);
  if (digits === 100) { digits = 10; exp++; }
  const multiplier = exp === -1 ? "gold" : exp === -2 ? "silver" : DIGITS[exp];
  return [DIGITS[Math.floor(digits / 10)], DIGITS[digits % 10], multiplier, "gold"];
}

export function formatOhms(ohms: number): string {
  const trim = (n: number) => String(Number(n.toPrecision(3)));
  if (ohms >= 1e6) return `${trim(ohms / 1e6)} MΩ`;
  if (ohms >= 1e3) return `${trim(ohms / 1e3)} kΩ`;
  return `${trim(ohms)} Ω`;
}

/** Reads "220", "4.7k", "4k7", "1M". Returns null when it isn't a sensible resistance. */
export function parseOhms(text: string): number | null {
  const t = text.trim().replace(/\s|ohms?|Ω/gi, "");
  const m = /^(\d*\.?\d+|\d+\.)([kKmMrR]?)(\d*)$/.exec(t);
  if (!m || (m[3] && (!m[2] || m[1].includes(".")))) return null;
  const base = Number(m[3] ? `${m[1]}.${m[3]}` : m[1]);
  const ohms = base * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] ?? 1);
  return ohms >= 1 && ohms <= 1e7 ? ohms : null;
}

export const resistor: PartDefinition = {
  type: "resistor",
  name: "Resistor",
  category: "Basic components",
  summary: "Limits current. The coloured bands spell out its value.",
  keywords: ["ohm", "220", "10k", "pull-down"],
  pins: [
    { name: "1", x: 0, y: 0, label: "Lead 1", about: "Resistors work either way round." },
    { name: "2", x: 4, y: 0, label: "Lead 2", about: "Resistors work either way round." },
  ],
  box: { x: -0.4, y: -0.8, w: 4.8, h: 1.6 },
  joined: [],
  pluggable: true,
  defaults: { ohms: 220 },
  fields: [{ key: "ohms", label: "Resistance", kind: "ohms" }],
  elements: (part) => [{ kind: "R", a: "1", b: "2", ohms: Math.max(1, Number(part.props.ohms) || 220) }],
};
