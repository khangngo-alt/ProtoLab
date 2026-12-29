import { bytesOf, oledGlyph } from "./font";

export const OLED_W = 128, OLED_H = 64;
/** What a small graphic screen shows. `bits` holds one byte for every eight dots down, 128 to a row, as the real chip does. */
export interface OledView { kind: "oled"; bits: Uint8Array; on: boolean; inverted: boolean }

export class OledChip {
  bits: Uint8Array = new Uint8Array(1024);
  on = false;
  inverted = false;
  view(): OledView { return { kind: "oled", bits: this.bits, on: this.on, inverted: this.inverted }; }
}

/** The Adafruit libraries: draws into the board's memory. Nothing reaches the screen until display(). */
export class OledDriver {
  bits: Uint8Array | null = null;
  /** The last drawing that hasn't been sent yet, in microseconds. */
  unsent: number | null = null;
  private x = 0; private y = 0; private size = 1; private ink = 1; private paper = 1; private wraps = true;
  constructor(readonly w: number, readonly h: number) {}

  pixel(x: number, y: number, c: number) {
    if (!this.bits || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = x + (y >> 3) * this.w, bit = 1 << (y & 7);
    this.bits[i] = c === 0 ? this.bits[i] & ~bit : c === 2 ? this.bits[i] ^ bit : this.bits[i] | bit;
  }
  fill(x: number, y: number, w: number, h: number, c: number) {
    if (w < 0) { x += w + 1; w = -w; } if (h < 0) { y += h + 1; h = -h; }
    const right = Math.min(this.w, x + w), bottom = Math.min(this.h, y + h);
    for (let b = Math.max(0, y); b < bottom; b++) for (let a = Math.max(0, x); a < right; a++) this.pixel(a, b, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    // Far-off ends would take forever and draw nothing.
    if (dx - dy > 4096) return;
    for (let e = dx + dy; ; ) { this.pixel(x0, y0, c); if (x0 === x1 && y0 === y1) return; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    if (w <= 0 || h <= 0) return;
    this.fill(x, y, w, 1, c); if (h > 1) this.fill(x, y + h - 1, w, 1, c);
    if (h > 2) { this.fill(x, y + 1, 1, h - 2, c); if (w > 1) this.fill(x + w - 1, y + 1, 1, h - 2, c); }
  }
  /** `inside` fills it. `grow` stretches the middle, which is how a rounded box is made. */
  circle(cx: number, cy: number, r: number, c: number, inside: boolean, growX = 0, growY = 0) {
    if (r < 0 || r > 512) return;
    const half = (d: number) => Math.floor(Math.sqrt(r * r + r * 0.8 - d * d));
    for (let d = -r; d <= r; d++) {
      const w = half(d), edge = Math.abs(d) === r ? -1 : half(Math.abs(d) + 1), y = d < 0 ? cy + d : cy + d + growY;
      if (inside || Math.abs(d) === r) this.fill(cx - w, y, 2 * w + 1 + growX, 1, c);
      else { const n = Math.max(1, w - edge); this.fill(cx - w, y, n, 1, c); this.fill(cx + w + growX - n + 1, y, n, 1, c); }
    }
    if (growY > 0) { if (inside) this.fill(cx - r, cy + 1, 2 * r + 1 + growX, growY, c); else { this.fill(cx - r, cy + 1, 1, growY, c); this.fill(cx + r + growX, cy + 1, 1, growY, c); } }
  }
  round(x: number, y: number, w: number, h: number, r: number, c: number, inside: boolean) {
    if (w <= 0 || h <= 0) return;
    r = Math.max(0, Math.min(r, (Math.min(w, h) - 1) >> 1));
    this.circle(x + r, y + r, r, c, inside, w - 2 * r - 1, h - 2 * r - 1);
  }
  triangle(p: number[], c: number, inside: boolean) {
    const [x0, y0, x1, y1, x2, y2] = p;
    if (inside) for (let y = Math.max(0, Math.min(y0, y1, y2)); y <= Math.min(this.h - 1, Math.max(y0, y1, y2)); y++) {
      const xs = [[x0, y0, x1, y1], [x1, y1, x2, y2], [x2, y2, x0, y0]].flatMap(([ax, ay, bx, by]) => (ay === by ? (y === ay ? [ax, bx] : []) : y >= Math.min(ay, by) && y <= Math.max(ay, by) ? [ax + ((y - ay) * (bx - ax)) / (by - ay)] : []));
      if (xs.length) { const a = Math.round(Math.min(...xs)); this.fill(a, y, Math.round(Math.max(...xs)) - a + 1, 1, c); }
    }
    this.line(x0, y0, x1, y1, c); this.line(x1, y1, x2, y2, c); this.line(x2, y2, x0, y0, c);
  }
  bitmap(x: number, y: number, map: number[], w: number, h: number, c: number) {
    const across = (w + 7) >> 3;
    for (let b = 0; b < Math.min(h, 64); b++) for (let a = 0; a < Math.min(w, 128); a++) if ((map[b * across + (a >> 3)] ?? 0) & (128 >> (a & 7))) this.pixel(x + a, y + b, c);
  }
  textSize(n: number) { this.size = Math.max(1, n); }
  textColor(ink: number, paper = ink) { this.ink = ink; this.paper = paper; }
  wrap(on: boolean) { this.wraps = on; }
  setCursor(x: number, y: number) { this.x = x; this.y = y; }
  get cursor() { return { x: this.x, y: this.y }; }
  print(text: string) {
    const s = this.size;
    for (const b of bytesOf(text)) {
      if (b === 10) { this.x = 0; this.y += 8 * s; continue; }
      if (b === 13) continue;
      if (this.wraps && this.x + 6 * s > this.w) { this.x = 0; this.y += 8 * s; }
      if (this.x < this.w && this.y < this.h) {
        const g = oledGlyph(b);
        for (let r = 0; r < 8; r++) for (let k = 0; k < 6; k++) {
          const dot = k < 5 && r < 7 && (g[r] >> (4 - k)) & 1;
          if (dot) this.fill(this.x + k * s, this.y + r * s, s, s, this.ink); else if (this.paper !== this.ink) this.fill(this.x + k * s, this.y + r * s, s, s, this.paper);
        }
      }
      this.x += 6 * s;
    }
  }
}
