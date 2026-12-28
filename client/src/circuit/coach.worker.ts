import type { ProjectDoc } from "@protolab/shared";
import { coach } from "./coach";

onmessage = ({ data }: MessageEvent<{ n: number; doc: ProjectDoc }>) => postMessage({ n: data.n, advice: coach(data.doc) });
