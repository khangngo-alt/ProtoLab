import { boardOf } from "@protolab/shared";
import { CircleAlert, Play, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { insertResistor } from "../circuit/fixes";
import { buildNetlist } from "../circuit/netlist";
import { checkCircuit, type Finding, type Fix } from "../circuit/rules";
import { CodeEditor } from "../editor/CodeEditor";
import { SerialMonitor } from "../editor/SerialMonitor";
import { AccountMenu } from "../lib/AccountMenu";
import { Logo, messageOf } from "../lib/Logo";
import { useSim } from "../runtime/useSim";
import { TaPanel } from "../ta/TaPanel";
import { Drawer } from "./Drawer";
import { addPart } from "./edit";
import { bounds } from "./Scene";
import { hasUnsaved, useProject } from "./useProject";
import { Workbench } from "./Workbench";

const Handle = ({ vertical }: { vertical?: boolean }) => <Separator className={`${vertical ? "h-1" : "w-1"} bg-bench transition-colors hover:bg-amber focus-visible:bg-amber`} />;

export default function Workspace() {
  const { id = "" } = useParams();
  const { store } = useAuth();
  const go = useNavigate();
  const { doc, name, save, id: openId, open, close, rename, edit, setCode, select, keepMine } = useProject();
  const sim = useSim();
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"ta" | "serial">("ta");

  const load = useMemo(() => async () => { try { open(await store.get(id), store); } catch (e) { setError(messageOf(e)); } }, [id, open, store]);
  useEffect(() => {
    void load();
    return () => { useSim.getState().stop(); void close(); };
  }, [load, close]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (hasUnsaved()) e.preventDefault(); };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const circuit = useMemo(() => {
    if (!doc) return null;
    const net = buildNetlist(doc);
    return { net, findings: checkCircuit(doc, {}, net) };
    // Typing code can't change the wiring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.parts, doc?.wires]);
  const live = sim.snapshot?.findings;
  const findings = useMemo<Finding[]>(() => {
    const all = [...(circuit?.findings ?? [])];
    for (const f of live ?? []) if (!all.some((x) => x.rule === f.rule && x.parts.join() === f.parts.join())) all.push(f);
    return all;
  }, [circuit, live]);
  const fault = useMemo(() => ({ parts: new Set(findings.filter((f) => f.rule.startsWith("led-")).flatMap((f) => f.parts)), wires: new Set(findings.flatMap((f) => f.wires)) }), [findings]);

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

  const dangers = findings.filter((f) => f.severity === "danger").length;
  const seen = useRef(0);
  useEffect(() => { if (dangers > seen.current) setTab("ta"); seen.current = dangers; }, [dangers]);

  if (error) return <div className="grid h-full place-items-center"><div className="text-center"><p role="alert">{error}</p><Link className="btn btn-quiet mt-4" to="/">My projects</Link></div></div>;
  if (!doc || !circuit || openId !== id) return <p className="grid h-full place-items-center text-mute">Loading…</p>;

  const add = (type: string) => {
    const b = bounds(doc);
    // New parts appear below the circuit, each beside the last, so they never plug in by accident.
    const loose = doc.parts.length;
    let made = "";
    edit((d) => { const r = addPart(d, type, b.x + 4 + ((loose * 7) % 42), b.y + b.h + 5); made = r.id; return r.doc; });
    select(made);
  };
  const fix = (f: Fix) => {
    const next = insertResistor(doc, f.led, f.ohms);
    if (next) edit(() => next);
    return !!next;
  };
  const status = { saved: store.kind === "guest" ? "Saved in this browser" : "Saved to your account", unsaved: "Unsaved changes", saving: "Saving…", error: "Couldn't save. Retrying…", conflict: "Not saved" }[save];

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
        <Link to="/" aria-label="ProtoLab, my projects"><Logo /></Link>
        <input aria-label="Project name" maxLength={80} value={name} onChange={(e) => rename(e.target.value)} className="h-8 w-52 min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium hover:border-line focus:border-line focus:bg-bench" />
        <span role="status" data-testid="save-status" className={`truncate text-sm ${save === "error" || save === "conflict" ? "text-danger" : "text-mute"}`}>{status}</span>
        <div className="ml-auto flex items-center gap-2">
          {running
            ? <button className="btn btn-quiet w-32 justify-center" onClick={sim.stop}><Square className="size-3.5 fill-current" />Stop</button>
            : <button className="btn btn-main w-32 justify-center" onClick={() => { if (tab === "ta" && !dangers) setTab("serial"); sim.start(doc); }}><Play className="size-3.5 fill-current" />Run</button>}
          <button className="btn btn-bare" onClick={() => go("/")}>My projects</button>
          <AccountMenu beforeLeave={close} />
        </div>
      </header>
      {save === "conflict" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-danger/15 px-4 py-2 text-sm">
          <CircleAlert className="size-4 text-danger" /><span className="mr-auto">This project was changed in another tab. Saving is off until you choose which version to keep.</span>
          <button className="btn btn-quiet" onClick={() => { sim.stop(); void load(); }}>Load the other version</button>
          <button className="btn btn-main" onClick={keepMine}>Keep this version</button>
        </div>
      )}
      <Group orientation="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={230} minSize={180} maxSize={360}><Drawer add={add} hasBoard={boardOf(doc) !== null} /></Panel>
        <Handle />
        <Panel minSize={320}><Workbench key={id} net={circuit.net} fault={fault} /></Panel>
        <Handle />
        <Panel defaultSize={420} minSize={300}>
          <Group orientation="vertical">
            <Panel defaultSize="56%" minSize={120}>
              <div className="flex h-full flex-col bg-[#1b2128]">
                <div className="flex h-9 shrink-0 items-center border-b border-line px-3 font-mono text-xs text-mute">{doc.files[0].name}</div>
                <div className="min-h-0 flex-1"><CodeEditor value={doc.files[0].content} onChange={setCode} error={sim.error} /></div>
                {sim.error && <p role="alert" data-testid="code-error" className="border-t border-line bg-danger/15 px-3 py-2 text-sm"><span className="font-medium text-danger">Line {sim.error.line}.</span> {sim.error.message}</p>}
              </div>
            </Panel>
            <Handle vertical />
            <Panel minSize={120}>
              <div className="flex h-full flex-col bg-panel">
                <div role="tablist" className="flex h-9 shrink-0 border-b border-line text-sm">
                  {([["ta", "Lab TA"], ["serial", "Serial monitor"]] as const).map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex items-center gap-2 border-b-2 px-4 ${tab === k ? "border-amber text-ink" : "border-transparent text-mute hover:text-ink"}`}>
                      {label}{k === "ta" && findings.length > 0 && <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-semibold text-bench ${dangers ? "bg-danger" : "bg-amber"}`}>{findings.length}</span>}
                    </button>
                  ))}
                </div>
                <div role="tabpanel" className="min-h-0 flex-1">{tab === "ta" ? <TaPanel findings={findings} doc={doc} paused={sim.status === "paused"} onFix={fix} /> : <SerialMonitor />}</div>
              </div>
            </Panel>
          </Group>
        </Panel>
      </Group>
    </div>
  );
}
