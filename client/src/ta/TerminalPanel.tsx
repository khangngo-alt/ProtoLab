import { BookOpen, Check, ListChecks, MessageCircleQuestion } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Asked } from "../planner/PlanPage";
import { useProject } from "../workbench/useProject";
import { useChat, type Line } from "./chat/useChat";

const TRY = ["blink the LED twice, then wait a second", "what does this code do?", "what is a resistor?", "what's wrong?", "help"];

/** Type what the circuit should do; the TA answers with a sketch that already works on it. */
export function TerminalPanel({ project, explain, plan, gemini }: { project: string; /** Opens a part's page. */ explain(type: string): void; /** Opens the planner on a project. */ plan(start: Asked): void; /** Opens the Gemini window on what the student typed. */ gemini(text: string): void }) {
  const { lines, busy, sent, open, say } = useChat();
  const [text, setText] = useState("");
  const [back, setBack] = useState(0);
  const input = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => { open(project); input.current?.focus(); }, [open, project]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [lines, busy]);
  const recall = (n: number) => { const to = Math.min(sent.length, Math.max(0, n)); setBack(to); setText(to ? sent[sent.length - to] : ""); };
  return (
    <div className="flex h-full flex-col bg-[#12171c]" data-testid="terminal">
      <div role="log" aria-label="Conversation with the TA" className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[13px] leading-5" onClick={() => { if (!getSelection()?.toString()) input.current?.focus({ preventScroll: true }); }}>
        {!lines.length && (
          <div>
            <p>Tell me what your circuit should do. I'll write the code to match your wiring and test it before you use it.</p>
            <p className="mt-3 text-mute">Click one to try it:</p>
            <ul className="mt-1">{TRY.map((t) => <li key={t}><button className="py-0.5 text-left text-amber hover:underline" onClick={() => say(t)}>{t}</button></li>)}</ul>
          </div>
        )}
        {lines.map((l) => l.who === "you" ? <p key={l.id} className="mt-3 first:mt-0"><span className="text-amber select-none">you&gt; </span>{l.text}</p> : <Answer key={l.id} line={l} explain={explain} plan={plan} gemini={gemini} />)}
        {busy && <p className="mt-1 text-mute" role="status">Working it out and testing it…</p>}
        <div ref={end} />
      </div>
      <form className="flex items-center gap-2 border-t border-line px-3 font-mono text-[13px]" onSubmit={(e) => { e.preventDefault(); if (busy || !text.trim()) return; say(text); setText(""); setBack(0); }}>
        <span className="text-amber select-none" aria-hidden>you&gt;</span>
        <input ref={input} className="h-10 min-w-0 flex-1 bg-transparent outline-none placeholder:text-mute/70" aria-label="Message to the TA" autoComplete="off" spellCheck={false} maxLength={300} placeholder="blink the LED when I press the button"
          value={text} onChange={(e) => { setText(e.target.value); setBack(0); }}
          onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); recall(back + 1); } else if (e.key === "ArrowDown") { e.preventDefault(); recall(back - 1); } }} />
      </form>
    </div>
  );
}

function Answer({ line, explain, plan, gemini }: { line: Line; explain(type: string): void; /** Opens the planner on a project. */ plan(start: Asked): void; /** Opens the Gemini window on what the student typed. */ gemini(text: string): void }) {
  const { use, busy } = useChat();
  const current = useProject((s) => s.doc?.files[0].content);
  const [code, setCode] = useState(false), [why, setWhy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (code || why) box.current?.scrollIntoView({ block: "nearest" }); }, [code, why]);
  const { offer } = line, inUse = offer && current === offer.sketch.code;
  return (
    <div ref={box} data-testid="chat-ta" className="mt-1 scroll-my-2">
      <p className="whitespace-pre-wrap"><span className="text-live select-none">ta&gt; </span>{line.text}</p>
      {line.page && <button className="btn btn-quiet mt-2 font-sans" onClick={() => explain(line.page!)}><BookOpen className="size-4" />Open its page</button>}
      {line.plan && <button className="btn btn-main mt-2 font-sans" onClick={() => plan({ start: line.plan! })}><ListChecks className="size-4" />{line.plan.notice && line.plan.does ? "Open the plan" : "Open the planner"}</button>}
      {line.stuck && <button className="btn btn-quiet mt-2 font-sans" onClick={() => gemini(line.stuck!)}><MessageCircleQuestion className="size-4" />Ask Gemini instead</button>}
      {offer && (
        <>
          <div className="mt-2 flex flex-wrap gap-2 font-sans">
            {inUse ? <span className="inline-flex h-8 items-center gap-1.5 text-sm font-medium text-live"><Check className="size-4" />In your project</span> : <button className="btn btn-main" disabled={busy} onClick={() => use(line)}>Use this code</button>}
            <button className="btn btn-quiet" aria-expanded={code} onClick={() => setCode(!code)}>{code ? "Hide the code" : "Show the code"}</button>
            <button className="btn btn-bare" aria-expanded={why} onClick={() => setWhy(!why)}>{why ? "Got it" : "Explain it"}</button>
          </div>
          {code && <pre className="mt-2 overflow-x-auto rounded-md bg-panel p-3 text-xs leading-5">{offer.sketch.code.trimEnd()}</pre>}
          {why && <ul className="mt-2 list-disc space-y-1 rounded-md bg-panel p-3 pl-7 font-sans text-sm text-mute">{offer.sketch.explain.map((e) => <li key={e}>{e}</li>)}</ul>}
        </>
      )}
    </div>
  );
}
