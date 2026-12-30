import type { ProjectDoc } from "@protolab/shared";
import { CATALOG, priceOf, type Price } from "../parts/catalog";
import { findDef } from "../parts/registry";

export interface Line { key: string; type: string; count: number; name: string; category: string; partNumber: string; packs: boolean; estimated: boolean; each: Price; sum: Price }
export interface ShoppingList { lines: Line[]; total: Price }

/** Counted in tenths of a cent, so that adding many small prices stays exact. */
const mils = (dollars: number) => Math.round(dollars * 1000);
const times = (p: Price, n: number): Price => ({ low: (mils(p.low) * n) / 1000, high: (mils(p.high) * n) / 1000 });

/** What to buy for this bench: the same part with the same value is one line. */
export function shoppingList(doc: Pick<ProjectDoc, "parts">): ShoppingList {
  const lines = new Map<string, Line>();
  for (const { type, props } of doc.parts) {
    const def = findDef(type), item = CATALOG[type];
    if (!def || !item) continue;
    const variant = item.variant?.(props), key = `${type}:${variant ?? ""}`, line = lines.get(key);
    if (line) { line.count++; continue; }
    const each = priceOf(type, props);
    lines.set(key, { key, type, count: 1, name: variant ? `${def.name}, ${variant}` : def.name, category: def.category, partNumber: item.partNumber, packs: !!item.packs, estimated: !!item.estimated, each, sum: each });
  }
  const all = [...lines.values()].map((l) => ({ ...l, sum: times(l.each, l.count) })).sort((a, b) => Number(b.category === "Boards") - Number(a.category === "Boards"));
  const add = (end: keyof Price) => all.reduce((n, l) => n + mils(l.sum[end]), 0) / 1000;
  return { lines: all, total: { low: add("low"), high: add("high") } };
}

/** Text a spreadsheet would run as a formula gets an apostrophe in front, which shows it as it is. */
const cell = (text: string) => { const t = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return /[",\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t; };
/** The list as a spreadsheet. The mark at the start tells Excel that it holds signs such as Ω. */
export function toCsv({ lines, total }: ShoppingList): string {
  const money = (p: Price) => [p.low.toFixed(2), p.high.toFixed(2)];
  const rows = [
    ["Quantity", "Part", "Part number", "Category", "Each from (USD)", "Each to (USD)", "Subtotal from (USD)", "Subtotal to (USD)"],
    ...lines.map((l) => [String(l.count), l.name, l.partNumber, l.category, ...money(l.each), ...money(l.sum)]),
    ["", "Estimated total", "", "", "", "", ...money(total)],
  ];
  return `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
