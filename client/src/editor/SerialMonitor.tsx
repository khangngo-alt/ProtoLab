import { useEffect, useRef, useState } from "react";
import { useSim } from "../runtime/useSim";
import { useProject } from "../workbench/useProject";

export function SerialMonitor() {
  const { serial, send, clearSerial, status } = useSim();
  const python = useProject((s) => s.doc?.files[0].language === "python");
  const out = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const [text, setText] = useState("");
  useEffect(() => { if (stick.current && out.current) out.current.scrollTop = out.current.scrollHeight; }, [serial]);
  return (
    <div className="flex h-full flex-col">
      <pre ref={out} tabIndex={0} aria-label="Serial output" data-testid="serial" className="flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap"
        onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 24; }}>
        {serial || <span className="font-sans text-sm text-mute">Text from {python ? "print()" : "Serial.print()"} appears here while the simulation runs.</span>}
      </pre>
      <form className="flex gap-2 border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); send(`${text}\n`); setText(""); }}>
        <input className="field h-8 min-w-0 flex-1 font-mono" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message to the board" aria-label="Message to the board" disabled={status !== "running"} />
        <button className="btn btn-quiet" disabled={status !== "running"}>Send</button>
        <button type="button" className="btn btn-bare" onClick={clearSerial}>Clear</button>
      </form>
    </div>
  );
}
