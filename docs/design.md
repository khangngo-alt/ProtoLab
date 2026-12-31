# ProtoLab: build plan

## Context

Beginner engineering students learn hardware by making mistakes, and mistakes cost parts. ProtoLab is a browser lab where they wire boards and components, run real Arduino/Python-style code against the circuit, and get told *why* something is wrong before anything "burns".

The local folder and `github.com/khangngo-alt/ProtoLab` are both empty, so everything here is new.

**Your decisions**
- **AI help:** completely free, with no API key and no built-in AI model. A "Copy for Gemini" button gives students a ready-made question about their own project. The rule-based TA always works without it.
- **No account needed:** visitors land straight in the lab as guests. Signing in is optional, for having projects on several devices.
- **Delivery:** a working slice first. I stop there for you to try it, then expand.
- **Git:** commit locally, push a branch at each milestone.

## What "simulation" means here

- Code runs in an **interpreter for a documented subset** of Arduino C++ and Python, not a chip emulator. Unsupported syntax or libraries give an error with a line number; they are never silently skipped.
- Circuits are solved for voltage and current with simplified part models. This is good for teaching, not a replacement for SPICE.
- The Raspberry Pi 4 is its GPIO header plus Python, not Linux.

## Architecture

npm workspaces, with one root `npm run dev` (`concurrently`).

```
shared/   project-file schema (Zod), API types
server/   Express 5, Prisma + SQLite, auth, projects, snapshots, lab progress
client/src/
  parts/      one file per part: SVG, pins, electrical model, sim behaviour, explanation
  circuit/    netlist, solver, rule checks       (pure TypeScript, no React)
  runtime/    C++ and Python front ends, VM, hardware libraries (Web Worker)
  workbench/  SVG canvas, wires, breadboard, multimeter
  editor/     Monaco, serial monitor, plotter, signals
  ta/         TA panel, knowledge base, Copy for Gemini
  labs/  planner/  auth/  dashboard/  storage/
```

| Area | Choice | Reason |
|---|---|---|
| Canvas | Custom SVG on a 0.1-inch grid | Exact pin snapping and per-hole highlighting; React Flow is made for node graphs |
| Parts | One `PartDefinition` registry | Library, canvas, solver, TA and labs all read the same data |
| Netlist | Union-find over wires, breadboard strips and part internals | Also drives continuity highlighting |
| Solver | Nodal analysis, iterated for LEDs; time-stepped for capacitors | Yields real currents, so warnings come from numbers rather than wiring patterns |
| Code | Own small C++ and Python parsers, each with its own compiler and resumable VM. They were planned to share one instruction form, but the C++ one carries fixed Arduino number types, which would give wrong answers in Python. `@lezer/cpp` was tried and rejected: it parses `a = b ? 1 : 2` as `(a = b) ? 1 : 2` | The simulator drives both the same way; `delay()` and infinite loops cannot freeze the page |
| Time | Virtual clock with a seeded random source | Repeatable runs and tests |
| Buses | I2C/SPI at transaction level, only if the pins are truly wired and the address matches | Miswired SDA/SCL fails as it would in life |
| State | Zustand with undo/redo; simulation state kept separate | Running never dirties a saved project |
| Storage | `ProjectStore` and `AuthProvider` interfaces: API, guest `localStorage`, Supabase | Guest mode and Supabase need no special cases elsewhere |

**Version constraints found**
- npm's latest `prisma` is 8.0.1, but `@prisma/client` and the SQLite adapter are at 7.10.1. Pin all three to **7.10.1**, with the URL in `prisma.config.ts`.
- Confirm the adapter's `better-sqlite3` 12.x installs on your Node 26 first. If it doesn't, stop and tell you before changing the stack.
- Bundle Monaco and fonts locally; Monaco's React wrapper loads from a CDN by default, which would break offline use.

**Accounts and saving**
- bcrypt password hashes; JWT in an `httpOnly`, `SameSite` cookie; login rate limiting; ownership checked on every project route. The JWT secret is generated into a git-ignored `.env` on first run.
- Tables: `User`, `Project`, `Snapshot`, `LabProgress`.
- Auto-save is debounced and carries a revision number, so a second tab gets a conflict prompt instead of overwriting work.
- Creating an account offers to import guest projects.

