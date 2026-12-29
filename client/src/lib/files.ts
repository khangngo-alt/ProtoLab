import { ProjectDocSchema, ProjectNameSchema, type ProjectDoc } from "@protolab/shared";
import { buildNetlist } from "../circuit/netlist";
import { findDef } from "../parts/registry";

export const exportProject = (name: string, doc: ProjectDoc) => JSON.stringify({ app: "protolab", name, doc }, null, 2);

/** Reads an exported project. Throws an Error whose message can be shown as is. */
export function parseProject(text: string): { name: string; doc: ProjectDoc } {
  let raw: { name?: unknown; doc?: unknown } | null = null;
  try { raw = JSON.parse(text); } catch { /* reported below */ }
  const doc = ProjectDocSchema.safeParse(raw?.doc);
  if (!doc.success) throw new Error("This file isn't a ProtoLab project. Choose a .json file you exported from ProtoLab.");
  const { parts, wires } = doc.data;
  const unknown = parts.find((p) => !findDef(p.type));
  if (unknown) throw new Error(`This project uses a part this version of ProtoLab doesn't have: ${unknown.type}.`);
  const net = buildNetlist(doc.data);
  const ids = [...parts, ...wires].map((x) => x.id);
  if (new Set(ids).size !== ids.length || wires.some((w) => !net.pin(w.from.part, w.from.pin) || !net.pin(w.to.part, w.to.pin))) throw new Error("This project file is damaged: some of its wires or parts don't match up.");
  const name = ProjectNameSchema.safeParse(raw?.name);
  return { name: name.success ? name.data : "Imported project", doc: doc.data };
}
export const fileName = (name: string, ext: string) => `${name.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim() || "project"}.${ext}`;

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = accept;
    i.onchange = () => resolve(i.files?.[0] ?? null);
    i.oncancel = () => resolve(null);
    i.click();
  });
}
export const MAX_SKETCH = 200_000;
export const CODE_FILES = { cpp: { ext: "ino", accept: ".ino,.cpp,.c,.h,.txt,.py" }, python: { ext: "py", accept: ".py,.txt,.ino" } };
/** Reads code from a file, if it is in the language the board runs. */
export async function readSketch(f: Pick<File, "name" | "text">, language: "cpp" | "python" = "cpp"): Promise<string> {
  const py = /\.py$/i.test(f.name), ino = /\.(ino|cpp|c|h)$/i.test(f.name);
  if (py && language === "cpp") throw new Error("That file is Python, and this board runs Arduino C++. Click Raspberry Pi Pico in the parts list to swap boards, then import it again.");
  if (ino && language === "python") throw new Error("That file is an Arduino sketch, and this board runs Python. Click Arduino Uno in the parts list to swap boards, then import it again.");
  if (!py && !ino && !/\.txt$/i.test(f.name)) throw new Error(language === "python" ? "Choose a Python file (.py)." : "Choose an Arduino sketch (.ino).");
  const text = (await f.text()).replace(/\r\n/g, "\n");
  if (text.length > MAX_SKETCH) throw new Error("That sketch is too large.");
  return text;
}
