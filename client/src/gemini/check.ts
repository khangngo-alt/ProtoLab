import type { ProjectDoc } from "@protolab/shared";
import { specOf } from "../circuit/board";
import { boardPart, boardSpec } from "../parts/registry";
import type { Language } from "../parts/types";
import { speak } from "../lib/starter";
import type { FromChat, ToChat } from "../ta/chat/chat.worker";
import { withCode } from "../ta/chat/prove";
import { findCode, type Found } from "./answer";
import type { Tried } from "./try";
import { bare } from "../bench3d/shapes/kinds";
import { loads } from "../lib/update";

export type Checked = Exclude<Found, { kind: "code" }> | { kind: "board" } | ({ code: string; language: Language; more: number } & (Tried | { kind: "slow" }));
const TIMEOUT_MS = 15_000;

/** Finds the program in a pasted reply and runs it on this circuit, away from the page so nothing can freeze it. Changes nothing. */
export function checkReply(reply: string, doc: ProjectDoc, done: (c: Checked) => void): () => void {
  const board = boardPart(doc);
  if (!board) { done({ kind: "board" }); return () => {}; }
  const found = findCode(reply, boardSpec(board.type)!.languages, specOf(doc).language);
  if (found.kind !== "code") { done(found); return () => {}; }
  const { code, language, more } = found, worker = loads(new Worker(new URL("../ta/chat/chat.worker.ts", import.meta.url), { type: "module" }));
  const stop = () => { clearTimeout(timer); worker.terminate(); }, end = (r: Tried | { kind: "slow" }) => { stop(); done({ code, language, more, ...r }); };
  const timer = setTimeout(() => end({ kind: "slow" }), TIMEOUT_MS);
  worker.onmessage = ({ data }: MessageEvent<FromChat>) => { if (data.type === "tried") end(data.result); };
  worker.onerror = () => end({ kind: "slow" });
  worker.postMessage({ type: "try", doc: withCode(speak(bare(doc), language), code), before: bare(doc) } satisfies ToChat);
  return stop;
}