## Virtual Lab TA

1. **Rule checks (always on).** Each finding has a severity, affected pins and wires, measured values, a plain explanation and, where safe, a one-click fix. Covers shorts, LED overcurrent, 5V into 3.3V pins, pin current limits, floating inputs, missing common ground, reversed polarity, and code using a pin that isn't wired. Shorts pause the simulation.
2. **Explain This (always on).** Written content per part and pin: purpose, why it goes there, uses, pinout, starter code.
3. **Copy for Gemini (M6).** A button that copies a ready-made question to paste into Gemini or any other AI.
   - It holds the board, parts, wiring, code, what the TA has found, and what the student wants to do.
   - The student sees the text before copying it. ProtoLab sends nothing itself, and names and email addresses are never included.
   - The answer comes back as code the student pastes in. The rule checks and the simulator still judge it like any other code.

## Milestones

Each ends with passing tests, a check in a real browser, and a pushed branch.

**M1: Working slice, then stop for your review**
- Scaffold, SQLite, register/login/guest, basic dashboard, auto-save.
- Resizable three-pane workspace in the dark slate style.
- Uno, half breadboard, resistor with live colour bands, LED, pushbutton.
- Wiring with snapping, bend points and colours; continuity highlighting; pin tooltips.
- Netlist, solver, and the short-circuit, LED-resistor and overcurrent warnings.
- C++ core: `pinMode`, `digitalWrite`, `digitalRead`, `analogWrite`, `delay`, `millis`, `Serial`. Serial monitor and live pin highlighting.
- *Done when:* a new user wires and runs Blink, removes the resistor and gets the warning, then reloads and finds everything saved.

**M2: Full dashboard and tools.** Thumbnails, rename/duplicate/delete, templates, `.json`/`.ino`/`.py` import and export, named checkpoints and restore, undo/redo, multimeter, bench supply, 9V battery.

**M3: Remaining Arduino parts.** Built in three stages, each with its own TA safety warnings, wiring advice and terminal phrases.
- **3A Basics:** Nano, full breadboard, potentiometer, slide switch, capacitor, LDR, RGB LED, 7-segment and both buzzers. Any-board support, a solver that follows capacitors over time, on-canvas controls, sound and a serial plotter. Knob and switch positions are saved with the project; light level is live only.
- **3B Motion and sensing:** servo, DC motor + L298N, HC-SR04, DHT11/22 and PIR, with the Servo and DHT libraries, `pulseIn()`, motors that draw realistic current, and a board that restarts when overloaded. Sensors are controlled on the bench, beside each part, and those settings are live only. The TA terminal knows all of them. Templates: parking sensor, knob-controlled servo, motion alarm, temperature fan.
- **3C Screens and tilt:** 16x2 LCD (I2C and 16-pin), 128x64 OLED and MPU6050 tilt sensor, with the LiquidCrystal, LiquidCrystal_I2C, Adafruit SSD1306/GFX, Adafruit MPU6050 and Wire libraries. I2C parts share A4 and A5 and answer by address. The TA finds swapped SDA/SCL, wrong or shared addresses, contrast, RW, and pins that don't match the code. The terminal writes to screens, reads tilt and finds I2C addresses. Templates: weather screen, distance display, tilt level, reaction game. Every template carries a level (Beginner, Intermediate, Advanced) for how hard it is to wire. On the bench, plug-in screens stand above their pins, so the holes below stay reachable; a real one would cover them.
- **3D Logic analyzer:** a Signals tab with a row for every wired or used pin. Zoom from 1 µs to 0.5 s a square, pause, scroll back, measure a pulse, stop on a chosen change, and read Serial and I2C bytes. The simulator records into `runtime/signals.ts`; PWM and bytes are stored as single entries and drawn out bit by bit, so 20 seconds of history stay small. The terminal answers "what is pin 9 doing?" from a real run. Edges are clean: no bounce or noise.

