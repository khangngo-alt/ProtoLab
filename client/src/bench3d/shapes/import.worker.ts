import { readModel } from "./read";
import type { Packed } from "./simplify";

export type FromImport = { model: Packed } | { error: string };
onmessage = ({ data }: MessageEvent<{ name: string; data: ArrayBuffer }>) => {
  let out: FromImport; try { out = { model: readModel(data.name, data.data) }; } catch (e) { out = { error: (e as Error).message }; }
  postMessage(out);
};
