import { bytesOf } from "./font";

/** What a character screen shows right now. */
export interface LcdView {
  kind: "lcd";
  /** 32 character codes, top row first. Codes 0 to 7 are the sketch's own characters. */
  cells: number[];
  /** Eight rows of five dots for each of those. */
  glyphs: number[];
  cursor: { at: number; line: boolean; block: boolean } | null;
  /** 0 is invisible, 1 is crisp. `boxes` is when it is set so strong that empty cells show too. */
  contrast: number; boxes: boolean;
  /** Backlight, 0 to 1. */
  light: number;
}

/** The chip on every 16x2 screen (an HD44780): it takes commands and characters, one byte at a time. */
export class LcdChip {
  private text = new Uint8Array(80).fill(32);
  private own = new Uint8Array(64);
  private at = 0;
  private ownAt: number | null = null;
  private shift = 0;
  private lines = 1;
  private step = 1;
  private pushes = false;
  private shown = false; private line = false; private block = false;
  /** Set once the sketch has said how it will talk to the screen. */
  ready = false;
  /** Only on the I2C version, whose small board switches the light. */
  lamp = true;

  command(b: number) {
    if (b & 0x80) { this.ownAt = null; this.at = this.cell(b & 127); }
    else if (b & 0x40) this.ownAt = b & 63;
    else if (b & 0x20) { this.ready = true; this.lines = b & 8 ? 2 : 1; }
    else if (b & 0x10) { const by = b & 4 ? 1 : -1; if (b & 8) this.shift -= by; else this.at = (this.at + by + 80) % 80; }
    else if (b & 8) { this.shown = !!(b & 4); this.line = !!(b & 2); this.block = !!(b & 1); }
    else if (b & 4) { this.step = b & 2 ? 1 : -1; this.pushes = !!(b & 1); }
    else if (b & 2) { this.at = 0; this.shift = 0; this.ownAt = null; }
    else if (b & 1) { this.text.fill(32); this.at = 0; this.shift = 0; this.step = 1; this.ownAt = null; }
  }
  data(b: number) {
    if (this.ownAt !== null) { this.own[this.ownAt] = b & 31; this.ownAt = (this.ownAt + this.step + 64) % 64; return; }
    this.text[this.at] = b;
    this.at = (this.at + this.step + 80) % 80;
    if (this.pushes) this.shift += this.step;
  }
  /** Row 2 starts at address 64; the memory behind it is one run of 80. */
  private cell(address: number) { return this.lines === 2 ? (address >= 64 ? 40 + ((address - 64) % 40) : address % 40) : address % 80; }
  view(contrast: number, boxes: boolean, light: number): LcdView {
    const width = this.lines === 2 ? 40 : 80, blank = !this.ready ? 1 : 0;
    const column = (row: number, x: number) => row * 40 + ((((x + this.shift) % width) + width) % width);
    // Before it is set up, a powered screen shows one row of solid boxes.
    const cells = Array.from({ length: 32 }, (_, i) => { const row = i >> 4, x = i & 15; return blank ? (row ? 32 : 255) : !this.shown || (row && this.lines === 1) ? 32 : this.text[column(row, x)]; }).map((c) => (c < 16 ? c & 7 : c));
    const cursor = cells.findIndex((_, i) => column(i >> 4, i & 15) === this.at);
    return { kind: "lcd", cells, glyphs: [...this.own], cursor: !blank && this.shown && (this.line || this.block) && cursor >= 0 ? { at: cursor, line: this.line, block: this.block } : null, contrast, boxes, light };
  }
}

/** Sends one byte to whatever the sketch's screen object is wired to. */
export type Send = (byte: number, data: boolean) => void;
/** The LiquidCrystal libraries: friendly names for the chip's commands. */
export class LcdDriver {
  started = false;
  private rows: number;
  private control = 4;
  private entry = 2;
  constructor(private readonly send: Send, private readonly wait: (us: number) => void, rows: number, readonly lamp?: (on: boolean) => void) { this.rows = rows; }

  begin(rows = this.rows) {
    this.started = true; this.rows = rows; this.control = 4; this.entry = 2;
    this.wait(50_000);
    this.send(rows > 1 ? 0x28 : 0x20, false); this.send(8 | this.control, false); this.clear(); this.send(4 | this.entry, false);
    this.lamp?.(false);
  }
  clear() { this.send(1, false); this.wait(2000); }
  home() { this.send(2, false); this.wait(2000); }
  setCursor(x: number, y: number) { this.send(0x80 | ((x + (Math.min(y, this.rows - 1) ? 64 : 0)) & 127), false); }
  print(text: string) { for (const b of bytesOf(text)) this.send(b, true); }
  createChar(slot: number, rows: number[]) { this.send(0x40 | ((slot & 7) << 3), false); for (let i = 0; i < 8; i++) this.send(rows[i] ?? 0, true); }
  /** Bit 4 is the display itself, 2 the underline and 1 the blinking block. */
  show(bit: 1 | 2 | 4, on: boolean) { this.control = on ? this.control | bit : this.control & ~bit; this.send(8 | this.control, false); }
  scroll(right: boolean) { this.send(right ? 0x1c : 0x18, false); }
  /** Bit 2 is left to right, 1 is autoscroll. */
  flow(bit: 1 | 2, on: boolean) { this.entry = on ? this.entry | bit : this.entry & ~bit; this.send(4 | this.entry, false); }
}

/** What a screen says, for tests and for people who can't see it. */
export const lcdText = (v: LcdView) => { const t = v.cells.map((c) => (c === 223 ? "°" : c === 255 ? "█" : c < 32 ? "?" : String.fromCharCode(c))).join(""); return `${t.slice(0, 16).trimEnd()}\n${t.slice(16).trimEnd()}`; };
