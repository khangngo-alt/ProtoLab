import { boardOf, type ProjectDoc } from "@protolab/shared";
import { CircleAlert, Code, Download, EyeOff, FileUp, MessageCircleQuestion, Play, Share2, Square, X } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Group, Panel, Separator, type PanelImperativeHandle } from "react-resizable-panels";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { guestStore, useAuth } from "../auth/useAuth";
import type { Move } from "../circuit/coach";
import { pinNames } from "../circuit/pinNames";
import { buildNetlist } from "../circuit/netlist";
import { CodeEditor } from "../editor/CodeEditor";
import { SerialMonitor } from "../editor/SerialMonitor";
import { SignalPanel } from "../editor/SignalPanel";
import { SerialPlotter } from "../editor/SerialPlotter";
import { emptyPlot } from "../editor/plot";
import { AccountMenu } from "../lib/AccountMenu";
import { LoadGuard } from "../lib/LoadGuard";
import { Logo, messageOf } from "../lib/Logo";
import { noSignals, useSim } from "../runtime/useSim";
import { openExample } from "../explain/open";
import { PartPage } from "../explain/PartPage";
import { LabPanel } from "../labs/LabPanel";
import { startLab } from "../labs/open";
import { useLab } from "../labs/useLab";
import { GeminiWindow, type Opening } from "../gemini/GeminiWindow";
import type { Idea } from "../planner/ideas";
import { openPlan } from "../planner/open";
import { PlanPage, type Asked } from "../planner/PlanPage";
import { TaPanel } from "../ta/TaPanel";
import { TerminalPanel } from "../ta/TerminalPanel";
import { sameMove, useCoach } from "../ta/useCoach";
import { CODE_FILES, download, exportProject, fileName, pickFile, readSketch } from "../lib/files";
import { ShareWindow } from "../share/ShareWindow";
import { Checkpoints } from "./Checkpoints";
import { Drawer } from "./Drawer";
import { ShoppingList } from "./ShoppingList";
import { boardPart, boardSpec, defOf, findDef } from "../parts/registry";
import type { Language } from "../parts/types";
import { matchCode, speak } from "../lib/starter";
import { addPart, addShape, freeSpot, swapBoard } from "./edit";
import { MAX_SHAPES, type Shape } from "@protolab/shared";
import { makeShape, MM, type OwnKind } from "../bench3d/shapes/kinds";
import { settled } from "../bench3d/shapes/mount";
import { boundsOf } from "../bench3d/shapes/panels";
import { ImportWindow, MODEL_FILES } from "../bench3d/shapes/ImportWindow";
import { makeModel, noRoom } from "../bench3d/shapes/model";
import { bounds } from "./Scene";
import { useTitle } from "../lib/useTitle";
import { hasUnsaved, saveNow, useProject } from "./useProject";
import { Workbench } from "./Workbench";
import { diagram } from "../schematic/diagram";
import { keepPlaces } from "../schematic/edit";
import { SchematicView } from "../schematic/SchematicView";
import { canShow3d } from "../bench3d/support";

/** Three.js is large, so it loads only when someone opens the 3D view. */
const View3D = lazy(() => import("../bench3d/View3D"));

const LANGUAGES: Record<Language, string> = { cpp: "C++", python: "Python" };
type View = "bench" | "schematic" | "3d";
type Tab = "lab" | "ta" | "chat" | "serial" | "plot" | "signals" | "shop" | "explain";
const TAB_NAMES: Record<Tab, string> = { lab: "Lab", ta: "Lab TA", chat: "Terminal", serial: "Serial monitor", plot: "Plotter", signals: "Signals", shop: "Shopping list", explain: "Explain" };
/** Arrow keys go along the tabs, so Tab itself passes the whole row in one step. */
const tabKeys = (e: KeyboardEvent<HTMLElement>) => {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")], i = all.indexOf(e.target as HTMLElement);
  const to = i < 0 ? -1 : { ArrowRight: (i + 1) % all.length, ArrowLeft: (i + all.length - 1) % all.length, Home: 0, End: all.length - 1 }[e.key] ?? -1;
  if (to < 0) return;
  // The arrows also move the selected part.
  e.preventDefault(); e.stopPropagation(); all[to].click(); all[to].focus();
  // The terminal takes the focus when it opens. Here it stays on the tabs until Tab is pressed.
  requestAnimationFrame(() => all[to].focus());
};
const HIDE_CODE = "protolab:hide-code";
const Handle = ({ vertical }: { vertical?: boolean }) => <Separator aria-label={vertical ? "Resize the code and the panel below it" : "Resize the bench"} className={`${vertical ? "h-1" : "w-1"} bg-bench transition-colors hover:bg-amber focus-visible:bg-amber`} />;