**M4: Python and 3.3V boards**, in three stages, each tried before the next.
- **4A Python on the Pico (built):** boards describe themselves in `parts/types.ts` (language, pins, voltage, current), so rules, simulator and TA ask the board instead of assuming an Uno. Python has its own reader, compiler and VM in `runtime/python/`, checked against Python 3. `circuit/voltChecks.ts` uses solved voltages, so a correct divider passes and a wrong one doesn't; a pin run at 5V is dead until the next Run. The terminal writes MicroPython for every phrase it knows in C++, tested on the student's circuit. Swapping boards swaps the code and keeps the old one. Templates: Pico blink, Pico dimmer, Safe distance sensor, Pico weather screen.
- **4B ESP32 (built):** the 30-pin DevKit V1. A board can list several languages; `specOf` in `circuit/board.ts` gives the board as its showing language sees it, and `speak` in `lib/starter.ts` switches, keeping one file per language. `runtime/cpp/target.ts` holds what differs between chips for C++ (int size, constants, functions, libraries). `circuit/espChecks.ts` has the pin rules. A touch pad part, four templates, and every terminal phrase proven in both languages. No Wi-Fi yet. GPIO0 isn't brought out on this board, so it needs no rule. Advice is applied only to the project it was worked out for.
- **4C Raspberry Pi 4 (built):** the 40-pin header beside the breadboard, and no analog pins. The Python VM has two flavours, MicroPython and ordinary Python; `runtime/python/pi.ts` holds the Pi's libraries (`gpiozero`, `RPi.GPIO`, DHT, LCD, OLED, MPU6050). An MCP3008 part answers over the SPI wires that are really there, with readings from the solver. `circuit/piChecks.ts` has the Pi's rules: analog parts on a pin, header positions mixed up with GPIO numbers, `setmode`, the chip's wiring, and Python written for the other kind of board. The terminal writes gpiozero (`ta/chat/piWriter.ts`). A Pico and a Pi also warn when all pins together give more than about 50 mA. Undo now takes back code that a one-click fix rewrote, unless you typed since. Templates: Pi blink, Pi traffic light, Pi parking helper, Pi knob dimmer.

