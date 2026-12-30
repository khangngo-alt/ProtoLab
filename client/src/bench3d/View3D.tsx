import type { Part, ProjectDoc } from "@protolab/shared";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Maximize, Minus, Plus, Redo2, Undo2 } from "lucide-react";
import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CanvasTexture, PerspectiveCamera, RepeatWrapping, SRGBColorSpace, Spherical, Vector3, type DirectionalLight } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Netlist } from "../circuit/netlist";
import { boardPart, defOf } from "../parts/registry";
import type { Interaction } from "../parts/types";
import type { Snapshot } from "../runtime/simulation";
import { useSim } from "../runtime/useSim";
import { RemoteKeys } from "../workbench/Inspector";
import type { Marks } from "../workbench/Scene";
import { useProject } from "../workbench/useProject";
import { Cable } from "./Cable";
import { cameraFor, FOV, room, VIEWS, type Room } from "./camera";
import { around, useFace, type Region } from "./face";
import { LAMPS, lamps, yaw } from "./live";
import { extent, footing, modelOf, tipOf, wireLine, type V3 } from "./models";
import { Moving, TILTS } from "./Moving";
import { Body } from "./Shapes";
import { choppy, ENOUGH } from "./pace";
import { reducedMotion } from "./support";
import { Smoke, Sparks } from "./Trouble3D";
import { troubles } from "./trouble";

const PRESSED = new Set(["pushbutton", "touch-pad"]);
/** What the toolbar and the keyboard can ask of the camera. */
interface Eye { look(view: keyof typeof VIEWS): void; fit(): void; zoom(by: number): void; turn(x: number, y: number): void; hold(on: boolean): void }