export default function Workspace() {
  const { id = "" } = useParams();
  const { store, lost } = useAuth();
  const go = useNavigate();
  const { doc, name, save, id: openId, open, close, rename, edit, setCode, select, keepMine } = useProject();
  const sim = useSim();
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<Tab>("ta");
  /** The part whose page is open, and the tab to go back to. A project opened from a page keeps that page beside it. */
  const here = useLocation(), example = (here.state as { explain?: string } | null)?.explain, from = example && findDef(example) ? example : null;
  const [page, setPage] = useState<{ type: string; back: Tab } | null>(null), [opening, setOpening] = useState(false);
  useEffect(() => { setPage(from ? { type: from, back: "ta" } : null); setTab((t) => (from ? "explain" : t === "explain" ? "ta" : t)); setOpening(false); }, [id, from]);
  const explain = (type: string) => { setPage({ type, back: tab === "explain" ? page?.back ?? "ta" : tab }); setTab("explain"); };
  const closePage = () => { setTab((t) => (t === "explain" ? page?.back ?? "ta" : t)); setPage(null); };
  /** The Gemini window, and whether a question is out there waiting for its answer. */
  const [gemini, setGemini] = useState<Opening | null>(null), [awaiting, setAwaiting] = useState(false);
  useEffect(() => { setGemini(null); setAwaiting(false); }, [id]);
  const [sharing, setSharing] = useState(false);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [planning, setPlanning] = useState<Asked | null>(null);
  /** The pin picked in the Signals tab, ringed on the bench. */
  const [marked, setMarked] = useState<string | null>(null);
  /** The row of tabs scrolls when there isn't room for all of them, so the open one is brought into view. */
  const tabRow = useRef<HTMLDivElement | null>(null);
  useEffect(() => { tabRow.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [tab]);
  const codePanel = useRef<PanelImperativeHandle | null>(null);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_CODE) === "1");
  const showCode = (show: boolean) => { if (show) codePanel.current?.resize("56%"); else codePanel.current?.collapse(); };

  // A lab opens on its steps. The first one has no code, so the editor stays out of the way until it's asked for.
  const lab = openId === id ? doc?.lab?.id : undefined, noCode = lab === "light";
  useEffect(() => {
    if (openId !== id) return;
    setTab((t) => (lab ? "lab" : t === "lab" ? "ta" : t));
    if (noCode) codePanel.current?.collapse(); else if (localStorage.getItem(HIDE_CODE) !== "1") codePanel.current?.expand();
  }, [openId, id, lab, noCode]);

  /** The version that was kept as a copy, so leaving with it loses nothing. */
  const copied = useRef<unknown>(null);
  const load = useMemo(() => async () => { try { open(await store.get(id), store); } catch (e) { setError(messageOf(e)); } }, [id, open, store]);
  useEffect(() => {
    void load();
    return () => { useSim.getState().stop(); useSim.setState({ act: {}, serial: "", plot: emptyPlot, signals: noSignals, error: null }); void close(); };
  }, [load, close]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (hasUnsaved() && copied.current !== useProject.getState().doc) e.preventDefault(); };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  useTitle(error ? "Project not found" : openId === id ? name.trim() || "Untitled project" : undefined);
  const net = useMemo(() => (doc ? buildNetlist(doc) : null),
    // Typing code can't change the wiring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc?.parts, doc?.wires]);

  const names = useMemo(() => (doc && net ? pinNames(doc, net) : {}), [doc?.parts, net]); // eslint-disable-line react-hooks/exhaustive-deps
  const running = sim.status === "running";
  // A paused run describes the old wiring, so any rewiring clears it.
  const paused = sim.status === "paused";
  const pausedOn = useRef<unknown[] | null>(null);
  useEffect(() => {
    if (!paused || !doc) { pausedOn.current = null; return; }
    pausedOn.current ??= [doc.parts, doc.wires];
    if (pausedOn.current[0] !== doc.parts || pausedOn.current[1] !== doc.wires) useSim.getState().stop();
  }, [paused, doc]);
  const pushed = useRef<unknown>(null);
  useEffect(() => {
    if (!doc || !running) { pushed.current = null; return; }
    const key = doc.parts, wires = doc.wires;
    const was = pushed.current as { key: unknown; wires: unknown } | null;
    pushed.current = { key, wires };
    if (was && (was.key !== key || was.wires !== wires)) useSim.getState().updateDoc(doc);
  }, [doc, running]);

  const view = useCoach(doc, sim.status !== "idle");
  const steps = useLab(openId === id ? doc : null, openId, running, store);
  const { now, later } = view;
  const covered = new Set([...(now ? [now] : []), ...later].flatMap((a) => (a.kind === "danger" ? [a.rule, "pin-overcurrent"] : [a.rule])));
  const live = (sim.snapshot?.findings ?? []).filter((f) => !covered.has(f.rule));
  const { fault, hint } = useMemo(() => {
    const marks = { parts: new Set(now?.parts), wires: new Set(now?.wires) }, none = { parts: new Set<string>(), wires: new Set<string>() };
    return now?.kind === "danger" ? { fault: marks, hint: none } : { fault: none, hint: marks };
  }, [now]);
  /** A fix clicked just after an edit, kept until the coach has looked at that edit. Its own copy of the project is too old to use. */
  const wanted = useRef<{ move: Move; from: typeof view.advice } | null>(null);
  useEffect(() => {
    const w = wanted.current;
    if (!w || !doc || view.doc !== doc) return;
    wanted.current = null;
    const m = sameMove(w.from, w.move, view.advice);
    if (m) replace(m.doc);
  });
  /** The same project as a breadboard, a schematic or in 3D. It is in the address, so that reloading keeps it. */
  const [query, setQuery] = useSearchParams(), asked = query.get("view"), seen: View = asked === "schematic" ? asked : asked === "3d" && canShow3d() ? asked : "bench", schematic = seen === "schematic";
  const look = (as: View) => { select(null); setQuery(as === "bench" ? {} : { view: as }, { replace: true, state: here.state }); };
  const flat = () => { look("bench"); setNote("This browser can't show 3D here, so you're on the breadboard. Turning on graphics acceleration in the browser's settings may help."); };
  useEffect(() => { if (asked === "3d" && !canShow3d()) flat(); }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const [shown, setShown] = useState<Move | null>(null);
  // A schematic has no holes to show a suggestion in, so that opens the breadboard.
  useEffect(() => { if (shown && schematic) look("bench"); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(null), [doc]);

  const replace = (next: ProjectDoc) => edit(() => next);
  const danger = now?.kind === "danger", count = (now ? 1 : 0) + later.length + live.length;
  const wrong = now && now.kind !== "next" ? now.id : null;
  // A conversation is only interrupted for something dangerous; otherwise the badge is enough.
  useEffect(() => { if (wrong) setTab((t) => ((t === "chat" || t === "lab" || t === "explain" || t === "shop") && !danger ? t : "ta")); }, [wrong, danger]);

  const advice = useMemo(() => [...(now ? [now] : []), ...later, ...live.map((f) => ({ kind: "mistake" as const, title: f.title, message: f.message }))], [now, later, live.map((f) => f.rule).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <main className="grid h-full place-items-center px-6"><div className="text-center"><h1 className="text-xl font-semibold">This project didn't open</h1><p role="alert" className="mt-2 text-mute">{error}</p><Link className="btn btn-main mt-4" to="/">My projects</Link></div></main>;
  if (!doc || !net || openId !== id) return <p className="grid h-full place-items-center text-mute">Loading…</p>;

  const swap = (type: string) => {
    const { doc: next, id: made, lost } = swapBoard(doc, type), was = doc.files[0].language, now = matchCode(next).files[0].language, NAMES = { cpp: "Arduino", python: "Python" };
    sim.stop(); edit(() => next); select(made); setFileError("");
    setNote([`Swapped to the ${defOf(type).name}.`, was !== now && `It runs ${NAMES[now]} code, and your ${NAMES[was]} code comes back if you swap back.`, lost > 0 && `${lost === 1 ? "One wire" : `${lost} wires`} came off, because the pins have other names here.`].filter(Boolean).join(" "));
  };
  const add = (type: string) => {
    if (defOf(type).board && boardOf(doc)) { swap(type); return; }
    let made = "";
    edit((d) => { const at = freeSpot(d, type), r = addPart(schematic ? keepPlaces(d, diagram(d, net)) : d, type, at.x, at.y); made = r.id; return r.doc; });
    select(made);
  };
  /** Shapes are made in the 3D view, so adding one opens it. */
  const full = () => { const over = (doc.shapes?.length ?? 0) >= MAX_SHAPES; if (over) setNote(`A project can have ${MAX_SHAPES} shapes. Delete one to add another.`); return over; };
  const putShape = (s: Shape) => { if (seen !== "3d") look("3d"); edit((d) => addShape(d, s)); select(s.id); };
  /** Beside everything that's there, level with its middle. */
  const beside = (w: number) => {
    const b = bounds(doc), all = settled(doc).map(boundsOf); if (!doc.parts.length && !all.length) return { x: 0, z: 0 };
    return { x: Math.ceil(Math.max(...(doc.parts.length ? [(b.x + b.w) * MM] : []), ...all.map((a) => a.max[0])) + 12 + w / 2), z: Math.round(doc.parts.length ? (b.y + b.h / 2) * MM : (all[0].min[2] + all[0].max[2]) / 2) };
  };
  const makeOne = (kind: OwnKind) => { if (full()) return; const s = makeShape(kind, 0, 0); putShape({ ...s, ...beside(s.w) }); };
  const importModel = (f: File | null | undefined) => { if (f && !full()) setModelFile(f); };
  const nextLab = async (next: string) => {
    try { await close(); go(`/project/${await startLab(store, next, boardOf(doc) ?? "arduino-uno", doc.files[0].language)}`); } catch (e) { setNote(messageOf(e)); }
  };
  const tryIt = async (type: string) => {
    setOpening(true);
    // The language showing only counts if the example runs on this board. `openExample` checks that.
    try { await close(); go(`/project/${await openExample(store, type, boardOf(doc) ?? "arduino-uno", doc.files[0].language)}`, { state: { explain: type } }); } catch (e) { setNote(messageOf(e)); setOpening(false); void load(); }
  };
  const openPlanned = async (idea: Idea, how: "steps" | "finished") => {
    setOpening(true);
    try { await close(); const next = await openPlan(store, idea, boardOf(doc) ?? "arduino-uno", how, doc.files[0].language); setPlanning(null); go(`/project/${next}`); } catch (e) { setNote(messageOf(e)); setOpening(false); setPlanning(null); void load(); }
  };
  const apply = (m: Move) => { if (view.doc === doc) replace(m.doc); else wanted.current = { move: m, from: view.advice }; };
  const importSketch = async (f: File | null | undefined) => {
    if (!f) return;
    try {
      const { language, content } = await readSketch(f, file.language, languages);
      // The editor has to show the other language's code before it is replaced, so that its own undo can bring that back.
      if (language !== file.language) flushSync(() => show(language));
      setCode(content); setFileError("");
    } catch (e) { setFileError(messageOf(e)); }
  };
  const show = (language: Language) => { sim.stop(); useSim.setState({ error: null }); edit((d) => speak(d, language)); setFileError(""); };
  /** Before signing in or out. Work that can't reach the account is kept in this browser as a copy. Gives back the guest project to take along. */
  const prepare = async () => {
    await saveNow();
    if (store.kind === "guest") return id;
    if (!hasUnsaved()) return undefined;
    const now = useProject.getState(), copy = await guestStore.create(`${now.name.trim().slice(0, 65) || "Untitled project"} (recovered)`, now.doc!);
    copied.current = now.doc;
    return copy.id;
  };
  const askAboutError = () => setGemini({ kind: "fix" });
  /** Puts in code from outside. The editor has to show its language first, so that its own undo can bring the old code back. */
  const useCode = (content: string, language: Language) => {
    const was = doc.files[0], old = doc.files.find((f) => f.language === language);
    sim.stop(); if (language !== was.language) flushSync(() => show(language));
    useSim.setState({ error: null }); setCode(content); setAwaiting(false);
    return () => { useSim.getState().stop(); useSim.setState({ error: null }); if (old) setCode(old.content); if (language !== was.language) show(was.language); };
  };
  const file = doc.files[0], { ext, accept } = CODE_FILES[file.language], languages = boardSpec(boardPart(doc)?.type)?.languages ?? [file.language];
  const status = { saved: store.kind === "guest" ? "Saved in this browser" : "Saved to your account", unsaved: "Unsaved changes", saving: "Saving…", error: "Couldn't save. Retrying…", conflict: "Not saved" }[save];

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
        <Link to="/" aria-label="ProtoLab, my projects"><Logo /></Link>
        <input aria-label="Project name" maxLength={80} value={name} onChange={(e) => rename(e.target.value)} className="h-8 w-52 min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium hover:border-line focus:border-line focus:bg-bench" />
        <span role="status" data-testid="save-status" className={`truncate text-sm ${save === "error" || save === "conflict" ? "text-danger" : "text-mute"}`}>{status}</span>
        <div className="ml-auto flex items-center gap-2">
          {running
            ? <button className="btn btn-quiet w-32 justify-center max-lg:w-24" onClick={sim.stop}><Square className="size-3.5 fill-current" />Stop</button>
            : <button className="btn btn-main w-32 justify-center max-lg:w-24" onClick={() => { if (tab === "ta" && !now) setTab("serial"); sim.start(doc); }}><Play className="size-3.5 fill-current" />Run</button>}
          <button className="btn btn-bare" title="Take a question about this project to Gemini" onClick={() => setGemini(awaiting ? { tab: "paste" } : {})}><MessageCircleQuestion className="size-4" /><span className="max-lg:sr-only">Ask Gemini</span></button>
          <Checkpoints store={store} id={id} doc={doc} restore={(d) => { sim.stop(); replace(d); }} />
          <button className="btn btn-bare" title="Download this project as a file" onClick={() => download(fileName(name, "json"), exportProject(name.trim() || "Untitled project", doc))}><Download className="size-4" /><span className="max-lg:sr-only">Export</span></button>
          <button className="btn btn-bare" title="Get a link that shows this project to someone else" onClick={() => setSharing(true)}><Share2 className="size-4" /><span className="max-lg:sr-only">Share</span></button>
          {sharing && <ShareWindow name={name} doc={doc} close={() => setSharing(false)} />}
          <button className="btn btn-bare" onClick={() => go("/")}>My projects</button>
          <AccountMenu beforeLeave={close} prepare={prepare} />
        </div>
      </header>
      {lost && <p role="alert" className="border-b border-line bg-danger/15 px-4 py-2 text-sm">You've been signed out, so new changes aren't saved. Choose <strong>Sign in again</strong> above to keep them.</p>}
      {save === "conflict" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-danger/15 px-4 py-2 text-sm">
          <CircleAlert className="size-4 text-danger" /><span className="mr-auto">This project was changed in another tab. Saving is off until you choose which version to keep.</span>
          <button className="btn btn-quiet" onClick={() => { sim.stop(); void load(); }}>Load the other version</button>
          <button className="btn btn-main" onClick={keepMine}>Keep this version</button>
        </div>
      )}
      {note && <p role="status" data-testid="swap-note" className="flex items-center justify-between gap-3 bg-raised px-4 py-1.5 text-sm">{note}<button className="btn btn-bare h-7" onClick={() => setNote("")}>Dismiss</button></p>}
      <main className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
      <h1 className="sr-only">{name.trim() || "Untitled project"}</h1>
      <Group orientation="horizontal" className="h-full min-w-[740px]">
        <Panel defaultSize={230} minSize={200} maxSize={360}><Drawer shapes={canShow3d() ? { first: seen === "3d", add: makeOne, importModel: () => void pickFile(MODEL_FILES).then(importModel) } : null} add={add} explain={explain} board={boardOf(doc)} /></Panel>
        <Handle />
        <Panel minSize={250}>
          <div className="relative h-full">
            {schematic ? <SchematicView key={id} explain={explain} swap={swap} net={net} fault={fault} hint={hint} />
              : seen === "3d" ? <LoadGuard what="The 3D view"><Suspense fallback={<p role="status" className="grid h-full place-items-center text-mute">Opening the 3D view…</p>}><View3D key={id} importModel={importModel} full={full} explain={explain} swap={swap} net={net} fault={fault} hint={hint} fail={flat} ghost={shown?.doc ?? null} marked={tab === "signals" ? marked : null} /></Suspense></LoadGuard>
              : <Workbench key={id} explain={explain} swap={swap} net={net} fault={fault} hint={hint} ghost={shown?.doc ?? null} marked={tab === "signals" ? marked : null} />}
            <div role="radiogroup" aria-label="View" className="absolute top-3 right-3 z-10 flex rounded-md border border-line bg-panel p-0.5 text-sm">
              {([["bench", "Breadboard"], ["schematic", "Schematic"], ["3d", "3D"]] as const).map(([k, label]) => <button key={k} role="radio" aria-checked={seen === k} onClick={() => look(k)} className={`h-7 rounded px-2.5 ${seen === k ? "bg-raised text-ink" : "text-mute hover:text-ink"}`}>{label}</button>)}
            </div>
          </div>
        </Panel>
        <Handle />
        <Panel defaultSize={432} minSize={280}>
          <Group orientation="vertical">
            <Panel defaultSize={hidden ? 0 : "56%"} minSize={120} collapsible collapsedSize={0} panelRef={codePanel}
              onResize={(size) => { const gone = size.inPixels < 1; setHidden(gone); if (!noCode) localStorage.setItem(HIDE_CODE, gone ? "1" : "0"); }}>
              <div className="flex h-full flex-col bg-[#1b2128]"
                onDragOverCapture={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); } }}
                onDropCapture={(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); void importSketch(f); } }}>
                <div className="flex h-9 shrink-0 items-center border-b border-line pr-1 pl-3 font-mono text-xs text-mute">
                  {languages.length > 1
                    ? <div role="radiogroup" aria-label="Code language" className="flex rounded-md bg-bench p-0.5 font-sans">{languages.map((l) => (
                      <button key={l} role="radio" aria-checked={l === file.language} title={`Show the ${LANGUAGES[l]} code. Each language keeps its own.`} onClick={() => { if (l !== file.language) show(l); }} className={`h-6 rounded px-2 ${l === file.language ? "bg-raised font-medium text-ink" : "hover:text-ink"}`}>{LANGUAGES[l]}</button>))}</div>
                    : file.name}
                  <span className="ml-auto flex font-sans">
                    <button className="btn btn-bare h-7 px-2 text-xs" title={`Replace the code with a .${ext} file. You can also drop one here.`} onClick={() => void pickFile(accept).then(importSketch)}><FileUp className="size-3.5" />Import</button>
                    <button className="btn btn-bare h-7 px-2 text-xs" title="Download the code" onClick={() => download(fileName(name, ext), file.content)}><Download className="size-3.5" />Save .{ext}</button>
                    <button className="btn btn-bare h-7 px-2 text-xs" onClick={() => showCode(false)}><EyeOff className="size-3.5" />Hide code</button>
                  </span>
                </div>
                {fileError && <p role="alert" className="flex items-center justify-between bg-danger/15 px-3 py-2 text-sm">{fileError}<button className="btn btn-bare h-6 px-2" onClick={() => setFileError("")}>Dismiss</button></p>}
                <div className="min-h-0 flex-1"><CodeEditor key={file.language} language={file.language} value={file.content} onChange={setCode} error={sim.error} /></div>
                {sim.error && <p role="alert" data-testid="code-error" className="border-t border-line bg-danger/15 px-3 py-2 text-sm"><span className="font-medium text-danger">Line {sim.error.line}.</span> {sim.error.message} <button className="ml-1 text-amber hover:underline" onClick={askAboutError}>Ask Gemini</button></p>}
              </div>
            </Panel>
            <Handle vertical />
            <Panel minSize={120}>
              <div className="flex h-full flex-col bg-panel">
                <div className="relative flex h-9 shrink-0 overflow-x-auto overflow-y-hidden border-b border-line text-sm">
                  <div ref={tabRow} role="tablist" aria-label="Help and tools" onKeyDown={tabKeys} className="flex">
                  {page && <button role="tab" tabIndex={tab === "explain" ? 0 : -1} aria-selected={tab === "explain"} className={`w-[5.75rem] border-b-2 pl-2.5 text-left ${tab === "explain" ? "border-amber text-ink" : "border-transparent text-mute hover:text-ink"}`} onClick={() => setTab("explain")}>Explain</button>}
                  {([...(steps ? [["lab", steps.lab.plan ? "Plan" : "Lab"]] as const : []), ["ta", "Lab TA"], ["chat", "Terminal"], ["serial", "Serial monitor"], ["plot", "Plotter"], ["signals", "Signals"], ["shop", "Shopping"]] as const).map(([k, label]) => (
                    <button key={k} role="tab" tabIndex={tab === k ? 0 : -1} aria-selected={tab === k} onClick={() => setTab(k)} className={`flex items-center gap-1.5 border-b-2 px-2 whitespace-nowrap ${tab === k ? "border-amber text-ink" : "border-transparent text-mute hover:text-ink"}`}>
                      {label}{k === "ta" && count > 0 && <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-semibold text-bench ${danger ? "bg-danger" : "bg-amber"}`}>{count}</span>}
                    </button>
                  ))}
                  </div>
                  {/* It sits on the Explain tab, but a list of tabs may only hold tabs. */}
                  {page && <button className="absolute top-1.5 left-[3.9rem] grid size-6 place-items-center rounded text-mute hover:text-ink" aria-label="Close this page" title="Close this page" onClick={closePage}><X className="size-3.5" /></button>}
                  {hidden && <button className="btn btn-bare my-auto mr-1 ml-auto h-7 px-2 text-xs" onClick={() => showCode(true)}><Code className="size-3.5" />Show code</button>}
                </div>
                {hidden && sim.error && <p role="alert" data-testid="code-error-bar" className="flex items-center justify-between gap-3 bg-danger/15 px-3 py-2 text-sm"><span>The code has a mistake on line {sim.error.line}. {sim.error.message}</span><span className="flex shrink-0 gap-2"><button className="btn btn-quiet h-7" onClick={askAboutError}>Ask Gemini</button><button className="btn btn-quiet h-7" onClick={() => showCode(true)}>Show code</button></span></p>}
                <div role="tabpanel" aria-label={TAB_NAMES[tab]} className="min-h-0 flex-1">{tab === "explain" && page ? <div key={page.type} className="h-full overflow-y-auto"><PartPage type={page.type} board={boardOf(doc) ?? "arduino-uno"} language={file.language} busy={opening} here={page.type === from} leaving onTry={() => void tryIt(page.type)} /></div> : tab === "lab" && steps ? <LabPanel key={id} view={steps} doc={doc} running={running} shown={shown} onShow={setShown} onCode={(code) => { sim.stop(); useSim.setState({ error: null }); setCode(code); setFileError(""); if (hidden) showCode(true); }} onNext={(next) => void nextLab(next)} onLeave={() => go("/")} explain={explain} /> : tab === "ta" || tab === "lab" || tab === "explain" ? <TaPanel view={view} live={live} doc={doc} paused={paused} shown={shown} onShow={setShown} onApply={apply} /> : tab === "chat" ? <TerminalPanel key={id} project={id} explain={explain} plan={setPlanning} gemini={(text) => setGemini({ kind: "change", text })} /> : tab === "plot" ? <SerialPlotter /> : tab === "shop" ? <ShoppingList doc={doc} name={name} /> : tab === "signals" ? <SignalPanel names={names} marked={marked} mark={setMarked} /> : <SerialMonitor />}</div>
              </div>
            </Panel>
          </Group>
        </Panel>
      </Group>
      </main>
      {gemini && <GeminiWindow start={gemini} doc={doc} error={sim.error} advice={advice} onCopied={() => setAwaiting(true)} use={useCode} run={() => sim.start(useProject.getState().doc!)} close={() => setGemini(null)} />}
      {modelFile && <ImportWindow file={modelFile} close={() => setModelFile(null)} add={(p, scale, called) => { const s = makeModel(p, scale, called, 0, 0), next = { ...s, ...beside(s.w) }, why = noRoom(doc, next); if (!why) putShape(next); return why; }} />}
      {planning && <PlanPage asked={planning} board={boardOf(doc) ?? "arduino-uno"} language={file.language} busy={opening} leaving open={(idea, how) => void openPlanned(idea, how)} tryIt={(type) => { setPlanning(null); void tryIt(type); }} close={() => setPlanning(null)} />}
    </div>
  );
}
