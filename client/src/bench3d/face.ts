import type { Part } from "@protolab/shared";
import { useThree } from "@react-three/fiber";
import { createElement, useEffect, useMemo, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasTexture, LinearMipmapLinearFilter, PlaneGeometry, SRGBColorSpace } from "three";
import { defOf } from "../parts/registry";
import type { Snapshot } from "../runtime/simulation";
import { PartArt } from "../workbench/Scene";
import type { Slab } from "./models";

export type Region = Slab["region"];
/** Pixels for each unit of the drawing, unless that makes the picture too large for the graphics card. */
const SHARP = 5, LARGEST = 3000, EVERY_MS = 66;
const sharpness = (r: Region) => Math.min(SHARP, LARGEST / Math.max(r[2], r[3]));
/** The part of the drawing that a set of blocks shows between them. */
export function around(regions: Region[]): Region {
  const x = Math.min(...regions.map((r) => r[0])), y = Math.min(...regions.map((r) => r[1]));
  return [x, y, Math.max(...regions.map((r) => r[0] + r[2])) - x, Math.max(...regions.map((r) => r[1] + r[3])) - y];
}
/** A flat sheet showing one region of a picture that covers `all`. */
export function sheet(region: Region, all: Region, lie: "flat" | "stand"): PlaneGeometry {
  const g = new PlaneGeometry(region[2] / 10, region[3] / 10), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (region[0] - all[0] + uv.getX(i) * region[2]) / all[2], 1 - (region[1] - all[1] + (1 - uv.getY(i)) * region[3]) / all[3]);
  if (lie === "flat") g.rotateX(-Math.PI / 2);
  return g;
}

/** A part's own drawing as a picture, kept up to date while the project runs. `done` is called once the first picture is there. */
export function useFace(part: Part, all: Region | null, snap: Snapshot | null | undefined, running: boolean, done: () => void): CanvasTexture | null {
  const invalidate = useThree((s) => s.invalidate), still = defOf(part.type).isBreadboard;
  const box = all?.join();
  const kit = useMemo(() => {
    if (!all) return null;
    const canvas = document.createElement("canvas"), k = sharpness(all); canvas.width = Math.ceil(all[2] * k); canvas.height = Math.ceil(all[3] * k);
    const texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace; texture.anisotropy = 8; texture.minFilter = LinearMipmapLinearFilter;
    return { canvas, texture };
  }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => kit?.texture.dispose(), [kit]);
  // A breadboard has hundreds of holes and never changes, so its drawing is made only once.
  const look = still ? null : snap, art = useMemo(() => (all ? renderToStaticMarkup(createElement(PartArt, { part, snap: look, running: !still && running })) : ""), [part, look, running, still, box]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useRef({ want: "", shown: "", busy: false, alive: true, done }); now.current.done = done;
  useEffect(() => { const n = now.current; n.alive = true; return () => { n.alive = false; }; }, []);
  useEffect(() => { now.current.shown = ""; }, [kit]);
  useEffect(() => {
    if (!kit || !all) return;
    const n = now.current; n.want = art;
    const draw = async () => {
      if (n.busy) return;
      n.busy = true;
      // Only the newest drawing matters. Ones that came while the last was being made are skipped.
      while (n.alive && n.shown !== n.want) {
        const next = n.want, [x, y, w, h] = all, { canvas, texture } = kit, image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="${x} ${y} ${w} ${h}" font-family="system-ui, sans-serif">${next.replaceAll("var(--font-mono)", "ui-monospace, Menlo, Consolas, monospace")}</svg>`)}`;
        try { await image.decode(); } catch { /* It keeps the picture it had. */ n.shown = next; break; }
        if (!n.alive) break;
        const c = canvas.getContext("2d")!; c.clearRect(0, 0, canvas.width, canvas.height); c.drawImage(image, 0, 0, canvas.width, canvas.height);
        n.shown = next; texture.needsUpdate = true; invalidate();
        await new Promise((go) => setTimeout(go, EVERY_MS));
      }
      n.busy = false; if (n.alive) n.done();
    };
    void draw();
  }, [art, kit, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps
  return kit?.texture ?? null;
}
