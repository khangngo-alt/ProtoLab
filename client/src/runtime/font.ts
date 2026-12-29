/** ProtoLab's own 5x7 letters, from space to ~. Each letter is seven rows, top first, and each row is a base-32 digit whose five bits are its dots. */
const ROWS = (
  "0000000 4444404 aaa0000 aavavaa 4fke5u4 op248j3 cik8lid c480000 2488842 8422248 04lel40 044v440 0000c48 000v000 00000cc 01248g0 " +
  "ehjlphe 4c4444e eh1248v v2421he 26aiv22 vgu11he 68guhhe v124888 ehhehhe ehhf12c 0cc0cc0 0cc0c48 248g842 00v0v00 8421248 eh12404 " +
  "eh1dlle ehhvhhh uhhuhhu ehggghe sihhhis vgguggv vgguggg ehgnhhf hhhvhhh e44444e 72222ic hikokih ggggggv hrllhhh hhpljhh ehhhhhe " +
  "uhhuggg ehhhlid uhhukih fgge11u v444444 hhhhhhe hhhhha4 hhhllla hha4ahh hhha444 v1248gv e88888e 0g84210 e22222e 4ah0000 000000v " +
  "8420000 00e1fhf ggmphhu 00egghe 11djhhf 00ehvge 698s888 0fhhf1e ggmphhh 40c444e 20622ic ggikoki c44444e 00qllhh 00mphhh 00ehhhe " +
  "00uhugg 00djf11 00mpggg 00ege1u 88s8896 00hhhjd 00hhha4 00hhlla 00ha4ah 00hhf1e 00v248v 2448442 4444444 8442448 008l200"
).split(" ");
const dots = (g: string) => [...g].map((c) => parseInt(c, 32));
const LETTERS = ROWS.map(dots), ODD = dots("vhhhhhv"), DEGREE = dots("eae0000");
/** Characters where an LCD's built-in set differs from a keyboard's. */
const LCD_ONLY: Record<number, number[]> = { 92: dots("hav4v44"), 126: dots("042v240"), 127: dots("048v840"), 223: DEGREE, 32: dots("0000000"), 160: dots("0000000") };
/** Rows of five dots for one character code. Codes neither screen has a letter for come out as an odd little box. */
export const lcdGlyph = (code: number): number[] => (code === 255 ? [31, 31, 31, 31, 31, 31, 31] : LCD_ONLY[code] ?? LETTERS[code - 32] ?? ODD);
export const oledGlyph = (code: number): number[] => (code === 247 || code === 248 ? DEGREE : LETTERS[code - 32] ?? (code < 32 ? LETTERS[0] : ODD));
/** One number per character. Anything a sketch can't send as one byte goes out as several, as it does from a real board. */
export const bytesOf = (text: string): number[] => [...text].flatMap((c) => { const n = c.codePointAt(0)!; return n < 256 ? [n] : [...new TextEncoder().encode(c)]; });
