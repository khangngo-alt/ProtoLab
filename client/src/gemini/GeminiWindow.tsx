import type { ProjectDoc } from "@protolab/shared";
import { Check, ClipboardPaste, Copy, ExternalLink, Play, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Advice } from "../circuit/coach";
import { specOf } from "../circuit/board";
import { boardPart, defOf } from "../parts/registry";
import type { Language } from "../parts/types";
import { checkReply, type Checked } from "./check";
import { langName } from "./limits";
import { followUp, question, type CodeError, type Kind, type Trouble } from "./question";

export const GEMINI = "https://gemini.google.com/app";
/** How the window starts: what the student already said, and which half to show. */
export interface Opening { kind?: Kind; text?: string; tab?: Tab }
type Tab = "ask" | "paste";
interface Props {
  start: Opening; doc: ProjectDoc; error: CodeError | null; advice: Pick<Advice, "kind" | "title" | "message">[];
  /** The question has been copied, so an answer may be on its way. */
  onCopied(): void;
  /** Puts code in the project. Gives back a way to undo it. */
  use(code: string, language: Language): () => void;
  run(): void; close(): void;
}
const KINDS: Record<Kind, { label: string; ask: string; hint: string }> = {
  fix: { label: "Fix a problem", ask: "What goes wrong? (optional)", hint: "The light stays on when I let go of the button" },
  explain: { label: "Explain my project", ask: "Anything you especially want to know? (optional)", hint: "Why does the LED need a resistor?" },
  change: { label: "Add or change something", ask: "What should it do?", hint: "Play a short tune when the light comes on" },
  own: { label: "My own question", ask: "What do you want to ask?", hint: "Could I run this from a battery?" },
};
const copyText = async (text: string) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

export function GeminiWindow(props: Props) {
  const box = useRef<HTMLDialogElement>(null), { close } = props;
  // Opening moves the focus to the first tab, but typing is what comes next.
  useEffect(() => { box.current?.showModal(); box.current?.querySelector<HTMLElement>("[role=tabpanel]:not([hidden]) textarea")?.focus(); }, []);
  const [tab, setTab] = useState<Tab>(props.start.tab ?? "ask");
  return (
    <dialog ref={box} aria-label="Ask Gemini" onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="m-auto max-h-[90vh] w-[40rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-line bg-panel p-0 text-sm text-ink shadow-2xl backdrop:bg-black/50">
      <div className="flex max-h-[90vh] flex-col" data-testid="gemini">
        <div className="flex items-center gap-1 border-b border-line pr-2 pl-3">
          <div role="tablist" aria-label="Ask Gemini" className="flex">
            {([["ask", "1. Ask"], ["paste", "2. Paste the answer"]] as const).map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`h-11 border-b-2 px-3 font-medium ${tab === k ? "border-amber text-ink" : "border-transparent text-mute hover:text-ink"}`}>{label}</button>)}
          </div>
          <button className="btn btn-bare ml-auto px-2" aria-label="Close" onClick={close}><X className="size-4" /></button>
        </div>
        {/* Both halves stay, so switching between them loses nothing. */}
        <div role="tabpanel" hidden={tab !== "ask"} className="min-h-0 overflow-y-auto px-5 pt-4 pb-5"><Ask {...props} back={() => setTab("paste")} /></div>
        <div role="tabpanel" hidden={tab !== "paste"} className="min-h-0 overflow-y-auto px-5 pt-4 pb-5"><Paste {...props} shown={tab === "paste"} /></div>
      </div>
    </dialog>
  );
}

