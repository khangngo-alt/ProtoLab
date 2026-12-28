import { Search } from "lucide-react";
import { useState } from "react";
import { PARTS } from "../parts/registry";
import type { PartDefinition } from "../parts/types";
import { PART_MIME } from "./Workbench";
import { PartArt, U } from "./Scene";

export function Drawer({ add, hasBoard }: { add(type: string): void; hasBoard: boolean }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const found = PARTS.filter((p) => !q || [p.name, p.category, ...p.keywords].some((s) => s.toLowerCase().includes(q)));
  return (
    <div className="flex h-full flex-col bg-panel">
      <div className="relative p-3">
        <Search className="pointer-events-none absolute top-5.5 left-5.5 size-4 text-mute" />
        <input className="field h-9 w-full pl-8" type="search" placeholder="Search parts" aria-label="Search parts" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {[...new Set(found.map((p) => p.category))].map((c) => (
          <section key={c} className="mb-4">
            <h2 className="mb-1.5 text-xs font-medium text-mute">{c}</h2>
            <div className="grid gap-1">{found.filter((p) => p.category === c).map((p) => <Item key={p.type} def={p} add={add} blocked={p.category === "Boards" && hasBoard} />)}</div>
          </section>
        ))}
        {!found.length && <p className="text-sm text-mute">No part matches "{query}".</p>}
      </div>
    </div>
  );
}
function Item({ def, add, blocked }: { def: PartDefinition; add(type: string): void; blocked: boolean }) {
  const b = def.box, pad = 4;
  return (
    <button draggable={!blocked} disabled={blocked} title={blocked ? "A project uses one board at a time" : def.summary} onClick={() => add(def.type)}
      onDragStart={(e) => { e.dataTransfer.setData(PART_MIME, def.type); e.dataTransfer.effectAllowed = "copy"; }}
      className="flex items-center gap-3 rounded-md p-2 text-left text-sm hover:bg-raised">
      <svg viewBox={`${b.x * U - pad} ${b.y * U - pad} ${b.w * U + pad * 2} ${b.h * U + pad * 2}`} className="h-9 w-12 shrink-0" aria-hidden>
        <PartArt lite part={{ id: "", type: def.type, x: 0, y: 0, rotation: 0, props: def.defaults }} />
      </svg>
      {def.name}
    </button>
  );
}
