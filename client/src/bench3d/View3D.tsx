import type { Part, PinRef, ProjectDoc, Shape } from "@protolab/shared";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Gauge, List, Maximize, Minus, Plus, Redo2, Undo2, Volume2, VolumeX } from "lucide-react";
import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from "react";
import { CanvasTexture, PerspectiveCamera, RepeatWrapping, SRGBColorSpace, Spherical, Vector3, type DirectionalLight } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildNetlist, type Netlist, type PlacedPin } from "../circuit/netlist";
import { boardPart, defOf } from "../parts/registry";
import type { Interaction } from "../parts/types";
import type { Snapshot } from "../runtime/simulation";
import { useSim } from "../runtime/useSim";
import { turnOf } from "../parts/potentiometer";
import { sideOf } from "../parts/slideSwitch";
import { useSound } from "../runtime/sound";
import { carry, SHAPE_MIME } from "../workbench/carry";
import { addPart, addShape, addWire, editShape, editWire, movePart, moveWireEnd, removeItems, rotatePart, setProp, type WireEnd } from "../workbench/edit";
import { Inspector, PressField, RangeField, RemoteKeys } from "../workbench/Inspector";
import { Meter, PROBE_COLOR, type Probe, type Probes } from "../workbench/Meter";
import { differences, type Marks } from "../workbench/Scene";
import { useProject } from "../workbench/useProject";
import { WireList } from "../workbench/WireList";
import { PART_MIME } from "../workbench/Workbench";
import { bendSpots, withBend } from "./bends";
import { Cable } from "./Cable";
import { cameraFor, FOV, room, VIEWS, type Room } from "./camera";
import { around, useFace, type Region } from "./face";
import { Bends, Hands, isBig, Lift, PinMarks, ProbeTip, Ring, type Look, type Under } from "./Hands";
import { landing, onPlane, onUpright, passes, pinOnRay, tipsOf, turnFrom, type Ray } from "./pick";
import { LAMPS, lamps, turnedBy, yaw } from "./live";
import { BOARD_TOP, extent, footing, modelOf, tipOf, wireLine, type V3 } from "./models";
import { Moving, TILTS } from "./Moving";
import { canRaise, changeShape, layDown, mountOn, moveShape, raise, riders, stepOf, turnShape } from "./shapes/chassis";
import { misfits } from "./shapes/fit";
import { freeShafts, goesOn, holeSpots, settled, shaftOf } from "./shapes/mount";
import { isOwnKind, makeShape, MM } from "./shapes/kinds";
import { boundsOf } from "./shapes/panels";
import { Clashes, Outline3D, Shape3D, Turning } from "./shapes/Shape3D";
import { ShapePanel } from "./shapes/ShapePanel";
import { Body } from "./Shapes";
import { choppy, ENOUGH } from "./pace";
import { reducedMotion } from "./support";
import { Smoke, Sparks } from "./Trouble3D";
import { troubles } from "./trouble";

const PRESSED = new Set(["pushbutton", "touch-pad"]);
/** What the toolbar and the keyboard can ask of the camera. */
interface Eye { look(view: keyof typeof VIEWS): void; fit(): void; zoom(by: number): void; turn(x: number, y: number): void; /** Stops the pointer from turning the view. */ hold(on: boolean): void; /** Stops it from following the project around by itself. */ stay(): void; /** Brings everything back into view, if it had been left alone. */ show(): void }

/** Drag to turn, scroll to zoom, right-drag to move along. Until it's touched, the camera keeps everything in view by itself. */
function Rig({ space, eye, say, slow }: { space: Room; eye: RefObject<Eye | null>; say(at: string): void; /** Called when turning the view is choppy. */ slow(): void }) {
  const { camera, gl, size, invalidate } = useThree(), controls = useRef<OrbitControls | null>(null), auto = useRef<Readonly<V3> | null>(VIEWS.corner), latest = useRef({ space, say, slow, aspect: 1 });
  latest.current = { space, say, slow, aspect: size.width / Math.max(1, size.height) };
  const go = useCallback((from: Readonly<V3>) => {
    const c = controls.current; if (!c) return;
    const to = cameraFor(from, latest.current.space, latest.current.aspect); auto.current = from;
    // Whatever turn it was still gliding through ends here.
    const glide = c.enableDamping; c.enableDamping = false; c.update(); c.enableDamping = glide;
    camera.position.set(...to.position); c.target.set(...to.target); c.update(); invalidate(); latest.current.say(camera.position.toArray().map((n) => n.toFixed(1)).join());
  }, [camera, invalidate]);
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement); controls.current = c;
    c.maxPolarAngle = Math.PI / 2 - 0.02; c.minDistance = 6; c.maxDistance = 900; c.enableDamping = !reducedMotion(); c.dampingFactor = 0.14; c.zoomSpeed = 1.2;
    const moved = () => { latest.current.say(camera.position.toArray().map((n) => n.toFixed(1)).join()); invalidate(); }, touched = () => { auto.current = null; gaps = []; last = 0; cancelAnimationFrame(timing); timing = requestAnimationFrame(time); }, still = () => cancelAnimationFrame(timing);
    let gaps: number[] = [], last = 0, timing = 0;
    const time = (t: number) => { if (last) gaps.push(t - last); last = t; if (gaps.length >= ENOUGH) { if (choppy(gaps)) { latest.current.slow(); return; } gaps = []; } invalidate(); timing = requestAnimationFrame(time); };
    c.addEventListener("change", moved); c.addEventListener("start", touched); c.addEventListener("end", still);
    const swing = (f: (s: Spherical) => void) => { auto.current = null; const s = new Spherical().setFromVector3(camera.position.clone().sub(c.target)); f(s); s.phi = Math.min(c.maxPolarAngle, Math.max(0.001, s.phi)); s.radius = Math.min(c.maxDistance, Math.max(c.minDistance, s.radius)); camera.position.setFromSpherical(s).add(c.target); c.update(); invalidate(); };
    eye.current = {
      look: (view) => go(VIEWS[view]), fit: () => go(camera.position.clone().sub(c.target).normalize().toArray()),
      zoom: (by) => swing((s) => { s.radius /= by; }), turn: (x, y) => swing((s) => { s.theta += x; s.phi += y; }), hold: (on) => { c.enabled = !on; }, stay: () => { auto.current = null; }, show: () => { if (!auto.current) go(camera.position.clone().sub(c.target).normalize().toArray()); },
    };
    go(VIEWS.corner);
    return () => { still(); c.dispose(); controls.current = null; eye.current = null; };
  }, [camera, gl, go, invalidate, eye]);
  useEffect(() => { if (auto.current) go(auto.current); }, [space, size.width, size.height, go]);
  useFrame(() => { controls.current?.update(); });
  return null;
}

