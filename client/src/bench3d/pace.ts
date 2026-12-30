/** How many pictures it takes to judge how smoothly the view turns. */
export const ENOUGH = 14;
const SLOW_MS = 34;
/** Whether the view turns too slowly to feel smooth, from the milliseconds between pictures. The middle one counts, so a hiccup doesn't. */
export const choppy = (gaps: number[]): boolean => gaps.length >= ENOUGH && [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] > SLOW_MS;