/** Drag to turn, scroll to zoom, right-drag to move along. Until it's touched, the camera keeps everything in view by itself. */
function Rig({ space, eye, say, slow }: { space: Room; eye: RefObject<Eye | null>; say(at: string): void; /** Called when turning the view is choppy. */ slow(): void }) {
  const { camera, gl, size, invalidate } = useThree(), controls = useRef<OrbitControls | null>(null), auto = useRef<Readonly<V3> | null>(VIEWS.corner), latest = useRef({ space, say, slow, aspect: 1 });
  latest.current = { space, say, slow, aspect: size.width / Math.max(1, size.height) };
  const go = useCallback((from: Readonly<V3>) => {
    const c = controls.current; if (!c) return;
    const to = cameraFor(from, latest.current.space, latest.current.aspect); auto.current = from;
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
      zoom: (by) => swing((s) => { s.radius /= by; }), turn: (x, y) => swing((s) => { s.theta += x; s.phi += y; }), hold: (on) => { c.enabled = !on; },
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

interface PartProps { part: Part; foot: number; snap: Snapshot | null; running: boolean; act?: Interaction; pressed: boolean; press(id: string): void; ready(id: string): void }
function Part3D({ part, foot, snap, running, act, pressed, press, ready }: PartProps) {
  const all = useMemo<Region | null>(() => { const s = part.type === "mpu6050" ? [TILTS] : modelOf(part).slabs; return s.length ? around(s.map((b) => b.region)) : null; }, [part]);
  const done = useCallback(() => ready(part.id), [ready, part.id]), texture = useFace(part, all, snap, running, done);
  useEffect(() => { if (!all) done(); }, [all, done]);
  return (
    <group position={[part.x, foot, part.y]} rotation={[0, yaw(part), 0]} dispose={null}>
      <Body part={part} all={all} texture={texture} />
      <Moving part={part} snap={snap} act={act} all={all} texture={texture} pressed={pressed} press={running && PRESSED.has(part.type) ? () => press(part.id) : undefined} />
    </group>
  );
}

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

/** The project in 3D. It shows the same project as the bench, and runs it the same way. */
export default function View3D({ net, fault, hint, fail }: { net: Netlist; fault: Marks; hint: Marks; fail(): void }) {
  const { doc: maybe, undo, redo, past, future } = useProject(), doc = maybe!;
  const { status, snapshot, act, interact } = useSim(), running = status === "running";
  const box = useRef<HTMLDivElement>(null), eye = useRef<Eye | null>(null), [held, setHeld] = useState<string | null>(null), [ready, setReady] = useState<Set<string>>(new Set()), [plain, setPlain] = useState(false), slow = useCallback(() => setPlain(true), []);
  const isReady = useCallback((id: string) => setReady((s) => (s.has(id) ? s : new Set(s).add(id))), []);
  // Typing code and running it can't change where things are.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { foot, space, lines, spots } = useMemo(() => {
    const foot = footing(doc), lines = doc.wires.flatMap((w) => { const a = net.pin(w.from.part, w.from.pin), b = net.pin(w.to.part, w.to.pin); return a && b ? [{ wire: w, net: a.net, line: wireLine(tipOf(doc, foot, a), tipOf(doc, foot, b), w.bends) }] : []; });
    const spots = doc.parts.filter((p) => PRESSED.has(p.type)).map((p) => ({ id: p.id, p: p.type === "pushbutton" ? point(p, foot.get(p.id)!, 1, 1.9, 1.5) : point(p, foot.get(p.id)!, 0, 0.6, -2.6) }));
    return { foot, space: room(doc), lines, spots };
  }, [doc.parts, doc.wires, net]);
  const board = boardPart(doc), liveNets = new Set<number>();
  if (running && snapshot && board) for (const [name, s] of Object.entries(snapshot.pins)) if (s.mode === "output" && s.level && net.pin(board.id, name)) liveNets.add(net.netOf(board.id, name));
  const { smoke, sparks } = troubles(doc, snapshot);

  const press = useCallback((id: string) => { eye.current?.hold(true); setHeld(id); interact(id, { pressed: true }); }, [interact]);
  const heldNow = useRef(held); heldNow.current = held;
  const release = useCallback(() => { if (!heldNow.current) return; interact(heldNow.current, { pressed: false }); setHeld(null); eye.current?.hold(false); document.body.style.cursor = ""; }, [interact]);
  useEffect(() => { addEventListener("pointerup", release); addEventListener("pointercancel", release); addEventListener("blur", release); return () => { release(); removeEventListener("pointerup", release); removeEventListener("pointercancel", release); removeEventListener("blur", release); }; }, [release]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable], .monaco-editor") || !(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase(); if (k === "z" || k === "y") { e.preventDefault(); if (k === "y" || e.shiftKey) redo(); else undo(); }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [undo, redo]);
  const steer = (e: React.KeyboardEvent) => {
    const move = { ArrowLeft: () => eye.current?.turn(-0.17, 0), ArrowRight: () => eye.current?.turn(0.17, 0), ArrowUp: () => eye.current?.turn(0, -0.12), ArrowDown: () => eye.current?.turn(0, 0.12), "+": () => eye.current?.zoom(1.25), "=": () => eye.current?.zoom(1.25), "-": () => eye.current?.zoom(0.8) }[e.key];
    if (move && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); move(); }
  };
  const keys = useRef(new Map<string, HTMLButtonElement>()), tell = useCallback((id: string, x: number, y: number) => { keys.current.get(id)?.setAttribute("data-at", `${x.toFixed(0)},${y.toFixed(0)}`); }, []);
  const say = useCallback((at: string) => box.current?.setAttribute("data-eye", at), []);
  const kinds = [...new Set(doc.parts.map((p) => p.type))], remotes = running ? doc.parts.filter((p) => p.type === "ir-receiver") : [];
  const named = (id: string) => { const { type } = doc.parts.find((p) => p.id === id)!, same = spots.filter((s) => doc.parts.find((p) => p.id === s.id)!.type === type); return `Press ${defOf(type).name.toLowerCase()}${same.length > 1 ? ` ${same.findIndex((s) => s.id === id) + 1}` : ""}`; };
  return (
    <div ref={box} data-testid="bench3d" className="@container relative h-full overflow-hidden bg-bench" data-ready={doc.parts.every((p) => ready.has(p.id)) ? "yes" : "no"}
      data-lit={lamps(doc, snapshot).map((l) => l.id).join(" ")} data-smoke={smoke.join(" ")} data-sparks={sparks.join(" ")} data-plain={plain || undefined}>
      <div role="application" tabIndex={0} aria-label={`The bench in 3D: ${kinds.map((t) => defOf(t).name).join(", ") || "empty"}. Arrow keys turn it, plus and minus zoom. To build without a mouse, use the Breadboard view.`} className="size-full touch-none focus-visible:-outline-offset-2" onKeyDown={steer}>
        <Guard fail={fail}>
          <Canvas flat shadows frameloop="demand" dpr={plain ? 1 : [1, 2]} camera={{ fov: FOV, near: 1, far: 3000 }} gl={{ antialias: true }} onCreated={({ gl, camera }) => { (camera as PerspectiveCamera).updateProjectionMatrix(); gl.domElement.addEventListener("webglcontextlost", (e) => { if (gl.domElement.isConnected) { e.preventDefault(); fail(); } }); }}>
            <color attach="background" args={["#171c22"]} />
            <Rig space={space} eye={eye} say={say} slow={slow} /><Sun space={space} shadows={!plain} /><Mat space={space} /><Lamps doc={doc} foot={foot} snap={snapshot} /><Track at={spots} tell={tell} />
            {doc.parts.map((p) => <Part3D key={p.id} part={p} foot={foot.get(p.id)!} snap={snapshot} running={running} act={act[p.id]} pressed={held === p.id} press={press} ready={isReady} />)}
            {doc.parts.map((p) => { const bad = fault.parts.has(p.id); return bad || hint.parts.has(p.id) ? <Frame key={p.id} part={p} foot={foot.get(p.id)!} color={bad ? "#ff6b6b" : "#f5b83d"} /> : null; })}
            {lines.map(({ wire, net: n, line }) => <Cable key={wire.id} line={line} color={wire.color} live={liveNets.has(n)} mark={fault.wires.has(wire.id) || sparks.includes(wire.id) ? "fault" : hint.wires.has(wire.id) ? "hint" : null} />)}
            {smoke.map((id) => { const p = doc.parts.find((x) => x.id === id)!; return <Smoke key={id} at={above(p, foot.get(id)!)} />; })}
            {lines.filter((l) => sparks.includes(l.wire.id)).flatMap((l) => [l.line[0], l.line.at(-1)!].map((p, i) => <Sparks key={`${l.wire.id}${i}`} at={p} />))}
          </Canvas>
        </Guard>
      </div>
      {!doc.parts.length && <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-mute">Add a part from the list on the left, and it shows up here.</p>}
      {running && snapshot?.starting && <p role="status" className="absolute top-14 left-1/2 -translate-x-1/2 rounded-md border border-danger bg-panel px-3 py-1.5 text-sm text-danger">Power dipped. Restarting…</p>}
      {running && spots.map(({ id }) => (
        <button key={id} ref={(el) => { if (el) keys.current.set(id, el); else keys.current.delete(id); }} className="sr-only focus:not-sr-only focus:absolute focus:top-14 focus:left-3 focus:z-10 focus:rounded-md focus:bg-raised focus:px-3 focus:py-1.5 focus:text-sm"
          onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) press(id); } }} onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") release(); }} onBlur={release} onClick={() => { press(id); setTimeout(release, 150); }}>{named(id)}</button>
      ))}
      {remotes.length > 0 && <div className="absolute bottom-14 left-3 z-10 grid w-64 max-w-[calc(100%-1.5rem)] gap-2 rounded-lg border border-line bg-panel p-3 shadow-xl"><p className="text-sm font-medium">Remote</p>{remotes.map((p) => <RemoteKeys key={p.id} id={p.id} />)}</div>}
      <div className="absolute bottom-3 left-3 flex rounded-md border border-line bg-panel p-0.5" role="group" aria-label="Look from">
        {(["top", "front", "side"] as const).map((v) => <button key={v} className="btn btn-bare h-8 px-2.5" onClick={() => eye.current?.look(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
      </div>
      <div className="absolute right-3 bottom-3 flex rounded-md border border-line bg-panel p-0.5">
        {([[Undo2, "Undo", undo, !past.length], [Redo2, "Redo", redo, !future.length], [Minus, "Zoom out", () => eye.current?.zoom(0.8)], [Plus, "Zoom in", () => eye.current?.zoom(1.25)], [Maximize, "Fit to screen", () => eye.current?.fit()]] as const).map(([Icon, label, run, off]) => <button key={label} className="btn btn-bare px-2" title={label} aria-label={label} disabled={off} onClick={() => run()}><Icon className="size-4" /></button>)}
      </div>
    </div>
  );
}
