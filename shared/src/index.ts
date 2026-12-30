import { z } from "zod";

/** Workbench unit: 1 = 0.1 inch, the breadboard hole pitch. */
const coord = z.number().finite().min(-10_000).max(10_000);
const id = z.string().min(1).max(64);

export const PinRefSchema = z.object({ part: id, pin: z.string().min(1).max(32) });

export const PartSchema = z.object({
  id,
  type: z.string().min(1).max(64),
  x: coord,
  y: coord,
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  props: z.record(z.string().max(64), z.union([z.string().max(200), z.number(), z.boolean()])),
});

export const WireSchema = z.object({
  id,
  from: PinRefSchema,
  to: PinRefSchema,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  bends: z.array(z.object({ x: coord, y: coord })).max(50),
});

/** Where a part's symbol stands in the schematic, in units of its grid. */
export const PlaceSchema = z.object({ x: coord, y: coord, turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]) });
export type Place = z.infer<typeof PlaceSchema>;

const mm = z.number().finite().min(-50_000).max(50_000), long = z.number().finite().positive().max(2000);
export const SHAPE_KINDS = ["plate", "block", "cylinder", "wheel", "arm", "box", "model"] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];
export const SIDES = ["bottom", "top", "front", "back", "left", "right"] as const;
export type Side = (typeof SIDES)[number];
/** A hole straight through one side. `x` and `y` are its middle, from the middle of that side. In the walls of a box, `y` is the height above the box's bottom. */
export const HoleSchema = z.object({ id, on: z.enum(SIDES), round: z.boolean(), x: mm, y: mm, w: long, h: long });
export type Hole = z.infer<typeof HoleSchema>;
/** Something that isn't electronics, such as a plate or a project box. Everything here is in millimetres. `x` and `z` are its middle on the table. */
export const ShapeSchema = z.object({
  id, kind: z.enum(SHAPE_KINDS), name: z.string().max(60).optional(), x: mm, z: mm, /** How far above the table. */ up: z.number().finite().min(0).max(2000),
  spin: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), /** The side it lies on. */ down: z.enum(SIDES),
  w: long, d: long, h: long, /** How thick the walls of a box are. */ wall: long.optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i), holes: z.array(HoleSchema).max(60),
  lid: z.enum(["on", "hidden", "none"]).optional(),
  /** Whether parts above it stand on it. An imported model says how high above its lowest point. */
  holds: z.boolean().optional(), holdAt: z.number().finite().min(0).max(2000).optional(),
  /** The motor whose shaft it's on, and the hole the shaft goes through, or else its middle. Where it is follows from that, and `spin` turns it on the shaft. */
  mount: z.object({ part: id, hole: id.optional() }).optional(),
  /** Parts and shapes fixed to it, which move with it. */
  carries: z.array(id).max(600).optional(),
  /** An imported model: its corners as 16-bit steps across its size, and its triangles, both in base64. */
  mesh: z.object({ points: z.string().max(400_000), faces: z.string().max(400_000) }).optional(),
});
export type Shape = z.infer<typeof ShapeSchema>;
export const MAX_SHAPES = 100;

export const CodeFileSchema = z.object({
  name: z.string().min(1).max(80),
  language: z.enum(["cpp", "python"]),
  content: z.string().max(200_000),
});

export const ProjectDocSchema = z.object({
  version: z.literal(1),
  parts: z.array(PartSchema).max(500),
  wires: z.array(WireSchema).max(2000),
  files: z.array(CodeFileSchema).min(1).max(20),
  /** Symbols of the schematic that have a place, by part. Without any, the diagram arranges itself. */
  schematic: z.record(id, PlaceSchema).optional(),
  /** Plates, boxes and other things around the circuit. Only the 3D view changes them. */
  shapes: z.array(ShapeSchema).max(MAX_SHAPES).optional(),
  /** Set when the project is a Guided Lab: which one, the steps that hold now, and whether it was ever finished. */
  lab: z.object({ id: z.string().min(1).max(40), done: z.array(z.string().max(40)).max(40), finished: z.boolean().optional() }).optional(),
});

/** How far someone got in one Guided Lab. `project` is the one they last worked in. */
export const LabProgressSchema = z.object({ project: id, done: z.number().int().min(0).max(40), total: z.number().int().min(1).max(40), finished: z.boolean() });
export type LabProgress = z.infer<typeof LabProgressSchema>;
export const LabIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

export type PinRef = z.infer<typeof PinRefSchema>;
export type Part = z.infer<typeof PartSchema>;
export type Wire = z.infer<typeof WireSchema>;
export type CodeFile = z.infer<typeof CodeFileSchema>;
export type ProjectDoc = z.infer<typeof ProjectDocSchema>;

export const CredentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(254)),
  // bcrypt only reads the first 72 bytes, so longer passwords would be silently truncated.
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .refine((p) => new TextEncoder().encode(p).length <= 72, "Use at most 72 characters"),
});

export const ProjectNameSchema = z.string().trim().min(1, "Give the project a name").max(80);
export const CreateProjectSchema = z.object({ name: ProjectNameSchema, doc: ProjectDocSchema });
export const UpdateProjectSchema = z
  .object({ revision: z.number().int().nonnegative(), name: ProjectNameSchema.optional(), doc: ProjectDocSchema.optional() })
  .refine((v) => v.name !== undefined || v.doc !== undefined, "Nothing to update");

export interface User { id: string; email: string }
/** The layout without the code: enough to draw a picture of the circuit. */
export type Preview = Pick<ProjectDoc, "parts" | "wires">;
export interface ProjectSummary { id: string; name: string; board: string | null; revision: number; updatedAt: string; preview: Preview }
export const CreateCheckpointSchema = z.object({ name: z.string().trim().min(1, "Give the checkpoint a name").max(80), doc: ProjectDocSchema });
export interface Checkpoint { id: string; name: string; createdAt: string }
export const MAX_CHECKPOINTS = 20;
export interface Project extends ProjectSummary { doc: ProjectDoc }

export const BOARD_TYPES = ["arduino-uno", "arduino-nano", "raspberry-pi-pico", "esp32-devkit", "raspberry-pi-4"] as const;
export const boardOf = (doc: ProjectDoc): string | null =>
  doc.parts.find((p) => (BOARD_TYPES as readonly string[]).includes(p.type))?.type ?? null;
