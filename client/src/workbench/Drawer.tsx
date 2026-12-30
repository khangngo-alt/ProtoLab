import { Info, Search } from "lucide-react";
import { useState } from "react";
import { priceOf, range } from "../parts/catalog";
import { findParts } from "../parts/registry";
import type { PartDefinition } from "../parts/types";
import { carry } from "./carry";
import { PART_MIME } from "./Workbench";
import { PartPicture } from "./PartPicture";

export function Drawer({ add, explain, board }: { add(type: string): void; explain(type: string): void; /** The type on the bench. */ board: string | null }) {
  const [query, setQuery] = useState("");
  const found = findParts(query);
  return (
    <div className="@container flex h-full flex-col bg-panel">
      <div className="relative p-3">
        <Search className="pointer-events-none absolute top-5.5 left-5.5 size-4 text-mute" />
        <input className="field h-9 w-full pl-8" type="search" placeholder="Search parts" aria-label="Search parts" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {[...new Set(found.map((p) => p.category))].map((c) => (
          <section key={c} className="mb-4">
            <h2 className="mb-1.5 text-xs font-medium text-mute">{c}</h2>
            <div className="grid gap-1">{found.filter((p) => p.category === c).map((p) => <Item key={p.type} def={p} add={add} explain={explain} swap={p.category === "Boards" && !!board && board !== p.type} blocked={p.type === board} />)}</div>
          </section>
        ))}
        {!found.length && <p className="text-sm text-mute">No part matches "{query}".</p>}
      </div>
    </div>
  );
}
function Item({ def, add, explain, swap, blocked }: { def: PartDefinition; add(type: string): void; explain(type: string): void; swap: boolean; blocked: boolean }) {
  const price = range(priceOf(def.type, def.defaults));
  return (
    <div className="flex items-center rounded-md hover:bg-raised">
      <button draggable={!blocked} disabled={blocked} title={blocked ? "This board is already on the bench. A project uses one at a time." : swap ? `Swap your board for this one. ${def.summary}` : `${def.summary} About ${price} to buy.`} onClick={() => add(def.type)}
        onDragStart={(e) => { e.dataTransfer.setData(PART_MIME, def.type); e.dataTransfer.effectAllowed = "copy"; carry.type = def.type; }} onDragEnd={() => { carry.type = null; }}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-2 text-left @max-[215px]:gap-2 @max-[215px]:px-1 text-sm">
        <PartPicture type={def.type} className="h-9 w-12 shrink-0 @max-[215px]:w-9" />
        <span>{def.name}<span aria-hidden className="block text-xs text-mute">{swap && <>Swap to this<br /></>}{price}</span></span>
      </button>
      <button className="grid size-8 shrink-0 place-items-center rounded-md text-mute hover:text-ink" title="What is this, and how do I wire it?" aria-label={`Explain ${def.name}`} onClick={() => explain(def.type)}><Info className="size-4" /></button>
    </div>
  );
}