/** The mat everything lies on, with a dot every half inch. */
const Mat = memo(function Mat({ space }: { space: Room }) {
  const pad = 9, w = Math.ceil((space.max[0] - space.min[0] + pad * 2) / 5) * 5, h = Math.ceil((space.max[2] - space.min[2] + pad * 2) / 5) * 5;
  const dots = useMemo(() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!; g.fillStyle = "#2c3640"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#48545f"; g.beginPath(); g.arc(64, 64, 4.5, 0, Math.PI * 2); g.fill();
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(w / 5, h / 5); t.anisotropy = 8; return t;
  }, [w, h]);
  useEffect(() => () => dots.dispose(), [dots]);
  const x = (space.min[0] + space.max[0]) / 2, z = (space.min[2] + space.max[2]) / 2;
  return <><mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[x, -0.02, z]}><planeGeometry args={[w, h]} /><meshStandardMaterial map={dots} roughness={0.95} /></mesh><mesh position={[x, -0.35, z]}><boxGeometry args={[w, 0.6, h]} /><meshStandardMaterial color="#222a32" /></mesh></>;
});

/** The room's light. The shadows are drawn only as far as the project reaches, which keeps them sharp. */
function Sun({ space, shadows }: { space: Room; shadows: boolean }) {
  const light = useRef<DirectionalLight>(null), [x, z] = [0, 2].map((i) => (space.min[i] + space.max[i]) / 2), r = Math.hypot(space.max[0] - space.min[0], space.max[2] - space.min[2]) / 2 + 12;
  useEffect(() => { const l = light.current!; l.target.position.set(x, 0, z); l.target.updateMatrixWorld(); Object.assign(l.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 6 }); l.shadow.camera.updateProjectionMatrix(); }, [x, z, r]);
  return <><hemisphereLight args={["#ffffff", "#4a5560", 1.45]} /><directionalLight ref={light} castShadow={shadows} position={[x - r * 0.7, r * 2, z + r * 0.8]} intensity={1.75} shadow-mapSize={[2048, 2048]} shadow-normalBias={0.12} shadow-bias={-0.0004} /></>;
}

/** A frame on the table around a part that the TA is talking about. */
function Frame({ part, foot, color }: { part: Part; foot: number; color: string }) {
  const e = useMemo(() => extent(modelOf(part)), [part]), pad = 0.6, t = 0.28, [x0, x1, z0, z1] = [e.min[0] - pad, e.max[0] + pad, e.min[2] - pad, e.max[2] + pad], y = 0.12, paint = <meshBasicMaterial color={color} toneMapped={false} />;
  return <group position={[part.x, foot, part.y]} rotation={[0, yaw(part), 0]}>{[[(x0 + x1) / 2, z0, x1 - x0 + t, t], [(x0 + x1) / 2, z1, x1 - x0 + t, t], [x0, (z0 + z1) / 2, t, z1 - z0], [x1, (z0 + z1) / 2, t, z1 - z0]].map(([x, z, w, h], i) => <mesh key={i} position={[x, y, z]}><boxGeometry args={[w, 0.16, h]} />{paint}</mesh>)}</group>;
}

interface PartProps { part: Part; foot: number; snap: Snapshot | null; running: boolean; act?: Interaction; pressed: boolean; ready(id: string): void; /** Part of a suggestion, so the pointer looks past it. */ ghost?: boolean; /** Something is on its shaft. */ taken?: boolean }
const Part3D = memo(function Part3D({ part, foot, snap, running, act, pressed, ready, ghost, taken }: PartProps) {
  const all = useMemo<Region | null>(() => { const s = part.type === "mpu6050" ? [TILTS] : modelOf(part).slabs; return s.length ? around(s.map((b) => b.region)) : null; }, [part]);
  const done = useCallback(() => ready(part.id), [ready, part.id]), texture = useFace(part, all, snap, running, done);
  useEffect(() => { if (!all) done(); }, [all, done]);
  return (
    <group position={[part.x, foot, part.y]} rotation={[0, yaw(part), 0]} dispose={null} userData={ghost ? {} : { part: part.id }}>
      <Body part={part} all={all} texture={texture} />
      <Moving taken={taken} part={part} snap={snap} act={act} all={all} texture={texture} pressed={pressed} />
    </group>
  );
});

const point = (part: Part, foot: number, x: number, y: number, z: number): V3 => new Vector3(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), yaw(part)).add(new Vector3(part.x, foot, part.y)).toArray();
/** The middle of a part, just above its top. */
const above = (part: Part, foot: number): V3 => { const e = extent(modelOf(part)); return point(part, foot, (e.min[0] + e.max[0]) / 2, part.type === "led" || part.type === "rgb-led" ? 3 : e.max[1], (e.min[2] + e.max[2]) / 2); };

/** Always the same number of lights, because changing how many there are makes the graphics card start over. */
function Lamps({ doc, foot, snap }: { doc: ProjectDoc; foot: Map<string, number>; snap: Snapshot | null }) {
  const on = lamps(doc, snap);
  return <>{Array.from({ length: LAMPS }, (_, i) => { const l = on[i], p = l && doc.parts.find((x) => x.id === l.id)!; return <pointLight key={i} position={p ? above(p, foot.get(p.id)!) : [0, 0, 0]} color={l?.color ?? "#ffffff"} intensity={l ? l.level * 42 : 0} distance={26} decay={1.8} />; })}</>;
}

