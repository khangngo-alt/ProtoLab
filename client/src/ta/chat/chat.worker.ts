import type { ProjectDoc } from "@protolab/shared";
import { readRig } from "../../circuit/hardware";
import type { Plan } from "./plan";
import { prove } from "./prove";
import { respond, type ChatMemory, type Reply } from "./respond";

export type ToChat = { type: "say"; text: string; doc: ProjectDoc; memory: ChatMemory } | { type: "check"; doc: ProjectDoc; plan: Plan; code: string };
export type FromChat = { type: "reply"; reply: Reply } | { type: "checked"; ok: boolean };

onmessage = ({ data }: MessageEvent<ToChat>) => {
  const out: FromChat = data.type === "say" ? { type: "reply", reply: respond(data.text, data.doc, data.memory) } : { type: "checked", ok: prove(data.doc, readRig(data.doc), data.plan, data.code) === null };
  postMessage(out);
};