function Ask({ start, doc, error, advice, onCopied, back }: Props & { back(): void }) {
  const wrong = advice.filter((a) => a.kind !== "next");
  const [kind, setKind] = useState<Kind>(start.kind ?? (error || wrong.length ? "fix" : "change")), [text, setText] = useState(start.text ?? "");
  const [state, setState] = useState<"idle" | "copied" | "opened" | "blocked" | "refused">("idle"), [open, setOpen] = useState(false), full = useRef<HTMLTextAreaElement>(null), words = useRef<HTMLTextAreaElement>(null);
  const said = useMemo(() => question(doc, { kind, text, error, advice: kind === "fix" ? advice : wrong }), [doc, kind, text, error, advice]); // eslint-disable-line react-hooks/exhaustive-deps
  const needs = (kind === "change" || kind === "own") && !text.trim();
  useEffect(() => setState("idle"), [said]);
  // Coming back from another tab after copying most likely means there is an answer to paste.
  useEffect(() => { if (state !== "opened" && state !== "copied") return; let left = false; const away = () => { left = true; }, here = () => { if (left) back(); }; addEventListener("blur", away); addEventListener("focus", here); return () => { removeEventListener("blur", away); removeEventListener("focus", here); }; }, [state, back]);
  const copy = async (go: boolean) => {
    if (needs) { words.current?.focus(); return; }
    if (!(await copyText(said))) { setOpen(true); setState("refused"); requestAnimationFrame(() => { full.current?.focus(); full.current?.select(); }); return; }
    onCopied();
    if (!go) { setState("copied"); return; }
    const tab = window.open(GEMINI, "_blank");
    if (tab) tab.opener = null;
    setState(tab ? "opened" : "blocked");
  };
  const link = <a className="text-amber hover:underline" href={GEMINI} target="_blank" rel="noreferrer">Open Gemini</a>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void copy(true); }}>
      <p className="max-w-prose">ProtoLab writes the question for you, with your parts, wiring and code in it. You paste it into Gemini.</p>
      <fieldset className="mt-4"><legend className="font-semibold">What do you need?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{(Object.keys(KINDS) as Kind[]).map((k) => (
          <label key={k} className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-amber ${kind === k ? "border-amber bg-raised" : "border-line hover:bg-raised/60"}`}><input type="radio" name="kind" className="accent-amber" checked={kind === k} onChange={() => setKind(k)} />{KINDS[k].label}</label>
        ))}</div>
      </fieldset>
      <label className="mt-4 block font-semibold">{KINDS[kind].ask}
        <textarea ref={words} className="field mt-1.5 block h-20 w-full resize-y py-2 font-normal" maxLength={1000} placeholder={KINDS[kind].hint} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {kind === "fix" && (error || wrong.length > 0) && <p className="mt-2 text-mute">{error ? `Your code error on line ${error.line} is included.` : `What the Lab TA found is included.`}</p>}
      <details className="mt-4" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-mute hover:text-ink">See what will be copied</summary>
        <textarea ref={full} readOnly aria-label="What will be copied" className="field mt-2 block h-64 w-full resize-y py-2 font-mono text-xs leading-5" value={said} />
      </details>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn btn-main h-9" disabled={needs}><ExternalLink className="size-4" />Copy and open Gemini</button>
        <button type="button" className="btn btn-quiet h-9" disabled={needs} onClick={() => void copy(false)}><Copy className="size-4" />Just copy</button>
        {needs && <span className="text-mute">Write what you want first.</span>}
      </div>
      <p role="status" data-testid="copy-status" className="mt-3 empty:hidden">
        {state === "opened" && <span className="text-live">Copied. Paste it into Gemini with Ctrl+V (Cmd+V on a Mac), then bring the answer back here.</span>}
        {state === "copied" && <span className="text-live">Copied. Paste it into any AI you like, then bring the answer back here.</span>}
        {state === "blocked" && <>Copied, but your browser didn't open the new tab. {link}, then paste it there.</>}
        {state === "refused" && <>Your browser didn't allow copying. The text above is selected, so press Ctrl+C (Cmd+C on a Mac). {link}, then paste it there.</>}
      </p>
      <p className="mt-3 text-xs text-mute">Gemini is made by Google, not ProtoLab. You need your own Google account, and it can be wrong. ProtoLab leaves out your name, email and project name, but your code goes in as it is.</p>
    </form>
  );
}

function Paste({ doc, use, run, close, shown }: Props & { shown: boolean }) {
  const [reply, setReply] = useState(""), [result, setResult] = useState<Checked | null>(null), [busy, setBusy] = useState(false), [undo, setUndo] = useState<{ back(): void } | null>(null), [asked, setAsked] = useState<"yes" | "no" | null>(null);
  const input = useRef<HTMLTextAreaElement>(null), now = useRef(doc);
  now.current = doc;
  useEffect(() => { if (shown) input.current?.focus(); }, [shown]);
  useEffect(() => {
    setResult(null); setAsked(null); setUndo(null);
    if (!reply.trim()) { setBusy(false); return; }
    setBusy(true);
    let stop = () => {};
    const wait = setTimeout(() => { stop = checkReply(reply, now.current, (r) => { setResult(r); setBusy(false); }); }, 300);
    return () => { clearTimeout(wait); stop(); };
  }, [reply]);
  const board = boardPart(doc), language = langName(specOf(doc)), name = board ? defOf(board.type).name : "board";
  const again = (t: Trouble) => <button className="btn btn-quiet" onClick={() => void copyText(followUp(doc, t)).then((ok) => setAsked(ok ? "yes" : "no"))}><Copy className="size-4" />Copy a follow-up for Gemini</button>;
  const add = (label: string, main = true) => result && "code" in result && <button className={`btn ${main ? "btn-main" : "btn-bare"}`} onClick={() => setUndo({ back: use(result.code, result.language) })}><ClipboardPaste className="size-4" />{label}</button>;
  const fresh = result?.kind === "runs" ? result.warnings.filter((w) => !w.old) : [], old = result?.kind === "runs" ? result.warnings.filter((w) => w.old) : [];
  const list = (all: { title: string; message: string }[]) => <ul className="mt-2 grid gap-2">{all.map((w) => <li key={w.title + w.message}><span className="font-medium text-amber">{w.title}</span><span className="mt-0.5 block text-mute">{w.message}</span></li>)}</ul>;
  const body = () => {
    switch (result?.kind) {
      case "none": return <><h3 className="font-semibold">There's no code in that</h3><p className="mt-1">If Gemini only explained something, there's nothing to add. If it did write code, copy the whole answer and paste it again.</p></>;
      case "partial": return <><h3 className="font-semibold">That's only part of a program</h3><p className="mt-1">ProtoLab needs all of it, from the first line to the last.</p><div className="mt-3 flex flex-wrap gap-2">{again({ kind: "partial" })}</div></>;
      case "language": return <><h3 className="font-semibold">That's {result.language === "python" ? "Python" : "Arduino C++"}</h3><p className="mt-1">Your {name} runs {language}.</p><div className="mt-3 flex flex-wrap gap-2">{again({ kind: "language" })}</div></>;
      case "board": return <><h3 className="font-semibold">There's no board to run it on</h3><p className="mt-1">Add a board from the parts list first, such as an Arduino Uno.</p></>;
      case "error": return <><h3 className="font-semibold text-danger">It has a mistake on line {result.line}</h3><p className="mt-1">{result.message}</p><pre className="mt-2 overflow-x-auto rounded-md bg-bench px-3 py-2 font-mono text-xs">{result.code.split("\n")[result.line - 1]?.trim()}</pre><div className="mt-3 flex flex-wrap gap-2">{again({ kind: "error", line: result.line, message: result.message, code: result.code })}{add("Add it anyway", false)}</div></>;
      case "slow": return <><h3 className="font-semibold text-danger">It never finished</h3><p className="mt-1">This code keeps the board so busy that nothing else can happen, so I stopped it.</p><div className="mt-3 flex flex-wrap gap-2">{again({ kind: "slow" })}</div></>;
      case "runs": return (
        <>
          <h3 className={`font-semibold ${fresh.length ? "text-amber" : "text-live"}`}>{fresh.length ? "It runs, but there's something to look at" : "It runs on your circuit"}</h3>
          <p className="mt-1">{result.did.length ? result.did.join(" ") : `I ran it for ${result.seconds} seconds, and nothing on your bench reacted.`}</p>
          {fresh.length > 0 && list(fresh)}
          {old.length > 0 && <div className="mt-3"><p className="text-mute">Your project had {old.length > 1 ? "these warnings" : "this warning"} before, and still does:</p>{list(old)}</div>}
          {result.more > 0 && <p className="mt-2 text-mute">The answer has more than one program. This is the longest.</p>}
          {!undo && <div className="mt-3 flex flex-wrap items-center gap-2">{add("Add to my code")}{fresh.length > 0 && again({ kind: "wiring", warnings: fresh })}</div>}
          {!undo && <p className="mt-2 text-xs text-mute">Adding it replaces what's in the editor now. I can't tell whether it does what you asked, so try it out.</p>}
        </>
      );
    }
  };
  return (
    <>
      <label className="block font-semibold">Paste Gemini's whole answer here
        <textarea ref={input} className="field mt-1.5 block h-40 w-full resize-y py-2 font-mono text-xs leading-5 font-normal" spellCheck={false} maxLength={200_000} placeholder="Explanations and all. ProtoLab finds the code in it." value={reply} onChange={(e) => setReply(e.target.value)} />
      </label>
      <div aria-live="polite" data-testid="gemini-result" className="mt-4 empty:hidden">
        {busy && <p className="text-mute">Running it on your circuit…</p>}
        {!busy && result && <div className="rounded-lg bg-raised p-4">{body()}
          {undo && <div className="mt-3 flex flex-wrap items-center gap-2"><span className="inline-flex h-8 items-center gap-1.5 font-medium text-live"><Check className="size-4" />In your code</span><button className="btn btn-main" onClick={() => { close(); run(); }}><Play className="size-3.5 fill-current" />Run it</button><button className="btn btn-bare" onClick={() => { undo.back(); setUndo(null); }}>Put my code back</button></div>}
          {asked && <p className="mt-3">{asked === "yes" ? <span className="text-live">Copied. Paste it into the same Gemini chat, then paste the new answer here.</span> : "Your browser didn't allow copying. Tell Gemini in your own words what it says here."}</p>}
        </div>}
      </div>
    </>
  );
}