/** Tells the page where each button is on the screen, so that its keyboard version can be found there. */
function Track({ at, tell }: { at: { id: string; p: V3 }[]; tell(id: string, x: number, y: number): void }) {
  const { camera, size } = useThree(), v = useMemo(() => new Vector3(), []);
  useFrame(() => { for (const { id, p } of at) { v.set(...p).project(camera); tell(id, ((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height); } });
  return null;
}

class Guard extends Component<{ fail(): void; children: ReactNode }, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError = () => ({ broke: true });
  componentDidCatch() { this.props.fail(); }
  render() { return this.state.broke ? null : this.props.children; }
}

/** What a drag is doing. The camera has the pointer unless one of these does. */
/** Where a shape goes when it's let go beside a motor. */
interface Snap { motor: string; at: V3; hole?: string }
type Drag = { sx: number; sy: number; moved: boolean; under: Under; aim: PlacedPin | null } & (
  | { kind: "click" | "press" }
  | { kind: "part"; id: string; /** The height it is held at, and where on it. */ y: number; from: V3; x0: number; y0: number }
  | { kind: "shape"; id: string; /** Still on its motor. */ on: boolean; y: number; from: V3; x0: number; z0: number; snap?: Snap | null }
  | { kind: "lift"; id: string; up0: number; x: number; z: number; y0: number | null }
  | { kind: "turn"; id: string; turn: number }
  | { kind: "bend"; wire: string; index: number; fresh: boolean; y: number }
  | { kind: "end"; at: WireEnd });
/** Pixels of movement that turn a click into a drag. */
const SLOP = 4, /** How far a shape is pulled before it comes off its motor. */ PULL = 24;
const LIVE = new Set(["range", "press"]);

/** A suggestion from the Lab TA: what it adds in green, and what it takes out in red. */
function Suggestion({ doc, next }: { doc: ProjectDoc; next: ProjectDoc }) {
  const { foot, parts, wires, gone, spots } = useMemo(() => {
    const d = differences(doc, next), old = buildNetlist(doc), foot = footing(next), was = footing(doc);
    const line = (n: Netlist, f: Map<string, number>, all: ProjectDoc, w: ProjectDoc["wires"][number]) => wireLine(tipOf(all, f, n.pin(w.from.part, w.from.pin)!), tipOf(all, f, n.pin(w.to.part, w.to.pin)!), w.bends);
    return { foot, parts: d.parts, wires: d.wires.map((w) => ({ id: w.id, line: line(d.net, foot, next, w) })), gone: d.gone.map((w) => ({ id: w.id, line: line(old, was, doc, w) })), spots: d.spots.map((p) => tipOf(next, foot, p)) };
  }, [doc, next]);
  return (
    <>
      {parts.map((p) => <group key={p.id}><Part3D ghost part={p} foot={foot.get(p.id)!} snap={null} running={false} pressed={false} ready={nothing} /><Frame part={p} foot={foot.get(p.id)!} color="#3dd68c" /></group>)}
      {wires.map((w) => <Cable key={w.id} line={w.line} color="#3dd68c" live mark={null} />)}{gone.map((w) => <Cable key={w.id} line={w.line} color="#ff6b6b" live={false} mark="fault" />)}
      {spots.map((at, i) => <Ring key={i} at={at} color="#3dd68c" />)}
    </>
  );
}
const nothing = () => {};

/** The project in 3D. It shows and changes the same project as the bench, and runs it the same way. */
export default function View3D({ importModel, full, net, fault, hint, fail, swap, explain, ghost: shown, marked }: { /** The project as a suggestion would leave it. */ ghost: ProjectDoc | null; /** The pin picked in the Signals tab. */ marked: string | null; /** Reads a model that was dropped here. */ importModel(file: File): void; /** Whether another shape would be too many. It says so. */ full(): boolean; net: Netlist; fault: Marks; hint: Marks; fail(): void; /** Puts another board in place of the one on the bench. */ swap(type: string): void; explain(type: string): void }) {
  const { doc: maybe, selected, select, edit, checkpoint, undo, redo, past, future } = useProject(), doc = maybe!;
  const { status, snapshot, act, interact } = useSim(), running = status === "running", { muted, toggle: toggleMute } = useSound();
  const box = useRef<HTMLDivElement>(null), eye = useRef<Eye | null>(null), look = useRef<Look | null>(null), drag = useRef<Drag | null>(null);
  const [held, setHeld] = useState<string | null>(null), [ready, setReady] = useState<Set<string>>(new Set()), [plain, setPlain] = useState(false), slow = useCallback(() => setPlain(true), []);
  const [from, setFrom] = useState<PinRef | null>(null), [loose, setLoose] = useState<WireEnd | null>(null), [tip, setTip] = useState<V3 | null>(null), [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<{ pin: PlacedPin | null; on: "grab" | "pointer" | "turn" | "ns-resize" | null; x: number; y: number }>({ pin: null, on: null, x: 0, y: 0 });
  const [snap, setSnap] = useState<Snap | null>(null), [height, setHeight] = useState<number | null>(null);
  const [list, setList] = useState(false), listButton = useRef<HTMLButtonElement>(null), [ghost, setGhost] = useState<{ type: string; x: number; y: number } | null>(null);
  const [meter, setMeter] = useState(false), [probes, setProbes] = useState<Probes>({ red: null, black: null }), [placing, setPlacing] = useState<Probe | null>(null);
  const toggleMeter = () => { setMeter(!meter); setFrom(null); setPlacing(meter ? null : probes.red ? null : "red"); };
  const isReady = useCallback((id: string) => setReady((s) => (s.has(id) ? s : new Set(s).add(id))), []);
  // Typing code and running it can't change where things are.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { foot, fresh, lines, spots, tips, chips } = useMemo(() => {
    const foot = footing(doc), lines = doc.wires.flatMap((w) => { const a = net.pin(w.from.part, w.from.pin), b = net.pin(w.to.part, w.to.pin); return a && b ? [{ wire: w, net: a.net, line: wireLine(tipOf(doc, foot, a), tipOf(doc, foot, b), w.bends) }] : []; });
    const spots = doc.parts.filter((p) => PRESSED.has(p.type)).map((p) => ({ id: p.id, p: p.type === "pushbutton" ? point(p, foot.get(p.id)!, 1, 1.9, 1.5) : point(p, foot.get(p.id)!, 0, 0.6, -2.6) }));
    const chips = doc.parts.filter((p) => defOf(p.type).fields.some((f) => f.live && LIVE.has(f.kind))).map((p) => ({ id: p.id, p: above(p, foot.get(p.id)!) }));
    return { foot, fresh: room(doc), lines, spots, chips, tips: tipsOf(doc, net, foot) };
  }, [doc.parts, doc.wires, doc.shapes, net]);
  const shapes = settled(doc), taken = new Set(shapes.flatMap((s) => s.mount?.part ?? [])), wrong = useMemo(() => misfits(doc), [doc.parts, doc.shapes]); // eslint-disable-line react-hooks/exhaustive-deps
  // The table and the light keep still while something is being moved.
  const lastSpace = useRef(fresh); if (!busy) lastSpace.current = fresh; const space = lastSpace.current;
  const board = boardPart(doc), liveNets = new Set<number>();
  if (running && snapshot && board) for (const [name, s] of Object.entries(snapshot.pins)) if (s.mode === "output" && s.level && net.pin(board.id, name)) liveNets.add(net.netOf(board.id, name));
  const { smoke, sparks } = troubles(doc, snapshot);

  // A part added from the list can land outside a view that was moved by hand.
  const known = useRef(new Set([...doc.parts, ...(doc.shapes ?? [])].map((p) => p.id))), dropped = useRef(false);
  useEffect(() => { const all = [...doc.parts, ...(doc.shapes ?? [])], made = all.some((p) => !known.current.has(p.id) && p.id === selected); known.current = new Set(all.map((p) => p.id)); if (made && !dropped.current) eye.current?.show(); dropped.current = false; }, [doc.parts, doc.shapes, selected]);

  const press = useCallback((id: string) => { eye.current?.hold(true); setHeld(id); interact(id, { pressed: true }); }, [interact]);
  const heldNow = useRef(held); heldNow.current = held;
  const release = useCallback(() => { if (!heldNow.current) return; interact(heldNow.current, { pressed: false }); setHeld(null); eye.current?.hold(false); }, [interact]);
  useEffect(() => { addEventListener("pointerup", release); addEventListener("pointercancel", release); addEventListener("blur", release); return () => { release(); removeEventListener("pointerup", release); removeEventListener("pointercancel", release); removeEventListener("blur", release); }; }, [release]);

  const wire = doc.wires.find((w) => w.id === selected);
  const typeOf = (id: string) => doc.parts.find((p) => p.id === id)?.type ?? "";
  /** What the pointer is on, with only the nearest of a part, a wire and a shape. While wiring, it looks through shapes. */
  const see = (x: number, y: number): Under | undefined => {
    const seen = look.current?.(x, y); if (!seen) return seen;
    // From right above, the arrow points at the eye and only hides the shape.
    const u = seen.lift && onUpright(seen.ray, 0, 0) === null ? { ...seen, lift: null } : seen; if (!u.shape) return u;
    if (from || loose || placing || drag.current?.kind === "end") return { ...u, shape: null };
    const near = u.shape.far; if ((u.part && u.part.far <= near) || (u.wire && u.wire.far <= near)) return { ...u, shape: null };
    return { ...u, part: null, wire: null };
  };
  /** The pin a click here would mean. A plug hides its pin, so it stands for it. */
  const aimAt = (u: Under): PlacedPin | null => {
    if (u.wire?.end && !(u.part && u.part.far < u.wire.far)) { const w = doc.wires.find((x) => x.id === u.wire!.id); if (w) return net.pin(w[u.wire.end].part, w[u.wire.end].pin) ?? null; }
    // A wire in front of a hole is what was meant, unless another wire is being placed.
    if (u.wire?.on && !from && !loose && !placing && !(u.part && u.part.far < u.wire.far)) return null;
    const part = u.part && doc.parts.find((p) => p.id === u.part!.id);
    if (u.shape) return null;
    return pinOnRay(tips, u.ray, u.part && { far: u.part.far, part: u.part.id, own: !!part && !isBig(part) && (!!from || !!loose || !!placing || selected === part.id) });
  };
  /** The motor that a shape would go onto if it were let go here: the pointer is at its shaft, or one of the shape's holes is. */
  const aimShaft = (s: Shape, ray: Ray): Snap | null => {
    if (!goesOn(s)) return null;
    const mine = riders(doc, s.id).parts; let best: Snap | null = null, d = 1;
    for (const m of freeShafts(doc)) {
      if (mine.has(m.id)) continue;
      const seen = holeSpots(s).map((h) => { const v = h.at.map((n, i) => n - ray.from[i]) as V3, l = Math.hypot(...v); return { hole: h.id as string | undefined, off: passes({ from: ray.from, dir: v.map((n) => n / l) as V3 }, m.at) / 1.6 }; });
      for (const c of [...seen, { hole: undefined, off: passes(ray, m.at) / 2.6 }]) if (c.off < d) { d = c.off; best = { motor: m.id, at: m.at, hole: c.hole }; }
    }
    return best;
  };
  const tipOfPin = (p: PlacedPin): V3 => tipOf(doc, foot, p);
  const end = () => { drag.current = null; setSnap(null); setHeight(null); setLoose(null); setBusy(false); eye.current?.hold(false); };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !look.current) return;
    (document.activeElement as HTMLElement | null)?.blur(); e.currentTarget.focus({ preventScroll: true });
    const under = see(e.clientX, e.clientY)!, aim = aimAt(under), base = { sx: e.clientX, sy: e.clientY, moved: false, under, aim }, take = (d: Drag) => { drag.current = d; eye.current?.hold(true); e.currentTarget.setPointerCapture(e.pointerId); };
    drag.current = { ...base, kind: "click" };
    if (from || placing) return;
    if (under.bend && wire) { take({ ...base, kind: "bend", wire: wire.id, index: under.bend.index, fresh: under.bend.fresh, y: under.bend.at[1] }); return; }
    const lifted = under.lift && shapes.find((s) => s.id === under.lift);
    if (lifted) { take({ ...base, kind: "lift", id: lifted.id, up0: lifted.up, x: lifted.x / MM, z: lifted.z / MM, y0: onUpright(under.ray, lifted.x / MM, lifted.z / MM) }); return; }
    // A wire lying across a button mustn't stop it being pressed.
    if (running && under.part?.piece === "press") { take({ ...base, kind: "press" }); press(under.part.id); return; }
    if (under.wire?.end && !(under.part && under.part.far < under.wire.far)) { take({ ...base, kind: "end", at: { wire: under.wire.id, end: under.wire.end } }); return; }
    const held = under.shape && shapes.find((s) => s.id === under.shape!.id);
    if (held && !under.bend) { if (selected === held.id) take({ ...base, kind: "shape", id: held.id, on: !!held.mount, y: under.shape!.at[1], from: under.shape!.at, x0: held.x, z0: held.z }); return; }
    if (aim || !under.part || (under.wire && under.wire.far < under.part.far)) return;
    const part = doc.parts.find((p) => p.id === under.part!.id)!;
    if (isBig(part) && selected !== part.id) return;
    select(part.id);
    if (under.part.piece === "dial") take({ ...base, kind: "turn", id: part.id, turn: turnOf(part) });
    else take({ ...base, kind: "part", id: part.id, y: under.part.at[1], from: under.part.at, x0: part.x, y0: part.y });
  };
  /** The pointer moves more often than the screen changes, so only the latest place counts. */
  const waiting = useRef(0); useEffect(() => () => cancelAnimationFrame(waiting.current), []);
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const { clientX: x, clientY: y } = e, d = drag.current;
    if (d && !d.moved) { if (Math.hypot(x - d.sx, y - d.sy) < (d.kind === "shape" && d.on ? PULL : SLOP)) return; d.moved = true; if (d.kind === "part" || d.kind === "lift" || d.kind === "shape" || d.kind === "turn" || d.kind === "bend") { checkpoint(); eye.current?.stay(); setBusy(true); } if (d.kind === "end") setLoose(d.at); setHover((h) => ({ ...h, pin: null })); }
    if (d && (d.kind === "click" || d.kind === "press")) return;
    if (d?.kind === "turn") { edit((now) => setProp(now, d.id, "turn", Math.round(turnFrom(d.turn, x - d.sx, y - d.sy) * 1000) / 1000), false); return; }
    cancelAnimationFrame(waiting.current); waiting.current = requestAnimationFrame(() => {
      const u = see(x, y); if (!u || drag.current !== d) return;
      if (d?.kind === "lift") { const at = onUpright(u.ray, d.x, d.z), by = at === null || d.y0 === null ? (d.sy - y) * 0.5 : (at - d.y0) * MM, to = Math.min(2000, Math.max(0, Math.round(d.up0 + by))); setHeight(to); edit((now) => changeShape(now, d.id, { up: to }), false); return; }
      // Pulling a shape off its motor lays it down under the pointer.
      if (d?.kind === "shape" && d.on) { const p = onPlane(u.ray, 0); if (p) { Object.assign(d, { on: false, y: 0, from: p, x0: Math.round(p[0] * MM), z0: Math.round(p[2] * MM) }); edit((now) => layDown(now, d.id, d.x0, d.z0), false); } return; }
      if (d?.kind === "shape") { const s = shapes.find((o) => o.id === d.id), to = s ? aimShaft(s, u.ray) : null; setSnap((was) => (was?.motor === to?.motor && was?.hole === to?.hole ? was : to)); d.snap = to; const p = onPlane(u.ray, d.y); if (p) edit((now) => moveShape(now, d.id, Math.round(d.x0 + (p[0] - d.from[0]) * MM), Math.round(d.z0 + (p[2] - d.from[2]) * MM)), false); return; }
      if (d?.kind === "part") { const p = onPlane(u.ray, d.y); if (p) edit((now) => movePart(now, d.id, d.x0 + p[0] - d.from[0], d.y0 + p[2] - d.from[2]), false); return; }
      if (d?.kind === "bend") { const p = onPlane(u.ray, d.y), { index, fresh } = d; if (p) { edit((now) => editWire(now, d.wire, { bends: withBend(now.wires.find((w) => w.id === d.wire)!.bends, index, fresh, { x: p[0], y: p[2] }) }), false); d.fresh = false; } return; }
      const pin = (u.bend || u.lift) && !from && !placing ? null : aimAt(u), r = box.current!.getBoundingClientRect();
      if (d || from) setTip(pin ? tipOfPin(pin) : onPlane(u.ray, BOARD_TOP));
      const nearWire = u.wire && !(u.part && u.part.far < u.wire.far), part = u.part && doc.parts.find((p) => p.id === u.part!.id), on = u.lift && !from && !placing ? "ns-resize" : u.bend && !from && !placing ? "grab" : u.shape ? (selected === u.shape.id ? "grab" : "pointer") : running && u.part?.piece === "press" ? "pointer" : nearWire && !from && !placing ? (u.wire!.end ? "grab" : "pointer") : pin ? null : u.part?.piece === "dial" ? "turn" : u.part?.piece === "slide" ? "pointer" : part && (!isBig(part) || selected === part.id) ? "grab" : null;
      setHover((h) => (h.pin?.index === pin?.index && h.on === on && (!pin || h.pin) ? h : { pin, on, x: x - r.left, y: y - r.top }));
    });
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || e.button !== 0) return;
    cancelAnimationFrame(waiting.current);
    if (d.kind === "end" && d.moved) { const u = see(e.clientX, e.clientY), to = u && aimAt(u); if (to) edit((now) => moveWireEnd(now, net, d.at.wire, d.at.end, to.ref)); }
    else if (d.kind === "shape" && d.moved && d.snap) { const { motor, hole } = d.snap; edit((now) => mountOn(now, d.id, motor, hole), false); }
    else if (!d.moved && d.kind !== "press" && d.kind !== "bend" && d.kind !== "lift") {
      const { part, wire } = d.under;
      if (placing) { if (d.aim) { setProbes({ ...probes, [placing]: d.aim.ref }); setPlacing(placing === "red" && !probes.black ? "black" : null); } }
      else if (d.aim) { if (from) { const start = from; edit((now) => addWire(now, start, d.aim!.ref, [])); setFrom(null); } else { setFrom(d.aim.ref); setTip(null); select(null); } }
      else if (from) { /* It waits for a pin. Escape gives up. */ }
      else if (wire && !(part && part.far < wire.far)) select(wire.id);
      else if (d.under.shape) select(d.under.shape.id);
      else { select(part?.id ?? null); if (part?.piece === "slide") edit((now) => setProp(now, part.id, "side", 1 - sideOf(now.parts.find((p) => p.id === part.id)!))); }
    }
    end();
  };
  /** A double click takes a bend out. */
  const unbend = (e: React.MouseEvent) => { const b = !from && !placing && look.current?.(e.clientX, e.clientY).bend; if (b && !b.fresh && wire) edit((d) => editWire(d, wire.id, { bends: wire.bends.toSpliced(b.index, 1) })); };
  const now = useRef({ from, end, placing }); now.current = { from, end, placing };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable], .monaco-editor")) return;
      const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey, id = useProject.getState().selected, at = useProject.getState().doc, part = at?.parts.find((p) => p.id === id), shape = at?.shapes?.find((s) => s.id === id);
      if (mod) { if (k === "z" || k === "y") { e.preventDefault(); setFrom(null); if (k === "y" || e.shiftKey) redo(); else undo(); } return; }
      if (k === "escape") { if (now.current.placing) setPlacing(null); else if (now.current.from) setFrom(null); else if (drag.current?.kind === "end") now.current.end(); else select(null); return; }
      if (!id) return;
      if (k === "delete" || k === "backspace") { e.preventDefault(); edit((d) => removeItems(d, [id])); select(null); return; }
      if (shape) {
        if (k === "r") edit((d) => turnShape(d, id));
        if ((k === "u" || k === "d") && !shape.mount) { const by = (k === "u" ? 1 : -1) * (e.shiftKey ? 10 : 1); eye.current?.stay(); edit((d) => { const s = d.shapes!.find((o) => o.id === id)!; return changeShape(d, id, { up: Math.min(2000, Math.max(0, s.up + by)) }); }); }
        const by = stepOf(at!, id, e.shiftKey), go = { arrowleft: [-by, 0], arrowright: [by, 0], arrowup: [0, -by], arrowdown: [0, by] }[k];
        if (go) { e.preventDefault(); eye.current?.stay(); edit((d) => moveShape(d, id, shape.x + go[0], shape.z + go[1])); }
        return;
      }
      if (!part) return;
      if (k === "r") edit((d) => rotatePart(d, id));
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (step) { e.preventDefault(); eye.current?.stay(); edit((d) => movePart(d, id, part.x + step[0], part.y + step[1])); }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [undo, redo, select, edit]);
  /** The arrow keys turn the view, unless a part is picked. Then they move it. */
  const steer = (e: React.KeyboardEvent) => {
    if (useProject.getState().selected && e.key.startsWith("Arrow")) return;
    const go = { ArrowLeft: () => eye.current?.turn(-0.17, 0), ArrowRight: () => eye.current?.turn(0.17, 0), ArrowUp: () => eye.current?.turn(0, -0.12), ArrowDown: () => eye.current?.turn(0, 0.12), "+": () => eye.current?.zoom(1.25), "=": () => eye.current?.zoom(1.25), "-": () => eye.current?.zoom(0.8) }[e.key];
    if (go && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); go(); }
  };
  const over = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(SHAPE_MIME)) { e.preventDefault(); return; }
    if (!e.dataTransfer.types.includes(PART_MIME)) return;
    e.preventDefault(); const u = look.current?.(e.clientX, e.clientY), at = u && carry.type ? landing(doc, carry.type, u.ray) : null;
    setGhost((g) => (at && carry.type ? (g && g.x === at.x && g.y === at.y ? g : { type: carry.type, ...at }) : null));
  };
  const drop = (e: React.DragEvent) => {
    const file = e.dataTransfer.files[0], kind = e.dataTransfer.getData(SHAPE_MIME);
    if (file) { e.preventDefault(); importModel(file); return; }
    if (isOwnKind(kind)) {
      e.preventDefault(); const u = look.current?.(e.clientX, e.clientY), p = u && onPlane(u.ray, 0); if (!p || full()) return;
      const s = makeShape(kind, Math.round(p[0] * MM), Math.round(p[2] * MM)); const to = aimShaft({ ...s, holes: [] }, u.ray); dropped.current = true; eye.current?.stay(); edit((d) => (to ? mountOn(addShape(d, s), s.id, to.motor) : addShape(d, s))); select(s.id); return;
    }
    const type = e.dataTransfer.getData(PART_MIME); setGhost(null); if (!type) return;
    e.preventDefault(); if (defOf(type).board && boardPart(doc)) { swap(type); return; }
    const u = look.current?.(e.clientX, e.clientY), at = u && landing(doc, type, u.ray); if (!at) return;
    let id = ""; dropped.current = true; eye.current?.stay(); edit((d) => { const r = addPart(d, type, at.x, at.y); id = r.id; return r.doc; }); select(id);
  };

  const keys = useRef(new Map<string, HTMLElement>()), keep = (id: string) => (el: HTMLElement | null) => { if (el) keys.current.set(id, el); else keys.current.delete(id); };
  const tell = useCallback((id: string, x: number, y: number) => {
    const el = keys.current.get(id), all = box.current; if (!el || !all) return;
    el.setAttribute("data-at", `${x.toFixed(0)},${y.toFixed(0)}`);
    if (el.dataset.chip) el.style.transform = `translate(${Math.max(8, Math.min(all.clientWidth - el.offsetWidth - 8, x - el.offsetWidth / 2)).toFixed(0)}px, ${Math.max(52, Math.min(all.clientHeight - el.offsetHeight - 60, y - el.offsetHeight - 14)).toFixed(0)}px)`;
  }, []);
  const say = useCallback((at: string) => box.current?.setAttribute("data-eye", at), []);
  const kinds = [...new Set(doc.parts.map((p) => p.type))], remotes = running ? doc.parts.filter((p) => p.type === "ir-receiver" && p.id !== selected) : [];
  const named = (id: string) => { const type = typeOf(id), same = spots.filter((s) => typeOf(s.id) === type); return `Press ${defOf(type).name.toLowerCase()}${same.length > 1 ? ` ${same.findIndex((s) => s.id === id) + 1}` : ""}`; };
  const change = useMemo(() => (shown ? differences(doc, shown) : null), [shown, doc]), chip = marked && board ? net.pin(board.id, marked) : undefined, wired = wire && lines.find((l) => l.wire.id === wire.id);
  const sliders = running && !busy ? chips.filter((c) => c.id !== selected) : [], track = useMemo(() => [...spots, ...chips], [spots, chips]);
  const joined = hover.pin && !busy ? net.pinsOnNet(hover.pin.net) : [], picked = doc.parts.find((p) => p.id === selected), legs = picked && !isBig(picked) && !busy ? tips.filter((t) => t.pin.ref.part === picked.id) : [];
  const start = from && net.pin(from.part, from.pin), moving = loose && doc.wires.find((w) => w.id === loose.wire), other = moving && loose && net.pin(moving[loose.end === "from" ? "to" : "from"].part, moving[loose.end === "from" ? "to" : "from"].pin);
  const lifter = shapes.find((s) => s.id === selected && !s.mount), above3 = lifter && boundsOf(lifter);
  const note = snap ? `Let go to attach it to the ${defOf(typeOf(snap.motor)).name.toLowerCase()}.` : height !== null ? `${height} mm above the table` : from ? "Click another pin to connect. Esc cancels." : loose ? "Let go on a pin or hole to plug it in. Esc cancels." : null;
  const flip = !!box.current && hover.x > box.current.clientWidth - 270, low = hover.y < 150;
  return (
    <div ref={box} data-testid="bench3d" data-turned={shapes.flatMap((s) => { const p = s.mount && doc.parts.find((x) => x.id === s.mount!.part); return p ? [Math.round((turnedBy(p, snapshot, act[p.id]) * 180) / Math.PI)] : []; }).join(" ") || undefined} data-misfits={wrong.length || undefined} className="@container relative h-full overflow-hidden bg-bench" data-ready={doc.parts.every((p) => ready.has(p.id)) ? "yes" : "no"}
      data-lit={lamps(doc, snapshot).map((l) => l.id).join(" ")} data-smoke={smoke.join(" ")} data-sparks={sparks.join(" ")} data-plain={plain || undefined} data-shown={change ? `${change.parts.length} ${change.wires.length} ${change.gone.length}` : undefined}
      onDragOver={over} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setGhost(null); }} onDrop={drop}>
      <div role="application" tabIndex={0} aria-label={`The bench in 3D: ${kinds.map((t) => defOf(t).name).join(", ") || "empty"}${shapes.length ? `, and ${shapes.length} ${shapes.length === 1 ? "shape" : "shapes"}` : ""}. Arrow keys turn it, plus and minus zoom. To build without a mouse, open the parts and wires list.`} className="size-full touch-none focus-visible:-outline-offset-2" style={{ cursor: height !== null ? "ns-resize" : busy || loose ? "grabbing" : from || placing ? "crosshair" : hover.on === "turn" ? "ew-resize" : hover.on ?? (hover.pin ? "crosshair" : "default") }}
        onKeyDown={steer} onPointerDownCapture={down} onPointerMove={move} onPointerUp={up} onPointerCancel={end} onDoubleClick={unbend} onPointerLeave={() => { if (!drag.current) { cancelAnimationFrame(waiting.current); setHover((h) => ({ ...h, pin: null, on: null })); } }}>
        <Guard fail={fail}>
          <Canvas flat shadows frameloop="demand" dpr={plain ? 1 : [1, 2]} camera={{ fov: FOV, near: 1, far: 3000 }} gl={{ antialias: true }} onCreated={({ gl, camera }) => { (camera as PerspectiveCamera).updateProjectionMatrix(); gl.domElement.addEventListener("webglcontextlost", (e) => { if (gl.domElement.isConnected) { e.preventDefault(); fail(); } }); }}>
            <color attach="background" args={["#171c22"]} />
            <Rig space={space} eye={eye} say={say} slow={slow} /><Hands look={look} /><Sun space={space} shadows={!plain} /><Mat space={space} /><Lamps doc={doc} foot={foot} snap={snapshot} /><Track at={track} tell={tell} />
            {doc.parts.map((p) => <Part3D key={p.id} part={p} foot={foot.get(p.id)!} snap={snapshot} running={running} act={act[p.id]} pressed={held === p.id} ready={isReady} taken={taken.has(p.id)} />)}
            {shapes.map((s) => {
              const own = <><Shape3D shape={s} />{s.id === selected && <Outline3D shape={s} />}</>, motor = s.mount && doc.parts.find((p) => p.id === s.mount!.part), shaft = motor && shaftOf(motor, foot.get(motor.id)!);
              return motor && shaft ? <Turning key={s.id} shaft={shaft} angle={turnedBy(motor, snapshot, act[motor.id])}>{own}</Turning> : <group key={s.id}>{own}</group>;
            })}<Clashes all={wrong} />
            {doc.parts.map((p) => { const bad = fault.parts.has(p.id); return bad || hint.parts.has(p.id) || selected === p.id ? <Frame key={p.id} part={p} foot={foot.get(p.id)!} color={bad ? "#ff6b6b" : "#f5b83d"} /> : null; })}
            {lines.map(({ wire, net: n, line }) => (wire.id === loose?.wire ? null : <Cable key={wire.id} id={wire.id} line={line} color={wire.color} live={liveNets.has(n)} mark={fault.wires.has(wire.id) || sparks.includes(wire.id) ? "fault" : hint.wires.has(wire.id) || selected === wire.id ? "hint" : null} />))}
            {start && tip && <Cable line={wireLine(tipOfPin(start), tip, [])} color="#f5b83d" live={false} mark="hint" />}
            {moving && other && tip && <Cable line={wireLine(tipOfPin(other), tip, moving.bends)} color={moving.color} live={false} mark="hint" />}
            <PinMarks joined={joined.length > 1 ? joined.map((pin) => ({ pin, at: tipOfPin(pin) })) : []} legs={legs} ring={hover.pin ? tipOfPin(hover.pin) : start ? tipOfPin(start) : null} />
            {wire && wired && !loose && <Bends spots={bendSpots(wired.line, wire.bends.length)} />}
            {shown && <Suggestion doc={doc} next={shown} />}
            {lifter && above3 && (!busy || height !== null) && !from && !placing && !loose && <Lift id={lifter.id} on={height !== null} at={[lifter.x / MM, above3.max[1] / MM + 3, lifter.z / MM]} />}
            {snap && <Ring at={snap.at} color="#3dd68c" big />}
            {chip && <Ring at={tipOfPin(chip)} color="#3987e5" />}
            {meter && (["black", "red"] as const).map((c) => { const p = probes[c] && net.pin(probes[c].part, probes[c].pin); return p && <ProbeTip key={c} at={tipOfPin(p)} color={PROBE_COLOR[c]} side={c === "red" ? 1 : -1} />; })}
            {ghost && <Frame part={{ id: "ghost", rotation: 0, props: defOf(ghost.type).defaults, ...ghost }} foot={footing({ shapes: doc.shapes, parts: [...doc.parts, { id: "ghost", rotation: 0, props: {}, ...ghost }] }).get("ghost")!} color="#3dd68c" />}
            {smoke.map((id) => { const p = doc.parts.find((x) => x.id === id)!; return <Smoke key={id} at={above(p, foot.get(id)!)} />; })}
            {lines.filter((l) => sparks.includes(l.wire.id)).flatMap((l) => [l.line[0], l.line.at(-1)!].map((p, i) => <Sparks key={`${l.wire.id}${i}`} at={p} />))}
          </Canvas>
        </Guard>
      </div>
      {list ? <WireList explain={explain} doc={doc} net={net} close={() => { setList(false); requestAnimationFrame(() => listButton.current?.focus()); }} />
        : <button ref={listButton} className="btn absolute top-3 left-3 z-10 border border-line bg-panel px-2 text-mute hover:bg-raised hover:text-ink" title="Parts and wires as a list, for working without a mouse" aria-label="Parts and wires list" onClick={() => setList(true)}><List className="size-4" /></button>}
      {!doc.parts.length && !shapes.length && <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-mute">Add a part from the list on the left, and it shows up here.</p>}
      {hover.pin && !drag.current && (
        <div role="tooltip" className="pointer-events-none absolute z-20 w-60 rounded-md border border-line bg-panel px-3 py-2 text-xs shadow-xl" style={{ left: hover.x + (flip ? -16 : 16), top: hover.y + (low ? 18 : -18), transform: `translate(${flip ? "-100%" : "0"}, ${low ? "0" : "-100%"})` }}>
          <p className="font-mono text-sm font-medium text-amber">{hover.pin.def.label ?? hover.pin.def.name}</p>{hover.pin.def.rating && <p className="font-mono text-ink">{hover.pin.def.rating}</p>}<p className="mt-0.5 text-mute">{hover.pin.def.about}</p>
          {hover.on === "grab" && !from && !placing && <p className="mt-1 text-ink">Drag to move this wire. Click to start another.</p>}
        </div>
      )}
      {note && <p className="pointer-events-none absolute top-14 left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-md bg-amber px-3 py-1.5 text-sm font-medium text-bench">{note}</p>}
      {running && snapshot?.starting && <p role="status" className="absolute top-14 left-1/2 -translate-x-1/2 rounded-md border border-danger bg-panel px-3 py-1.5 text-sm text-danger">Power dipped. Restarting…</p>}
      {running && spots.map(({ id }) => (
        <button key={id} ref={keep(id)} className="sr-only focus:not-sr-only focus:absolute focus:top-14 focus:left-3 focus:z-10 focus:rounded-md focus:bg-raised focus:px-3 focus:py-1.5 focus:text-sm"
          onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) press(id); } }} onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") release(); }} onBlur={release} onClick={() => { press(id); setTimeout(release, 150); }}>{named(id)}</button>
      ))}
      {sliders.map(({ id }) => <div key={id} ref={keep(id)} data-chip="1" role="group" aria-label={defOf(typeOf(id)).name} className="absolute top-0 left-0 grid w-56 grid-cols-[minmax(0,1fr)] gap-1 rounded-md border border-line bg-panel/90 px-2.5 py-1.5 shadow-lg">{defOf(typeOf(id)).fields.filter((f) => f.live && LIVE.has(f.kind)).map((f) => (f.kind === "range" ? <RangeField key={f.key} f={f} id={id} /> : <PressField key={f.key} f={f} id={id} />))}</div>)}
      {meter && <Meter doc={doc} net={net} probes={probes} placing={placing} pressed={held} place={(p) => { setFrom(null); setPlacing(p); }} close={toggleMeter} />}
      {!list && <><Inspector explain={explain} /><ShapePanel key={selected} /></>}
      {wrong.length > 0 && !busy && (
        <section aria-label="What doesn't fit" className="absolute top-14 right-3 z-10 grid max-h-[45%] w-64 max-w-[calc(100%-1.5rem)] gap-2 overflow-y-auto rounded-lg border border-danger bg-panel p-3 text-sm shadow-xl">
          <h2 className="font-semibold text-danger">Doesn't fit</h2>
          {wrong.slice(0, 4).map((m) => <div key={m.key}><p>{m.text}</p>{m.fixed ? <button className="btn btn-quiet mt-1 h-7 px-2" onClick={() => edit((d) => editShape(d, m.shape, { holes: m.fixed!.holes }))}>Cut a hole for it</button> : m.raise && canRaise(doc, m.part) ? <button className="btn btn-quiet mt-1 h-7 px-2" onClick={() => edit((d) => raise(d, m.part, m.raise!))}>Raise the motor</button> : <p className="text-xs text-mute">{m.help ?? "Move it, or change the size or height of the shape."}</p>}</div>)}
          {wrong.length > 4 && <p className="text-xs text-mute">And {wrong.length - 4} more.</p>}
        </section>
      )}
      {remotes.length > 0 && <div className="absolute right-3 bottom-[6.5rem] z-10 grid w-64 max-w-[calc(100%-1.5rem)] gap-2 rounded-lg border border-line bg-panel p-3 shadow-xl"><p className="text-sm font-medium">Remote</p>{remotes.map((p) => <RemoteKeys key={p.id} id={p.id} />)}</div>}
      <div className="absolute right-3 bottom-14 flex rounded-md border border-line bg-panel p-0.5" role="group" aria-label="Look from">
        {(["top", "front", "side"] as const).map((v) => <button key={v} className="btn btn-bare h-8 px-2.5" onClick={() => eye.current?.look(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
      </div>
      <div className="absolute right-3 bottom-3 flex rounded-md border border-line bg-panel p-0.5">
        <button className={`btn px-2 ${meter ? "bg-raised text-amber" : "btn-bare"}`} aria-pressed={meter} onClick={toggleMeter}><Gauge className="size-4" /><span className="@max-[330px]:sr-only">Multimeter</span></button>
        {doc.parts.some((p) => p.type.startsWith("buzzer-")) && <button className="btn btn-bare px-2" title={muted ? "Turn sound on" : "Mute"} aria-label={muted ? "Turn sound on" : "Mute"} aria-pressed={muted} onClick={toggleMute}>{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</button>}
        {([[Undo2, "Undo", undo, !past.length], [Redo2, "Redo", redo, !future.length], [Minus, "Zoom out", () => eye.current?.zoom(0.8)], [Plus, "Zoom in", () => eye.current?.zoom(1.25)], [Maximize, "Fit to screen", () => eye.current?.fit()]] as const).map(([Icon, label, run, off]) => <button key={label} className="btn btn-bare px-2" title={label} aria-label={label} disabled={off} onClick={() => run()}><Icon className="size-4" /></button>)}
      </div>
    </div>
  );
}
