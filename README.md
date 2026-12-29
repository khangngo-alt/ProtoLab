# ProtoLab

A browser lab for beginner engineering students. Wire an Arduino to parts on a breadboard, run real code on it, and find out what's wrong before anything burns.

## Run it

Needs Node 22.12 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The first run creates a local SQLite database and a random signing secret in `server/.env`. No accounts, keys or internet connection are needed after installing.

## What works today (milestones 1 to 3)

- A dashboard with a picture of every circuit, rename, duplicate, delete, and seventeen ready-made templates marked Beginner, Intermediate or Advanced
- Accounts, guest mode, and moving guest projects into an account
- Auto-save with undo/redo, and a warning when another tab changed the project
- Named checkpoints you can go back to. Restoring one saves your current version first
- Export and import whole projects (`.json`) and sketches (`.ino`)
- Arduino Uno, half-size breadboard, resistor, LED, pushbutton, 9V battery and an adjustable bench supply. Circuits also run with no board
- A multimeter with two probes: volts any time, ohms only while the simulation is stopped
- Knobs, switches, sensors, buzzers, displays, servos, motors, an Arduino Nano, LCD and OLED screens, and a tilt sensor, with their usual Arduino libraries
- A Signals tab that shows every pin over time, like a logic analyzer: PWM, echoes, and the bytes sent over Serial and I2C. It can stop at the exact moment a pin changes
- Snap-to-pin wiring, bendable wires, and breadboard continuity highlighting
- A Lab TA that coaches: it names the wire or part that's out of place, shows where it should go, moves it if you ask, and confirms when you've fixed it. Every suggestion is run through the circuit solver first
- A terminal where you type what the circuit should do ("blink the LED twice, then wait a second"). The TA writes the sketch to match your wiring, and runs it on your circuit before offering it. No AI service or API key; it knows LEDs, buttons and printing, and says so when it doesn't understand
- **Hide code**, for working on the hardware alone
- Safety checks: short circuits, missing or too-small LED resistors, overloaded pins, too much or backwards voltage, supplies that don't share a GND, floating inputs, and a missing `Serial.begin`
- Arduino C++ with a serial monitor and live pin highlighting

See [docs/design.md](docs/design.md) for the full plan.

## Supported Arduino C++

ProtoLab interprets a subset of Arduino C++. It isn't a chip emulator. Anything outside this list stops with an error on the right line; nothing is silently skipped.

- **Types:** `int` (16-bit, and it overflows like a real Uno), `long`, `byte`, `char`, `bool`, `float`, their unsigned and `uint8_t`-style forms, `String`, `const char*`, `enum`, and arrays
- **Statements:** functions, `if`, `for`, `while`, `do`, `switch`, `break`, `continue`, `return`, `const`, `static`, simple `#define`
- **Pins:** `pinMode`, `digitalWrite`, `digitalRead`, `analogRead`, `analogWrite`
- **Time:** `delay`, `delayMicroseconds`, `millis`, `micros`
- **Math:** `map`, `constrain`, `min`, `max`, `abs`, `random`, `randomSeed`, `round`, `sqrt`, `pow`, `sin`, `cos` and similar
- **Serial:** `begin`, `print`, `println`, `write`, `available`, `read`
- **Not yet:** libraries, `struct`, `class`, pointers, references, interrupts, `tone`

## Tests

```sh
npm test            # engine, storage and API
npm run typecheck
npm run e2e         # full flows in Google Chrome
```

## Layout

- `shared/` project format and API types
- `server/` Express API, Prisma and SQLite
- `client/src/circuit/` netlist, solver and rule checks
- `client/src/runtime/` C++ parser, compiler, virtual machine and simulation worker
- `client/src/parts/` one definition per part
- `client/src/ta/chat/` understands requests, writes sketches and proves them in the simulator
- `client/src/workbench/` canvas and editing
