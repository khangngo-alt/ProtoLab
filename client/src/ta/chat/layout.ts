/** Breaks a message into rows between words. Null when it can't fit. */
function wrap(text: string, across: number, down: number): string[] | null {
  const rows: string[] = [];
  for (const w of text.trim().split(/\s+/)) { const last = rows.at(-1); if (w.length > across) return null; if (last !== undefined && last.length + 1 + w.length <= across) rows[rows.length - 1] = `${last} ${w}`; else rows.push(w); }
  return rows.length <= down ? rows : null;
}
/** The rows of a message and, for the OLED, the biggest letters it fits in. MicroPython has one size, 8 dots wide. */
export function layout(text: string, lcd: boolean, python = false): { rows: string[]; size: number } | null {
  if (lcd) { const rows = wrap(text, 16, 2); return rows && { rows, size: 1 }; }
  if (python) { const rows = wrap(text, 16, 6); return rows && { rows, size: 1 }; }
  for (const size of [2, 1]) { const rows = wrap(text, Math.floor(128 / (6 * size)), size === 2 ? 3 : 6); if (rows) return { rows, size }; }
  return null;
}
