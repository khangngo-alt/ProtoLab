# ProtoLab: a Lab TA that coaches, then Milestone 2

## Context

M1 works: you wired an LED and resistor and it lit. Your feedback is that the Lab TA only reports problems. You want it to act like a person looking over your shoulder: "you put that wire in the wrong place, try over here."

Today the TA only notices circuits that are *dangerous*. If a wire is one row off and the LED simply never lights, it says "No problems found", which is the worst answer for a beginner. So this needs new detection as well as friendlier wording.

**Decisions**
- **TA style:** point, then help. It says what you did and where, then lets you try, with "Show me where" and "Move it for me" as backup.
- **Order:** TA first, push it, then go straight on to M2.
- **Sign-in:** later, with Supabase (stays in M7). Guest mode covers you until then.

The full roadmap remains in `docs/design.md`.

## Part 1: The coaching TA

What it should sound like:

> **Your black wire is one row off.** It's in row 15, but the LED's short leg is in row 14. Those rows aren't connected, so current has no way back to GND.
> [Show me where] [Move it for me] [Why?]

After you fix it: "That's it. The LED now has a complete loop from pin 13 to GND."

### Finding the mistake (new `client/src/circuit/coach.ts`)

1. **Notice what can't work**, using the trial runs `checkCircuit` already does (`circuit/rules.ts`): an LED that no pin or supply can light, a button that never changes a pin, a part with both legs in the same row, a leg connected to nothing.
2. **Try small corrections:** move one wire end to a nearby row or pin, shift or flip one part, add one missing wire. Run each through the existing solver.
3. **Suggest only what the solver proves works** and adds no new warning, closest correction first. The TA therefore never recommends a move that fails. If two are equally good, it offers both. If none works, it says where the path breaks rather than guessing.

It also compares wiring with code: "Your code blinks pin 13, but this wire is in pin 12." It offers both cures: move the wire or change the number. The compiler (`runtime/cpp/compile.ts`) will report which fixed pin numbers a sketch uses; pins it can't work out in advance are left alone.

### Behaving like a person

- **Doesn't interrupt.** Unfinished isn't wrong. It waits for a pause of about 2 seconds or for Run, and describes missing pieces as a next step, not a mistake. Dangerous wiring is still flagged immediately.
- **One thing at a time,** most important first, with "2 more things to look at" below.
- **Remembers this session.** It confirms when a change fixes something, and says so when a new attempt has a different problem.
- **Critiques the work, not the person,** and mentions what is already right: "The resistor is in the right spot."
- **"Why?"** opens the concept, reusing the Ohm's Law panel and adding rows, rails and complete loops.

### On the bench

- "Show me where" pulses the target hole and draws a dashed ghost of the corrected wire or part (new overlay in `workbench/Scene.tsx`).
- "Move it for me" goes through `edit()` in `useProject.ts`, so Undo works.
- Existing warnings get the same voice and buttons, including exact places: which wire causes the short, which leg is backwards.

**Files:** new `circuit/coach.ts` and `ta/useCoach.ts` (timing and memory); rewrite `ta/TaPanel.tsx`; extend `rules.ts`, `fixes.ts`, `Scene.tsx`, `Workspace.tsx`.

This is still rule-based, so it can't answer typed questions. That is the browser AI in M6, which will use these same verified findings.

**Then:** commit on branch `ta-coach`, push, and continue.

## Part 2: Milestone 2, dashboard and lab tools

**Dashboard**
- Picture of each circuit, drawn from its saved parts and wires with the existing `Scene`, so it is never out of date. The project list returns the layout without the code.
- Rename, duplicate, delete, and the board badge.
- **Start from template:** Blink, Button and LED, Fading LED, Traffic light.
- **Import project** (`.json`), validated with the existing `ProjectDocSchema`, with a clear message for a bad file.

**In a project**
- Export the project (`.json`) or sketch (`.ino`); import `.ino` by button or drag and drop. Replacing code can be undone.
- Named checkpoints with restore. Restoring first saves the current state, so nothing is lost. The `Snapshot` table exists; this adds its API routes (`server/src/app.ts`) and a guest version (`storage/guest.ts`, limited to 20 per project).

**Lab tools**
- 9V battery and bench power supply with adjustable voltage and current limit.
- Multimeter with two probes you place on any pin: volts while running or stopped, ohms only with power off, as in real life.
- New TA checks: supplies without a shared GND, 9V into a 5V pin, a battery shorted.
- `rules.ts` and `simulation.ts` currently assume the Uno is the only power source. They need to handle several, including circuits with no board.

Undo/redo was planned here but already shipped in M1. `.py` import moves to M4, when Python can run.

**Then:** push branch `m2-dashboard-tools`, built on `ta-coach`, and stop for you to try it.

## Git

Nothing is merged for you. `main` still holds only the README and design, so merge in order: `m1-working-slice`, `ta-coach`, `m2-dashboard-tools`. I'll give you the pull request link for each.

## Verification

- **Coach tests, written first:** a set of deliberately broken circuits (wire one row off, wrong side of the centre gap, rail with no power, both legs in one row, backwards LED, wrong pin for the code, missing GND), each with the expected advice. Every suggested move is applied and must make the circuit work.
- **No false alarms:** correct circuits and half-built ones get no criticism. All M1 circuits stay clean.
- **Speed:** the correction search must not make dragging or typing stutter; it runs only after a pause and is timed in a test.
- **M2 tests:** export then import gives an identical project; bad files are refused; checkpoints restore exactly and are private to their owner; meter readings match hand calculations; two-supply circuits.
- **Browser (Chrome):** misplace a wire, read the advice, use "Show me where", fix it by hand, get the confirmation; again with "Move it for me" and Undo; templates, checkpoints and the multimeter. All existing flows must still pass.
- **By eye:** I read every TA message aloud-style for tone and review screenshots before each push.
