import type { ProjectDoc } from "@protolab/shared";
import { checkLab } from "./check";

export type FromLab = { n: number } & ReturnType<typeof checkLab>;
onmessage = ({ data }: MessageEvent<{ n: number; doc: ProjectDoc; running: boolean }>) => postMessage({ n: data.n, ...checkLab(data.doc, data.running) } satisfies FromLab);
