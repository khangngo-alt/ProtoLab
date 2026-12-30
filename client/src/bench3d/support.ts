let works: boolean | undefined;
/** Whether this browser can draw 3D. Asked once, because every try takes one of the few drawing slots a page has. */
export function canShow3d(): boolean {
  if (works === undefined) {
    try { const gl = document.createElement("canvas").getContext("webgl2"); works = !!gl; gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { works = false; }
  }
  return works;
}
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
