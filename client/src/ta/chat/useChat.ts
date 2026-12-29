import type { ProjectDoc } from "@protolab/shared";
import { create } from "zustand";
import { BLINK_CODE, BLINK_PYTHON } from "../../lib/starter";
import { TEMPLATES } from "../../lib/templates";
import { useSim } from "../../runtime/useSim";
import { useProject } from "../../workbench/useProject";
import type { FromChat, ToChat } from "./chat.worker";
import type { Plan } from "./plan";
import type { ChatMemory } from "./respond";
import type { Sketch } from "./write";

export interface Line { id: number; who: "you" | "ta"; text: string; offer?: { sketch: Sketch; plan: Plan; /** The bench it was tested on. */ parts: ProjectDoc["parts"]; wires: ProjectDoc["wires"] } }
interface ChatState { lines: Line[]; busy: boolean; sent: string[]; open(project: string): void; say(text: string): void; use(line: Line): void }

const TIMEOUT_MS = 15_000;
let worker: Worker | null = null, project = "", memory: ChatMemory = { past: [] }, count = 0;
/** Code put into the editor from here, newest last, with what it replaced. */
let applied: { code: string; before: string; plan: Plan }[] = [];
let known: Set<string>;
const ours = () => (known ??= new Set([BLINK_CODE, BLINK_PYTHON, ...TEMPLATES.map((t) => t.doc().files[0].content)]));

function ask(message: ToChat): Promise<FromChat> {
  worker ??= new Worker(new URL("./chat.worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  return new Promise((resolve, reject) => {
    const drop = () => { clearTimeout(timer); w.terminate(); if (worker === w) worker = null; };
    const timer = setTimeout(() => { drop(); reject(new Error("That took too long to test, so I stopped. Try something simpler.")); }, TIMEOUT_MS);
    w.onmessage = ({ data }: MessageEvent<FromChat>) => { clearTimeout(timer); resolve(data); };
    w.onerror = () => { drop(); reject(new Error("Something went wrong on my side. Try saying it another way.")); };
    w.postMessage(message);
  });
}

export const useChat = create<ChatState>((set, get) => {
  const add = (who: Line["who"], text: string, offer?: Line["offer"]) => set((s) => ({ lines: [...s.lines, { id: ++count, who, text, ...(offer && { offer }) }].slice(-200) }));
  const code = () => useProject.getState().doc!.files[0].content;
  const put = (text: string) => { if (useSim.getState().status !== "idle") useSim.getState().stop(); useProject.getState().setCode(text); };
  /** Runs a job in the worker unless the student has moved to another project by the time it finishes. */
  const job = async (message: ToChat, done: (r: FromChat) => void) => {
    const mine = project;
    set({ busy: true });
    try { const r = await ask(message); if (mine === project) done(r); } catch (e) { if (mine === project) add("ta", (e as Error).message); } finally { if (mine === project) set({ busy: false }); }
  };
  const load = (line: Line) => {
    const { sketch, plan } = line.offer!, before = code();
    ours().add(sketch.code);
    if (before === sketch.code) { add("ta", "That's already the code in your project. Press Run to see it."); return; }
    applied.push({ code: sketch.code, before, plan });
    put(sketch.code);
    add("ta", "Done. Press Run to see it. Type \"undo\" if you want your old code back.");
  };
  const undo = (was: ChatMemory) => {
    const top = applied.at(-1), same = top && JSON.stringify(top.plan) === JSON.stringify(was.plan);
    if (same && top.code === code()) { applied.pop(); put(top.before); add("ta", "Okay, I put back the code you had before."); }
    else if (same) add("ta", "You've changed the code since I wrote it, so I'll leave it alone. To step back through your own edits, click in the code and press Ctrl+Z (Cmd+Z on a Mac).");
    else add("ta", was.plan ? "Okay, forget that last one. Your code hasn't changed. What would you like instead?" : "There's nothing to undo yet.");
  };
  return {
    lines: [], busy: false, sent: [],
    open(id) {
      if (id === project) return;
      worker?.terminate(); worker = null;
      project = id; memory = { past: [] }; applied = [];
      set({ lines: [], busy: false, sent: [] });
    },
    say(text) {
      const { doc } = useProject.getState(), t = text.trim();
      if (!t || !doc || get().busy) return;
      set((s) => ({ sent: [...s.sent.filter((x) => x !== t), t].slice(-50) }));
      add("you", t);
      void job({ type: "say", text: t, doc, memory }, (r) => {
        if (r.type !== "reply") return;
        const was = memory, { reply } = r;
        memory = reply.memory;
        if (reply.undo) { undo(was); return; }
        const edited = reply.sketch && !ours().has(doc.files[0].content);
        add("ta", `${reply.say}${edited ? " Using it replaces the code you've written, but \"undo\" brings that back." : ""}`, reply.sketch && { sketch: reply.sketch, plan: reply.memory.plan!, parts: doc.parts, wires: doc.wires });
      });
    },
    use(line) {
      const { doc } = useProject.getState();
      if (!doc || !line.offer || get().busy) return;
      const { offer } = line;
      if (offer.parts === doc.parts && offer.wires === doc.wires) { load(line); return; }
      void job({ type: "check", doc, plan: offer.plan, code: offer.sketch.code }, (r) => {
        if (r.type === "checked" && r.ok) load(line);
        else add("ta", "Your wiring has changed since I wrote that, and it no longer works on this circuit. Ask me again and I'll match the new wiring.");
      });
    },
  };
});
