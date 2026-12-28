import type { Preview as Layout, ProjectDoc } from "@protolab/shared";
import { memo } from "react";
import { buildNetlist } from "../circuit/netlist";
import { bounds, Scene, U } from "../workbench/Scene";

/** Picture of a circuit, drawn from the saved layout so it always matches the project. */
export const Preview = memo(function Preview({ layout }: { layout: Layout }) {
  if (!layout.parts.length) return <p className="grid h-full place-items-center text-sm text-mute">Empty bench</p>;
  const doc: ProjectDoc = { version: 1, files: [{ name: "sketch.ino", language: "cpp", content: "" }], ...layout };
  const b = bounds(doc), pad = 3;
  return (
    <svg aria-hidden className="size-full" viewBox={`${(b.x - pad) * U} ${(b.y - pad) * U} ${(b.w + pad * 2) * U} ${(b.h + pad * 2) * U}`}>
      <Scene lite doc={doc} net={buildNetlist(doc)} />
    </svg>
  );
});