**M5: Teaching**, in three stages, each planned and tried before the next.
- **5A Guided Labs (built):** Light an LED, Make it blink, Button light, Dimmer knob and Parking alarm, on all five boards, with C++ or Python on the ESP32. `labs/labs.ts` holds the steps, and `labs/boards.ts` the pins and voltage per board. `labs/wiring.ts` answers one question, "what does this circuit still need?". A wiring step is done when the answer is nothing, and `labs/show.ts` draws the answer when asked. Steps with code run the student's program out of sight in `labs/labs.worker.ts` and watch the LEDs, buzzer and serial text, so any correct wiring or code counts. The last hint of a code step shows a finished program for the student's own pins (`labs/wired.ts`), to add with one click, copy, or type: this is an electronics simulator, so not knowing code mustn't stop anyone. Ticks follow the bench: removing something reopens its step and the code steps after it, and code is held to the furthest step it really does. A finished lab stays finished. Tests follow the help from start to finish for every lab, board and language. A lab is a normal project with a `lab` field; progress is saved per user (`/api/labs`) or in the browser, and moves into a new account.
- **5B Explain This (built):** a page for each of the 33 parts and boards: what it's for, how to wire it with the student's board, common mistakes, a working example, and folded away, how it works inside, every pin, and tips for real life. `explain/pages.ts` holds the words, `explain/wiring.ts` the wiring per board and language, and `explain/examples.ts` a short recipe per part. Recipes are laid out by `labs/place.ts` (shared with the labs' "Show me where") and their code comes from the terminal's writer, a lab or a template. The page opens from the parts list, a selected part, a lab step, the terminal ("what is a capacitor?", "how do I wire a servo?") and a searchable Parts library on the dashboard. "Try it in a new project" leaves the student's own project alone. Tests run every example on every board that offers it, compare it with the wiring text, and build each mistake the TA is said to spot. A new part without a page fails the tests.
- **5C Project Planner (built):** a goal in the student's own words becomes a plan: one sentence, the parts, the wiring for their board, and two buttons, *Build it step by step* and *Open it finished*. It's on the dashboard and in the terminal. A plan is one thing to notice and one thing to do, described once each in `planner/ideas.ts`, so they mix freely. `planner/recipe.ts` holds the shared building pieces (Explain This uses them too), `planner/make.ts` builds the finished project, and `planner/steps.ts` turns a plan into steps for the Guided Labs system. The last step passes for any program that does the job. `planner/understand.ts` reads the goal from written word lists, with no AI. It keeps the half it understood, names parts ProtoLab lacks and offers the closest project, and says so when it can't tell. The soil moisture sensor came with this stage. Tests build and run every combination on every board and language. Not in it: noticing two things at once, and screen messages that wait for an event.

**M6: Copy for Gemini (built).** An *Ask Gemini* button in every project opens a window with two halves. *Ask* writes the question: what the student wants, the board, the parts with their values, the wiring as connections, the code, any error or Lab TA warning, and what the simulator can run. *Paste the answer* finds the program in Gemini's reply, runs it on the student's circuit in a worker and says what it did, then adds it with one click. Code that fails gets a follow-up question to copy. The terminal offers it when it doesn't understand, and so does a code error. ProtoLab never contacts Gemini. `gemini/describe.ts` puts a circuit into words, `gemini/question.ts` writes the text, `gemini/limits.ts` lists what each board can run, `gemini/answer.ts` finds the code and `gemini/try.ts` tests it. Not in it: applying wiring changes that Gemini suggests. This replaces the built-in browser AI.

**M7: Going online, Supabase and polish.** In three stages. *7A (built):* everyone starts as a guest on the dashboard, with a welcome until they have a project; backups; and a files-only site on Cloudflare Workers static assets (`wrangler.jsonc`, `client/public/_headers`), built with `VITE_ACCOUNTS=online`, so it never calls our own server. A tab left open during an update saves and reloads (`lib/update.ts`). A visitor who arrives during one gets a short wait instead of a blank page (`public/boot.js`), and a part that can't load says so without taking the rest down (`lib/LoadGuard.tsx`). *7B (built):* optional Google sign-in and saving through Supabase, on when the build has `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`. `supabase/migrations` holds the tables and every rule about who may reach what, tested in real Postgres (PGlite). `storage/supabase.ts` is a third `ProjectStore`, and all three pass the same tests (`test/stores.test.ts`). `auth/google.ts` signs in and brings the open project along; a guest's browser never loads it. *7C:* accessibility, speed and small screens. The original outline: open straight into the lab as a guest, with a small "Sign in to save everywhere" button in place of the sign-in page. Put the site on a free host (Cloudflare Pages suggested). Say plainly that guest projects live in one browser, and make exporting them easy. Supabase implementation, SQL migration with row-level security, env switch; accessibility and performance pass; README with the supported code subset. Testing Supabase live needs a project from you; without one I will report it as untested. *7C (built):* `e2e/polish.spec.ts` runs axe on every main screen. `workbench/WireList.tsx` is the bench as a list, for working without a mouse. `workbench/Bench.tsx` shows a phone a page instead of the bench. The simulator, planner and part pages load when they're needed (`circuit/ids.ts` is separate for that reason), and the dashboard draws its top first. `share.png` and the tags in `index.html` make the preview of a shared link.

## Git

- `git init`, add the remote, and push a small first commit to `main` to confirm your GitHub login works. Then one branch per milestone.
- The repo is publicly viewable. Before the first commit I'll check which email git would publish, and ask you if it is a personal address.
- `gh` isn't installed, so I'll give you the GitHub link for opening each pull request.
- Save this design in the repo as `docs/design.md`.

## Verification

- **Unit (Vitest), written before the code:** breadboard continuity, netlist, solver against hand-calculated circuits (5V, 220Ω, red LED at about 2V gives about 14 mA), every rule with a triggering and a non-triggering circuit, VM timing, C++ integer behaviour, Python semantics.
- **API:** auth, one user cannot read another's project, revision conflicts, snapshot restore.
- **Lab fixtures:** each lab's reference solution must run and pass its own steps; each starter must not.
- **End to end (Playwright, installed Chrome):** the M1 "done when" flow, guest-to-account import, auto-save, and each lab.
- **Copy for Gemini:** the copied text matches the circuit and code for every template, on every board, and holds no personal details.
- **By hand:** `npm install && npm run dev` from a fresh clone, plus screenshots reviewed at each milestone.
