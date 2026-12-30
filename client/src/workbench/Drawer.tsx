import { FileUp, Info, Search } from "lucide-react";
import { KINDS, OWN, type OwnKind } from "../bench3d/shapes/kinds";
import { useState } from "react";
import { priceOf, range } from "../parts/catalog";
import { findParts } from "../parts/registry";
import type { PartDefinition } from "../parts/types";
import { carry, SHAPE_MIME } from "./carry";
import { PART_MIME } from "./Workbench";
import { PartPicture } from "./PartPicture";

/** What the list can do with shapes. `first` puts them on top, where the 3D view wants them. */
export interface ShapeTools { first: boolean; add(kind: OwnKind): void; importModel(): void }
export function Drawer({ add, explain, board, shapes }: { /** Missing where 3D can't be shown. */ shapes: ShapeTools | null; add(type: string): void; explain(type: string): void; /** The type on the bench. */ board: string | null }) {
  const [query, setQuery] = useState("");
  const found = findParts(query);
  const q = query.trim().toLowerCase(), kinds = shapes ? OWN.filter((k) => !q || `${KINDS[k].name} ${KINDS[k].about} shape`.toLowerCase().includes(q)) : [], imports = !!shapes && (!q || "import a model stl obj shape".includes(q));
  const list = shapes && (kinds.length > 0 || imports) && (
    <section className="mb-4">
      <h2 className="mb-1.5 text-xs font-medium text-mute">Shapes</h2>
      <div className="grid gap-1">
        {kinds.map((k) => (
          <button key={k} draggable={shapes.first} title={KINDS[k].about} onClick={() => shapes.add(k)} onDragStart={(e) => { e.dataTransfer.setData(SHAPE_MIME, k); e.dataTransfer.effectAllowed = "copy"; carry.shape = k; }} onDragEnd={() => { carry.shape = null; }}
            className="flex items-center gap-3 rounded-md p-2 text-left text-sm hover:bg-raised @max-[215px]:gap-2 @max-[215px]:px-1"><ShapeIcon kind={k} />{KINDS[k].name}</button>
        ))}
        {imports && <button title="Bring in an STL or OBJ file" onClick={shapes.importModel} className="flex items-center gap-3 rounded-md p-2 text-left text-sm hover:bg-raised @max-[215px]:gap-2 @max-[215px]:px-1"><span className="grid h-9 w-12 shrink-0 place-items-center text-mute @max-[215px]:w-9"><FileUp className="size-5" /></span><span>Import a model<span className="block text-xs text-mute">.stl or .obj</span></span></button>}
      </div>
    </section>
  );
  return (
    <div className="@container flex h-full flex-col bg-panel">
      <div className="relative p-3">
        <Search className="pointer-events-none absolute top-5.5 left-5.5 size-4 text-mute" />
        <input className="field h-9 w-full pl-8" type="search" placeholder="Search parts" aria-label="Search parts" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {shapes?.first && list}
        {[...new Set(found.map((p) => p.category))].map((c) => (
          <section key={c} className="mb-4">
            <h2 className="mb-1.5 text-xs font-medium text-mute">{c}</h2>
            <div className="grid gap-1">{found.filter((p) => p.category === c).map((p) => <Item key={p.type} def={p} add={add} explain={explain} swap={p.category === "Boards" && !!board && board !== p.type} blocked={p.type === board} />)}</div>
          </section>
        ))}
        {!shapes?.first && list}
        {!found.length && !list && <p className="text-sm text-mute">No part matches "{query}".</p>}
      </div>
    </div>
  );
}
const ART: Record<OwnKind, React.ReactNode> = {
  plate: <path d="M4 20L20 11L44 17L28 27ZM4 20V23L28 30V27M28 30L44 20V17" />, box: <path d="M8 13L24 7L40 13L24 19ZM8 13V26L24 32V19M24 32L40 26V13M13 13L24 9L35 13L24 17Z" />, block: <path d="M10 13L24 7L38 13L24 19ZM10 13V25L24 31V19M24 31L38 25V13" />,
  cylinder: <path d="M14 11A10 4 0 0 1 34 11A10 4 0 0 1 14 11V26A10 4 0 0 0 34 26V11" />, wheel: <path d="M11 18A13 13 0 0 1 37 18A13 13 0 0 1 11 18M21 18A3 3 0 0 1 27 18A3 3 0 0 1 21 18" />, arm: <path d="M11 12H37A6 6 0 0 1 37 24H11A6 6 0 0 1 11 12M9 18A2 2 0 0 1 13 18A2 2 0 0 1 9 18M35 18A2 2 0 0 1 39 18A2 2 0 0 1 35 18" />,
};
const ShapeIcon = ({ kind }: { kind: OwnKind }) => <svg aria-hidden viewBox="0 0 48 36" className="h-9 w-12 shrink-0 fill-[#8fa3b5]/20 stroke-[#8fa3b5] @max-[215px]:w-9" strokeWidth="1.5" strokeLinejoin="round">{ART[kind]}</svg>;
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
