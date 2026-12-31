# ProtoLab

A browser lab for beginner engineering students. Wire an Arduino, a Raspberry Pi Pico, an ESP32 or a Raspberry Pi 4 to parts on a breadboard, run real code on it, and find out what's wrong before anything burns.

**Try it: [protolab.khang-ngo.workers.dev](https://protolab.khang-ngo.workers.dev)**. It's free, and you don't need an account.

## Run it

Needs Node 22.12 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The first run creates a local SQLite database and a random signing secret in `server/.env`. No accounts, keys or internet connection are needed after installing.

## Put it online

The public site is only files: the simulator, the Lab TA and the terminal all run in the visitor's browser, so there is no server to pay for. It runs on Cloudflare's free plan.

1. Make a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Open **Workers & Pages**, choose **Create**, then connect GitHub and pick this repository.
3. Name it `protolab`, the same as `name` in `wrangler.jsonc`.
4. Set the build command to `npm run build:online` and the deploy command to `npx wrangler deploy`. Leave the root folder as it is.
5. Set the production branch to `main`, turn off builds for other branches, and deploy.

The address is `protolab.<your account>.workers.dev`. After that, every push to `main` updates the site. Visitors are guests: their projects stay in their own browser.

**Your own copy:** fork this repository and follow the same steps. Then:

- Add a build variable `VITE_SITE_URL` with your site's address, so shared links show the right picture.
- In `client/index.html`, remove the `google-site-verification` line or replace it with your own.
- In `client/src/auth/Privacy.tsx`, change the contact link to yours.

### Add accounts (optional)

People can then sign in with Google and open their projects on any computer. It uses Supabase's free plan. Until you do this, the site works for guests as before. Button names on these sites change now and then.

**1. Supabase**

1. Make a free account at [supabase.com](https://supabase.com) and create a project. It asks for a database password: keep it to yourself, because ProtoLab never needs it.
2. Open **SQL Editor**, paste all of [`supabase/migrations/20261230000000_protolab.sql`](supabase/migrations/20261230000000_protolab.sql), and press **Run** once. It should say it succeeded. If Supabase warns that a query is destructive, that's the part that takes away everyone's access before giving back only what's needed.
3. Under **Authentication**, find **URL Configuration**. Set **Site URL** to your site's address, and add the same address with `/` at the end to **Redirect URLs**.
4. Under **Authentication**, find the sign-in providers. Turn **Email** off, so Google is the only way in. Open **Google** and copy its **Callback URL** for the next part.

**2. Google**

1. Open [Google Cloud Console](https://console.cloud.google.com), create a project, and find **Google Auth Platform** (also called the OAuth consent screen).
2. Fill in the app name, a support email that you don't mind people seeing, and **External** as the audience. 
   Then open **Branding** and fill in the home page (your site's address), the privacy policy link (the same with `/privacy`) and, under **Authorized domains**, `<your account>.workers.dev`. Leave the logo and the terms link empty. **Publish app** stays grey until these are saved.
3. Create a client of type **Web application**. Under **Authorized JavaScript origins** add your site's address. Under **Authorized redirect URIs** paste the Callback URL from Supabase.
4. With the copy buttons, not by selecting the text, copy the client ID and client secret into Supabase's Google provider page, turn it on and save. The ID starts with a number and ends in `.apps.googleusercontent.com`, with no `http://` or spaces. They go nowhere else.
5. Under **Audience**, choose **Publish app**, so anyone can sign in.
6. If Google says the home page isn't registered to you, open [Search Console](https://search.google.com/search-console), add your address as a **URL prefix**, and choose **HTML tag**. Put that line in `client/index.html` in place of the one there, push it, and press **Verify** once the site has updated. Then check the branding again and press **Publish branding**.

**3. Cloudflare**

1. In Supabase, open **Connect** or **Settings > API Keys** and find the project URL and the **publishable** key, which starts with `sb_publishable_`.
2. In Cloudflare, open the `protolab` project, then **Settings**, and find **Build variables and secrets** at the bottom of the **Builds** section. The other **Variables and secrets** list is not the right one. Add `VITE_SUPABASE_URL` with the project URL, and `VITE_SUPABASE_KEY` with the publishable key.
3. Start a new build. The button **Sign in to save everywhere** appears on the site.

The publishable key is meant to be public; the database rules are what protect people's projects. Never use a **secret** key here. The build stops if it finds one.

**If signing in fails** with "Google couldn't sign you in", the client secret in Supabase is probably wrong. Add a new secret in Google, paste it into Supabase and save.

**Good to know:** Supabase pauses a free project after about a week with little use. It emails you first, and you can start it again from its dashboard. Meanwhile, guests aren't affected.

## What works today (milestones 1 to 7)

- Opens straight into the lab as a guest, with a running circuit and a first lab for new visitors
- Optional Google sign-in on the public site, to open projects and lab progress on any computer. The project you're in comes along, and you can delete your account and everything in it yourself
- Works from the keyboard: **Parts and wires** on the bench lists the whole circuit, so you can place parts, connect pins and hold buttons down without a mouse
- The dashboard, plans and part pages work on a phone. The bench needs a computer or a tablet
- Download one project, or all of them in one backup file with checkpoints and lab progress. **Import project** reads both, on any computer

- Five Guided Labs for beginners: Light an LED, Make it blink, Button light, Dimmer knob and Parking alarm, on any of the five boards. Each step checks what your circuit and code really do, and help goes from a hint to a drawing on the bench, or finished code you can add with one click
- Project Planner: type what you want to make, like "a night light" or "tell me when my plant is thirsty", and get the parts, the wiring for your board and the code. Build it step by step or open it finished. It's on the dashboard, and in the terminal ("I want to make a burglar alarm")
- Ask Gemini: copies a ready-made question with your parts, wiring and code, to paste into Gemini or another AI with your own account. Paste the answer back, and ProtoLab runs the code on your circuit before you add it. Nothing is sent by ProtoLab itself
- Shopping: a tab that lists every part on the bench with an estimated US price range and a total, and saves it as a spreadsheet (`.csv`)
- Explain This: a page for every part, with wiring for your board, common mistakes and a working example you can open and change. Find them in the Parts library on the dashboard, beside each part on the bench, or by asking the terminal "what is a capacitor?".
- A dashboard with a picture of every circuit, rename, duplicate, delete, and 33 ready-made templates marked Beginner, Intermediate or Advanced
- Accounts, guest mode, and moving guest projects into an account
- Auto-save with undo/redo, and a warning when another tab changed the project
- Named checkpoints you can go back to. Restoring one saves your current version first
- Export and import whole projects (`.json`) and code (`.ino` or `.py`)
- Share a project with a link or a QR code. The project is inside the link, so nothing is uploaded
- Arduino Uno, half-size breadboard, resistor, LED, pushbutton, 9V battery and an adjustable bench supply. Circuits also run with no board
- A multimeter with two probes: volts any time, ohms only while the simulation is stopped
- Knobs, switches, sensors, buzzers, displays, servos, motors, an Arduino Nano, LCD and OLED screens, and a tilt sensor, with their usual Arduino libraries
- AA battery packs, a transistor, a buck converter, a stepper motor with its driver, and a remote control you press on the screen
- Schematic: switch the bench to a proper circuit diagram of the same project, with standard symbols. Add, wire, move and delete parts in either view, and save the diagram as a picture
- 3D: see the same project as a model you can turn and zoom. While it runs, LEDs light up what's around them, motors turn, screens show their text, and mistakes smoke or spark. Drag parts in, click pins to wire them, and turn knobs and sliders there too
- Shapes in 3D: plates, project boxes, wheels and arms in millimetres, with holes for screws and plugs. See which parts don't fit and cut a hole for them, bring in STL and OBJ models, and save your own shapes as STL for a 3D printer. Part sizes are approximate, so leave about 1 mm to spare
- Moving shapes: drag a wheel or an arm onto a motor and it turns with it. Lift shapes with the arrow above them, and raise parts on a block. Fix a board, a breadboard or a motor to a plate, and they move together
- A Signals tab that shows every pin over time, like a logic analyzer: PWM, echoes, and the bytes sent over Serial and I2C. It can stop at the exact moment a pin changes
- Snap-to-pin wiring, bendable wires, and breadboard continuity highlighting
- A Lab TA that coaches: it names the wire or part that's out of place, shows where it should go, moves it if you ask, and confirms when you've fixed it. Every suggestion is run through the circuit solver first
- A terminal where you type what the circuit should do ("blink the LED twice, then wait a second"). The TA writes the sketch to match your wiring, and runs it on your circuit before offering it. No AI service or API key; it knows LEDs, buttons, sensors, sound, motors and screens, in C++ or Python, and says so when it doesn't understand
- **Hide code**, for working on the hardware alone
- Safety checks: short circuits, missing or too-small LED resistors, overloaded pins (one, or all of them together), too much or backwards voltage, supplies that don't share a GND, floating inputs, and a missing `Serial.begin`
- Arduino C++ with a serial monitor and live pin highlighting
- A Raspberry Pi Pico that runs MicroPython. "New project" asks which board you have, and swapping boards on the bench swaps the code too
- An ESP32 DevKit that runs Arduino C++ or MicroPython. A switch above the code changes language, and each one keeps its own code
- A touch pad you press and hold, and advice about the ESP32's special pins: the ones that can only read, have no pull-up, or can stop the board starting
- A Raspberry Pi 4 with its 40-pin header, programmed with `gpiozero` or `RPi.GPIO`. The Lab TA spots the two ways of counting its pins being mixed up, and says when a program ended and let go of its pins
- An MCP3008 chip, so a Raspberry Pi can read knobs and light sensors
- 3.3V safety: a warning before Run when 5V would reach a Pico, ESP32 or Raspberry Pi pin, and two resistors that fix it. Run it anyway and that pin is dead until the next Run

See [docs/design.md](docs/design.md) for the plan behind milestones 1 to 7, and [docs/expansion.md](docs/expansion.md) for what comes next.

## Supported Arduino C++

ProtoLab interprets a subset of Arduino C++. It isn't a chip emulator. Anything outside this list stops with an error on the right line; nothing is silently skipped.

- **Types:** `int` (16-bit on an Uno or Nano and 32-bit on an ESP32, and it overflows like the real one), `long`, `byte`, `char`, `bool`, `float`, their unsigned and `uint8_t`-style forms, `String`, `const char*`, `enum`, and arrays
- **Statements:** functions, `if`, `for`, `while`, `do`, `switch`, `break`, `continue`, `return`, `const`, `static`, simple `#define`
- **Pins:** `pinMode`, `digitalWrite`, `digitalRead`, `analogRead`, `analogWrite`
- **Time:** `delay`, `delayMicroseconds`, `millis`, `micros`
- **Math:** `map`, `constrain`, `min`, `max`, `abs`, `random`, `randomSeed`, `round`, `sqrt`, `pow`, `sin`, `cos` and similar
- **Serial:** `begin`, `print`, `println`, `write`, `available`, `read`
- **Sound:** `tone`, `noTone`
- **Libraries:** `Servo`, `DHT`, `Wire`, `LiquidCrystal`, `LiquidCrystal_I2C`, `Adafruit_SSD1306`, `Adafruit_GFX`, `Adafruit_MPU6050`, `Stepper`, `IRremote` (version 4: `IrReceiver`)
- **ESP32 only:** `touchRead`, `analogReadMilliVolts`, `analogReadResolution`, `ledcAttach`, `ledcWrite` and their relatives from version 3 of the Arduino core, `ESP32Servo`, and `Wire.begin(sda, scl)`. `analogRead` gives 0 to 4095
- **Not yet:** `struct`, `class`, pointers, references, interrupts
- **Not on the ESP32 yet:** Wi-Fi, Bluetooth, the second core, deep sleep and the analog outputs. Each gives a message on the right line

## Supported Python

The Pico and the ESP32 run a documented part of MicroPython, in ProtoLab's own interpreter. The Raspberry Pi 4 runs ordinary Python in the same interpreter, with 15-digit decimals. Its output is checked against real Python 3. Anything outside this list stops with an error on the right line.

- **Language:** numbers, text, f-strings, lists, tuples, dictionaries, sets, `if`, `while`, `for`, functions, simple classes, `try`/`except`, `with`, `import`, `global`, slices, list comprehensions and the common built-ins
- **`machine` (Pico and ESP32):** `Pin` (with interrupts), `PWM`, `ADC`, `I2C`, `SoftI2C`, `Timer`, `time_pulse_us`
- **ESP32 only:** `TouchPad`, and `atten` for `ADC`
- **Also:** `time`, `math`, `random`, `dht`
- **Raspberry Pi 4 only:** `gpiozero` (`LED`, `PWMLED`, `RGBLED`, `Button`, `Buzzer`, `TonalBuzzer`, `Servo`, `AngularServo`, `Motor`, `DistanceSensor`, `MotionSensor`, `MCP3008`), `RPi.GPIO`, `signal.pause`, `adafruit_dht`, `RPLCD`, `luma.oled`, `mpu6050` and `smbus2`
- **Library files on a Pico or ESP32:** `ssd1306`, `pico_i2c_lcd`, `gpio_lcd`, `imu` and `ir_rx` work here straight away. On a real board you first save their `.py` files onto the board, and the Lab TA reminds you
- **Not yet:** `yield`, `async`, `threading`, files, Wi-Fi, the second core, PIO, `neopixel`

Timing is typical for MicroPython, not exact. A real ESP32's analog readings bend near 0 V and 3.3 V, and here they are straight. Touch readings are typical values. A real Raspberry Pi runs Linux, so its timing wobbles a little and servos can twitch; here it is steady. ProtoLab has none of its Linux, camera or `pip`. A real pin that gets 5V may fail later, or take the whole chip with it.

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
- `client/src/runtime/` C++ and Python parsers, compilers and virtual machines, and the simulation worker
- `client/src/parts/` one definition per part
- `client/src/ta/chat/` understands requests, writes C++ or Python and proves them in the simulator
- `client/src/workbench/` canvas and editing
