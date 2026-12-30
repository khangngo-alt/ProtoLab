import type { OwnKind } from "../bench3d/shapes/kinds";

/** What a dragged shape is, for the browser. */
export const SHAPE_MIME = "application/x-protolab-shape";
/** The part being dragged out of the list. Browsers hide what a drag holds until it's let go, and the 3D view wants to show where it will land. */
export const carry: { type: string | null; shape: OwnKind | null } = { type: null, shape: null };
