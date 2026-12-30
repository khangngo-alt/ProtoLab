import { useEffect, useRef, useState } from "react";
import { LARGEST, UNITS } from "./model";
import type { Packed } from "./simplify";
import type { FromImport } from "./import.worker";
import { loads } from "../../lib/update";

export const MODEL_FILES = ".stl,.obj";
export const isModel = (name: string) => /\.(stl|obj)$/i.test(name);
const MAX_MB = 60;
const size = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString("en-US");

/** Reads a model away from the page, then asks what its numbers mean, because the files don't say. */
export function ImportWindow({ file, add, close }: { file: File; /** Gives back why it can't be added, if it can't. */ add(p: Packed, scale: number, name: string): string | null; close(): void }) {
  const box = useRef<HTMLDialogElement>(null), [model, setModel] = useState<Packed | null>(null), [error, setError] = useState(""), [unit, setUnit] = useState<string>("mm");
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    setModel(null); setError("");
    if (!isModel(file.name)) { setError("Choose an .stl or .obj file."); return; }
    if (file.size > MAX_MB * 1e6) { setError(`This file is larger than ${MAX_MB} MB. Save it with less detail and try again.`); return; }
    let on = true; const w = loads(new Worker(new URL("./import.worker.ts", import.meta.url), { type: "module" }));
    w.onmessage = ({ data }: MessageEvent<FromImport>) => { if (!on) return; w.terminate(); if ("error" in data) { setError(data.error); return; } setModel(data.model); const most = Math.max(...data.model.size), fits = UNITS.filter(([, , k]) => most * k <= LARGEST && most * k >= 5); setUnit(fits[0]?.[0] ?? "mm"); };
    w.onerror = () => { if (on) setError("This file couldn't be read."); };
    file.arrayBuffer().then((data) => { if (on) w.postMessage({ name: file.name, data }, [data]); }, () => { if (on) setError("This file couldn't be opened."); });
    return () => { on = false; w.terminate(); };
  }, [file]);
  const scale = UNITS.find(([k]) => k === unit)![2], most = model ? Math.max(...model.size) : 0, kept = model ? model.faces.length / 3 : 0;
  return (
    <dialog ref={box} aria-label="Import a model" onClose={close} className="m-auto w-[28rem] max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-panel p-5 text-sm text-ink shadow-2xl backdrop:bg-black/50">
      <h2 className="text-base font-semibold">Import a model</h2><p className="mt-0.5 truncate text-mute">{file.name}</p>
      {error ? <p role="alert" className="mt-3 text-danger">{error}</p> : !model ? <p role="status" className="mt-3 text-mute">Reading the file…</p> : (
        <>
          <fieldset className="mt-3 grid gap-1"><legend className="mb-1">The file doesn't say what its numbers mean. Which size is right?</legend>
            {UNITS.map(([k, label, by]) => { const over = most * by > LARGEST; return <label key={k} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${unit === k ? "bg-raised" : ""} ${over ? "text-mute" : ""}`}><input type="radio" name="unit" className="accent-amber" disabled={over} checked={unit === k} onChange={() => setUnit(k)} /><span className="w-24">{label}</span><span className="font-mono text-xs">{over ? "over a metre" : `${[model.size[0], model.size[2], model.size[1]].map((n) => size(n * by)).join(" × ")} mm`}</span></label>; })}
          </fieldset>
          <p className="mt-2 text-xs text-mute">Width, depth and height. You can change the size and turn it afterwards.</p>
          {kept < model.was * 0.98 && model.was > kept && model.was > 10_000 && <p className="mt-2">This model has {model.was.toLocaleString("en-US")} triangles. ProtoLab keeps {kept.toLocaleString("en-US")}, so small details may be missing.</p>}
        </>
      )}
      <div className="mt-4 flex justify-end gap-2"><button className="btn btn-quiet" onClick={close}>Cancel</button>{model && !error && <button className="btn btn-main" disabled={most * scale > LARGEST} onClick={() => { const why = add(model, scale, file.name.replace(/\.[^.]+$/, "")); if (why) setError(why); else close(); }}>Add it</button>}</div>
    </dialog>
  );
}
