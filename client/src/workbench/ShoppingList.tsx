import type { ProjectDoc } from "@protolab/shared";
import { Download } from "lucide-react";
import { useMemo } from "react";
import { download, fileName } from "../lib/files";
import { shoppingList, toCsv } from "../lib/shopping";
import { CHECKED, JUMPERS, range } from "../parts/catalog";
import { PartPicture } from "./PartPicture";

/** What everything on the bench would cost to buy. */
export function ShoppingList({ doc, name }: { doc: ProjectDoc; name: string }) {
  const list = useMemo(() => shoppingList({ parts: doc.parts }), [doc.parts]);
  if (!list.lines.length) return <p className="p-4 text-sm text-mute">Put parts on the bench, and this shows what they would cost to buy.</p>;
  const guess = list.lines.some((l) => l.estimated);
  return (
    <div data-testid="shopping-list" className="flex h-full flex-col text-sm">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls, so the keyboard has to reach it */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3" tabIndex={0} role="region" aria-label="Parts to buy">
        <table className="w-full">
          <thead className="sticky top-0 bg-panel text-xs text-mute">
            <tr><th scope="col" className="py-2 pr-2 text-left font-medium">Part</th><th scope="col" className="px-2 text-right font-medium">Each</th><th scope="col" className="pl-2 text-right font-medium">Subtotal</th></tr>
          </thead>
          <tbody>
            {list.lines.map((l) => (
              <tr key={l.key} className="border-t border-line">
                <th scope="row" className="py-2 pr-2 text-left font-normal">
                  <span className="flex items-center gap-2.5">
                    <PartPicture type={l.type} className="h-7 w-9 shrink-0" />
                    <span><span className="font-mono text-mute">{l.count}x</span> {l.name}{l.packs && <span className="block text-xs text-mute">Usually sold in packs</span>}</span>
                  </span>
                </th>
                <td className="px-2 text-right font-mono text-xs whitespace-nowrap text-mute">{range(l.each)}{l.estimated && "*"}</td>
                <td className="pl-2 text-right font-mono text-xs whitespace-nowrap">{range(l.sum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line py-2 text-xs text-mute">You'll also need jumper wires, about {range(JUMPERS)} a pack. They aren't in the total.</p>
        <p className="pb-3 text-xs text-mute">US prices, checked {CHECKED}, before tax and shipping. The low end is a generic part or a share of a pack. The high end is from a well-known shop.{guess && " * A rough guess."}</p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-3 py-2">
        <p>Estimated total <strong data-testid="shopping-total" className="ml-1 font-mono font-semibold whitespace-nowrap">{range(list.total)}</strong></p>
        <button className="btn btn-quiet h-8" title="Download the list as a spreadsheet" onClick={() => download(fileName(`${name} parts`, "csv"), toCsv(list))}><Download className="size-3.5" />Export CSV</button>
      </div>
    </div>
  );
}
