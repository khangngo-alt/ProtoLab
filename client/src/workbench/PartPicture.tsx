import { defOf } from "../parts/registry";
import { PartArt, U } from "./Scene";

/** A part on its own, as it looks on the bench. */
export function PartPicture({ type, className }: { type: string; className: string }) {
  const { box: b, defaults } = defOf(type), pad = 4;
  return (
    <svg viewBox={`${b.x * U - pad} ${b.y * U - pad} ${b.w * U + pad * 2} ${b.h * U + pad * 2}`} className={className} aria-hidden>
      <PartArt lite part={{ id: "", type, x: 0, y: 0, rotation: 0, props: defaults }} />
    </svg>
  );
}
