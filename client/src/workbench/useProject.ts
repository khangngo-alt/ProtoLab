import { boardOf, type Project, type ProjectDoc } from "@protolab/shared";
import { create } from "zustand";
import { AutoSaver, type SaveStatus } from "../storage/autosave";
import { matchCode, speak } from "../lib/starter";
import type { ProjectStore } from "../storage/types";

/** Ticks in a Guided Lab belong to one board. Another board has steps of its own, so they are all checked again. */
const sameBoard = (next: ProjectDoc, was: ProjectDoc): ProjectDoc => ((next.lab?.done.length || next.lab?.finished) && boardOf(next) && boardOf(was) && boardOf(next) !== boardOf(was) ? { ...next, lab: { id: next.lab.id, done: [] } } : next);
const HISTORY = 100;
type Saved = { name: string; doc: ProjectDoc };
interface ProjectState {
  id: string | null; name: string; doc: ProjectDoc | null; save: SaveStatus; selected: string | null;
  past: ProjectDoc[]; future: ProjectDoc[];
  open(p: Project, store: ProjectStore): void;
  close(): Promise<void>;
  rename(name: string): void;
  /** Applies an edit. Pass `step: false` for the in-between moves of a drag. */
  edit(change: (d: ProjectDoc) => ProjectDoc, step?: boolean): void;
  /** Marks the state before a drag as one undo step. */
  checkpoint(): void;
  setCode(content: string): void;
  /** Says which steps of a Guided Lab hold now. It isn't something to undo. A finished lab stays finished. */
  setSteps(done: string[], finished?: boolean): void;
  undo(): void; redo(): void;
  select(id: string | null): void;
  keepMine(): void;
}
let saver: AutoSaver<Saved> | null = null;

export const useProject = create<ProjectState>((set, get) => {
  const changed = () => { const { name, doc } = get(); if (doc) saver?.change({ name: name.trim() || "Untitled project", doc }); };
  /** Edits that rewrote the code, such as a one-click fix: the state on the other side of the edit, and the code to find in the editor for it to be undone. */
  const rewrote = new WeakMap<ProjectDoc, string>();
  const travel = (from: "past" | "future", to: "past" | "future") => {
    const s = get(), doc = s[from].at(-1);
    if (!doc || !s.doc) return;
    // Undo covers the workbench, which language is showing, and code that a fix rewrote. What was typed stays, because the code editor keeps its own history.
    const [now, ...rest] = s.doc.files, back = now.language === doc.files[0].language && rewrote.get(doc) === now.content;
    if (back) rewrote.set(s.doc, doc.files[0].content);
    const put = matchCode(speak({ ...doc, ...(s.doc.lab && { lab: s.doc.lab }), files: back ? [{ ...now, content: doc.files[0].content }, ...rest] : s.doc.files }, doc.files[0].language));
    set({ doc: sameBoard(put, s.doc), [from]: s[from].slice(0, -1), [to]: [...s[to], s.doc], selected: null } as Partial<ProjectState>);
    changed();
  };
  return {
    id: null, name: "", doc: null, save: "saved", selected: null, past: [], future: [],
    open(p, store) {
      saver?.stop();
      saver = new AutoSaver<Saved>({
        revision: p.revision, delayMs: 1500,
        save: async (v, revision) => (await store.update(p.id, { revision, ...v })).revision,
        onStatus: (save) => set({ save }),
      });
      set({ id: p.id, name: p.name, doc: matchCode(p.doc), save: "saved", selected: null, past: [], future: [] });
    },
    async close() { const s = saver; await s?.flush(); s?.stop(); if (saver === s) saver = null; },
    rename(name) { set({ name }); changed(); },
    edit(change, step = true) {
      const { doc, past } = get();
      if (!doc) return;
      const made = matchCode(change(doc)), next = made === doc ? doc : sameBoard(made, doc);
      if (next === doc) return;
      if (step && next.files[0].language === doc.files[0].language && next.files[0].content !== doc.files[0].content) rewrote.set(doc, next.files[0].content);
      set({ doc: next, ...(step && { past: [...past, doc].slice(-HISTORY) }), future: [] });
      changed();
    },
    checkpoint() { const { doc, past } = get(); if (doc && past.at(-1) !== doc) set({ past: [...past, doc].slice(-HISTORY) }); },
    setCode(content) {
      const { doc } = get();
      if (!doc || doc.files[0].content === content) return;
      set({ doc: { ...doc, files: [{ ...doc.files[0], content }, ...doc.files.slice(1)] } });
      changed();
    },
    setSteps(done, finished = false) {
      const { doc } = get(), lab = doc?.lab;
      if (!doc || !lab || (done.length === lab.done.length && done.every((x) => lab.done.includes(x)) && (lab.finished || !finished))) return;
      set({ doc: { ...doc, lab: { ...lab, done, ...(finished && { finished }) } } });
      changed();
    },
    undo: () => travel("past", "future"),
    redo: () => travel("future", "past"),
    select: (selected) => set({ selected }),
    keepMine: () => saver?.overwrite(),
  };
});
export const hasUnsaved = () => saver?.dirty ?? false;
export const saveNow = async () => { await saver?.flush(); };
