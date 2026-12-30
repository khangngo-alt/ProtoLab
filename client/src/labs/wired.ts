import type { ProjectDoc } from "@protolab/shared";
import { readRig } from "../circuit/hardware";
import { ideaOf } from "../planner/ideas";
import { planCode } from "../planner/make";
import { hasBoard, kitOf } from "./boards";
import { labOf } from "./labs";

/** A step's finished program, written for the pins this student's wires are really in. */
export function codeFor(doc: ProjectDoc, step: string): string | undefined {
  if (!hasBoard(doc)) return undefined;
  const idea = ideaOf(doc.lab?.id); if (idea) return planCode(idea, doc);
  const kit = kitOf(doc), rig = readRig(doc), name = (n: number | undefined, or: string) => (n === undefined ? or : kit.board.nameOf(n)), { pins } = kit;
  const knob = rig.dials.find((d) => d.kind === "knob"), dims = rig.lamps.find((l) => kit.board.nameOf(l.pin) in kit.board.pwm);
  const wired = {
    led: name(rig.lamps[0]?.pin, pins.led), dimmed: name(dims?.pin, pins.dimmed), button: name(rig.buttons[0]?.pin, pins.button), buzzer: name(rig.buzzers[0]?.pin, pins.buzzer),
    knob: knob?.at ?? name(knob?.pin, pins.knob), trig: name(rig.sonars[0]?.trig, pins.trig), echo: name(rig.sonars[0]?.echo, pins.echo),
  };
  return labOf(doc.lab?.id)?.steps({ ...kit, pins: wired }).find((s) => s.id === step)?.code;
}
