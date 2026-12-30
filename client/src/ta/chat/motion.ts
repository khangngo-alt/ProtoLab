import { setDial, type DialKind, type Rig } from "../../circuit/hardware";
import { CLIMATE, PIR_HOLD_S, PIR_WARM_S, RANGE } from "../../parts/sensors";
import { servoFile } from "../../runtime/cpp/target";
import { absent, fail, FILLER, LEVEL, pickLamps, PLAIN, PRESSING, roughly, type Bench2Sim } from "./gadgets";
import { DIAL_EVENTS, type Event, type GadgetKind, type Job, type Motion, type Plan } from "./plan";
import { nameBus, startTilt, readTilt } from "./screens";
import type { Bench, Choice, Understood } from "./understand";
import { andList, codePin, lampName, pinText, serialBegin, span, VIA_NPN, type Sketch } from "./write";

const JOBS = new Set(["sweep", "angle", "steer", "measure", "weather", "react", "spin", "throttle", "tap", "feel"]);
export const isMotion = (g: Job): g is Motion => JOBS.has(g.do);
/** A pad reads about 60 and a touched one about 12, or seven times those in MicroPython. */
export const TOUCH_LIMIT = { cpp: 35, python: 250 };
export const LIMITS: Partial<Record<Event, number>> = { near: 20, hot: 28, cold: 18 };
const FASTEST = 400;

// ---- understanding ----

const EXTRA = new Set(`something anything someone somebody anyone everything object things hand away moving start starts begin run runs move moves go goes make sensor sensors speed every there than too very really again
  detected detects seen sees comes come within around round whats degrees angle to put closer distance start starting keep keeps back`.split(/\s+/));
/** Dry or wet soil, in the words people use for plants. */
const PLANT = "(?:the |my |a |its )?(?:plants?|soil|dirt|earth|flowers?)(?: pot)?(?: soil)?(?: (?:is|are|gets?|goes|becomes?|feels?|looks?|has|needs?|wants?|runs?))?(?: (?:too|very|really|so))?";
const DRY = "(?:dry|dries out|dried out|drying out|thirsty|water|watering|low on water|out of water)", WET = "(?:wet|moist|damp|watered|soaked|soaking|been watered|enough water)";
const plan = (gadget: Motion): Understood => ({ kind: "plan", plan: { tasks: [], gadget } });

/** The kind of part that notices each event. */
const SENSES: Partial<Record<Event, GadgetKind>> = { near: "sonar", hot: "climate", cold: "climate", moved: "motion", touched: "pad", dark: "ldr", bright: "ldr", dry: "soil", wet: "soil", tilted: "tilt" };
/** Requests about servos, motors, and distance, temperature and motion sensors. Null when the text isn't about any of those. */
export function understandMotion(text: string, bench: Bench, last?: Plan, choice: Choice = {}): Understood | null {
  if (/["“”]/.test(text)) return null; // quoted text is for printing
  let s = ` ${text.toLowerCase().replace(/['’]/g, "").replace(/%/g, " percent ").replace(/°/g, " degrees ").replace(/(\d)([a-z])/g, "$1 $2").replace(/[^a-z0-9. -]/g, " ").replace(/\.(?!\d)/g, " ").replace(/-(?!\d)/g, " ").replace(/\s+/g, " ").trim()} `;
  const old = last?.gadget && isMotion(last.gadget) ? last.gadget : null;
  if (old) {
    const pace = /^ (?:make it |go |spin |sweep |move |turn |a bit |much )*(faster|quicker|slower) $/.exec(s)?.[1], slow = pace === "slower";
    if (pace) {
      if (old.do === "sweep") return plan({ ...old, ms: Math.min(20_000, Math.max(FASTEST, old.ms * (slow ? 2 : 0.5))) });
      if (old.do === "spin") return plan({ ...old, speed: Math.sign(old.speed || 1) * Math.min(100, Math.max(25, Math.abs(old.speed) + (slow ? -25 : 25))) });
      if (old.do === "measure") return plan({ ...old, every: Math.min(60_000, Math.max(60, old.every * (slow ? 2 : 0.5))) });
      return fail("unknown", old.do === "weather" ? "This sensor needs 2 seconds between readings, so that's as fast as it goes." : "There's no speed to change in that one.");
    }
    if (old.do === "spin" && /^ (?:make it |now |spin |go |turn |it )*(?:reverse|backwards?|the other way|other way)(?: it)? $/.test(s)) return plan({ ...old, speed: -old.speed });
  }

  // ---- phrases to tokens ----
  const touchy = (t: string) => { // "touch the button" is about the button
    const when = "(?:when|whenever|while|if|as long as|every time|each time)", who = "(?:(?:i|you|we|someone|somebody|the|my|a|is|am|its) )*", pad = "@pad";
    let x = t.replace(/\b(?:capacitive )?touch ?(?:pad|sensor|plate|pin)s?(?: sensor)?(?: (?:reading|value))?\b|\btouch (?:reading|value)s?\b|\b(?:the|my|a) (?:metal )?pad\b/g, pad);
    x = x.replace(new RegExp(`\\b${when} ${who}(?:touch(?:ed|es|ing)?|${PRESSING}) (?:down )?(?:on )?(?:the |my |a )?${pad}`, "g"), "@touched").replace(new RegExp(`\\b${when} (?:the |my |a )?${pad} (?:is |gets |being |am )*(?:touched|${PRESSING})\\b`, "g"), "@touched");
    return x.replace(new RegExp(`\\b${when} ${who}touch(?:ed|es|ing)?\\b(?! (?:the |my |a )?button)(?: it\\b| something\\b)?`, "g"), "@touched");
  };
  s = touchy(s);
  const sub = (re: RegExp, to: string) => { s = s.replace(new RegExp(re.source, "g"), to).replace(/\s+/g, " "); };
  sub(/\bset(?:s)? off\b/, "start");
  sub(new RegExp(`\\b(?:${PLANT} ${DRY}|dry (?:soil|dirt|earth|plants?))\\b`), "@dry"); sub(new RegExp(`\\b(?:${PLANT} ${WET}|(?:wet|moist|damp) (?:soil|dirt|earth))\\b`), "@wet");
  if (bench.gadgets?.some((g) => g.kind === "soil")) { sub(new RegExp(`\\b(?:its|it is|it gets) (?:too )?${DRY}\\b`), "@dry"); sub(new RegExp(`\\b(?:its|it is|it gets) (?:too )?${WET}\\b`), "@wet"); }
  sub(/\b(?:the |my )?servo(?: ?motor)?s?(?: arm)?\b/, "@servo"); sub(/\b(?:the|my) arm\b/, "@servo");
  sub(/\b(?:dc |electric )?(?:motors?|fan|propeller|wheels?)\b/, "@motor");
  sub(/\b(?:ultrasonic|distance|hc ?sr ?0?4|proximity)(?: sensor)?(?: reading)?\b/, "@far"); sub(/\bhow far(?: away)?\b/, "@far"); sub(/\bsonar\b/, "@far");
  sub(/\bhow (?:hot|warm|cold)\b/, "@temp"); sub(/\bhow humid\b/, "@humid"); sub(/\b(?:temperature|temp)(?: sensor)?(?: reading)?\b/, "@temp"); sub(/\bhumidity(?: sensor)?\b/, "@humid"); sub(/\b(?:dht(?: ?11| ?22)?|weather|climate)(?: sensor)?\b/, "@dht");
  sub(/\b(?:motion|movement)(?: sensor)?(?: is)?(?: detected| seen)?\b/, "@moved"); sub(/\bpir(?: sensor)?\b/, "@moved");
  sub(/\b(?:something|someone|somebody|anything|anyone|a person|it|i) (?:moves|is moving|move|walks?(?: past| by| in)?|waves?(?: at it)?)\b/, "@moved");
  sub(/\b(?:knob|potentiometer|pot|dial)s?\b/, "@knob"); sub(/\b(?:light sensor|ldr|photo ?resistor|light level)\b/, "@ldr");
  sub(new RegExp(`\\b(?:when|whenever|while|if|as long as) (?:i |you |we |the |my |a |is |am )*(?:${PRESSING} (?:down )?(?:on )?(?:the |my |a )?button(?: down)?|button (?:is |gets )?(?:being )?(?:${PRESSING}|down))\\b`), "@press");
  sub(/\b(?:buzzer|speaker|piezo|beep|beeps|beeping|buzz|buzzes|alarm|noise|sound|sounds|ring)\b/, "@beep"); sub(/\b(?:dark|darkness|darker|night|nighttime)\b/, "@dark"); sub(/\b(?:bright|brighter|sunny|daytime|daylight|morning)\b/, "@bright");
  const asked = /\b(?:when|whenever|while|if|once|as soon as)\b/.test(s);
  // Comparisons, with the units turned into cm and degrees C.
  let limit: number | undefined, more: boolean | undefined;
  s = s.replace(/ (\d+(?:\.\d+)?) (cm|centimet(?:er|re)s?|inch(?:es)?|mm|m|met(?:er|re)s?)(?= )/, (_, n, u) => { limit = Math.round(Number(n) * (/^c/.test(u) ? 1 : /^i/.test(u) ? 2.54 : u === "mm" ? 0.1 : 100)); return " @cm"; });
  const measured = limit !== undefined;
  if (asked && (measured || /@temp|\b(?:hot|warm|cold|cool)|degrees| c | f /.test(s)) && !s.includes("@servo")) {
    if (/\b(?:more|over|above|farther|further|higher|greater|hotter|warmer|beyond|reaches|hits|passes|gets to)\b/.test(s)) more = true;
    if (/\b(?:less|under|below|lower|closer|nearer|within|colder|cooler)\b/.test(s)) more = false;
    if (!measured) s = s.replace(/ (-?\d+(?:\.\d+)?)(?: degrees?)?(?: (c|celsius|f|fahrenheit))?(?= )/, (_, n, u) => { limit = Math.round(/^f/.test(u ?? "") ? ((Number(n) - 32) * 5) / 9 : Number(n)); return " @deg"; });
    sub(/\b(?:more|over|above|farther|further|higher|greater|beyond|reaches|hits|passes|less|under|below|lower|nearer|within|than)\b/, " ");
  }
  if (asked) { sub(/\b(?:close|near|nearby|closer|in front of it|in range)\b/, "@near"); sub(/\b(?:hot|warm|hotter|warmer|heats? up)\b/, "@hot"); sub(/\b(?:cold|cool|colder|cooler|chilly|cools? down)\b/, "@cold"); }
  const about = (...w: string[]) => w.some((x) => s.includes(` ${x} `));
  // One button for a light and a sound at once. Each of them alone is a simpler job.
  const pressBoth = about("@press") && about("@beep") && /\b(?:leds?|lights?|lamps?)\b/.test(s) && !/\b(?:blink|flash|fade|toggle|times|twice|once)/.test(s);
  if (!about("@servo", "@motor", "@far", "@temp", "@humid", "@dht", "@moved", "@near", "@hot", "@cold", "@cm", "@touched", "@pad", "@dry", "@wet") && !(about("@dark", "@bright") && about("@beep")) && !pressBoth) return null;
  sub(/^ (?:whats|what is) (?:the )?(?=@(?:far|temp|humid))/, " print ");
  if (/ (?:what|why|how|which|whats) /.test(s)) return null;

  const eat = (re: RegExp) => { const found = re.test(s); s = s.replace(new RegExp(re.source, "g"), " ").replace(/\s+/g, " "); return found; };
  const drop = (...w: string[]) => { for (const x of w) eat(new RegExp(`${x}(?= )`)); };
  const done = (g: Motion): Understood => {
    const w = s.trim().split(" ").filter(Boolean).find((x) => !FILLER.has(x) && !EXTRA.has(x));
    if (!w) return plan(g);
    return fail("unknown", w.startsWith("@") || PLAIN.includes(w) ? "That mixes two jobs, and I can only do one of them at a time with these parts so far."
      : /^(not|dont|unless|until|except|without|never)$/.test(w) ? `I can't work with "${w === "dont" ? "don't" : w}" yet. Try saying what you do want to happen.` : `I don't know ${/^-?[\d.]+$/.test(w) ? `what the ${w} is for` : `the word "${w}" yet`}.`);
  };
  const find = (kind: GadgetKind) => bench.gadgets?.find((g) => g.kind === kind)?.id;
  const dial = about("@knob") ? "knob" as const : about("@ldr") ? "ldr" as const : null;
  const slowly = () => (eat(/\bslow(?:ly|er)?\b/) ? -1 : eat(/\b(?:fast|quick(?:ly)?|faster)\b/) ? 1 : 0);

  const on: Event | null = about("@touched", "@pad") ? "touched" : about("@near") || measured ? "near" : about("@hot") || (about("@temp", "@deg") && more === true) ? "hot" : about("@cold") || (about("@temp", "@deg") && more === false) ? "cold"
    : about("@moved") ? "moved" : about("@dry") ? "dry" : about("@wet") ? "wet" : about("@dark") ? "dark" : about("@bright") ? "bright" : about("@press") && (about("@motor", "@servo") || pressBoth) ? "pressed" : null;
  if (about("@servo") && !(on && (asked || about("@press", "@touched")))) {
    const servo = find("servo");
    if (!servo) return absent("servo");
    drop("@servo");
    if (dial) {
      const id = find(dial);
      if (!id) return absent(dial);
      drop(`@${dial}`); eat(/\b(?:control|controls|controlled|follow|follows|steer|rotate|rotates|match|matches|sets?|change|changes|adjust)\b/);
      return done({ do: "steer", servo, dial: id, kind: dial });
    }
    let ms: number | undefined;
    s = s.replace(/ (?:in|over|every|for|takes?)?(?: |^)?(\d+(?:\.\d+)?) (ms|milliseconds?|s|secs?|seconds?)(?= )/, (_, n, u) => { ms = Math.round(Number(n) * (/^m/.test(u) ? 1 : 1000)); return " "; });
    const n = [...s.matchAll(/ (-?\d+(?:\.\d+)?)(?= )/g)].map((m) => Number(m[1])); eat(/ -?\d+(?:\.\d+)?(?= )/);
    if (n.some((x) => x < 0 || x > 180)) return fail("unknown", "A servo like this turns from 0 to 180 degrees, so pick an angle in that range.");
    const pace = slowly(), swing = eat(/\b(?:sweeps?|sweeping|back and forth|side to side|left and right|left to right|to and fro|swing|swings|wave|waves|wiggle|scan)\b/);
    if (swing || n.length === 2) {
      const [from, to] = n.length === 2 ? [Math.min(...n), Math.max(...n)] : [0, 180];
      if (n.length === 1 || to - from < 10) return fail("unknown", "Tell me both ends of the sweep, such as \"sweep the servo from 45 to 135\".");
      eat(/\bbetween\b/);
      return done({ do: "sweep", servo, from, to, ms: Math.min(20_000, Math.max(FASTEST, ms ?? (pace < 0 ? 4000 : pace > 0 ? 800 : 2000))) });
    }
    if (ms !== undefined) return fail("unknown", "I can sweep the servo over a set time, such as \"sweep the servo in 3 seconds\", or hold it at one angle.");
    const middle = eat(/\b(?:middle|center|centre|centered|halfway|half way)\b/);
    if (n.length === 1 || middle) { eat(/\b(?:rotate|hold|set|point|degree)\b/); return done({ do: "angle", servo, angle: middle ? 90 : Math.round(n[0]) }); }
    return fail("unknown", "What should the servo do? Try \"sweep the servo\", \"set the servo to 90 degrees\" or \"turn the servo with the knob\".");
  }

  if (about("@touched", "@pad")) {
    const pad = find("pad"), touching = about("@touched"), flips = /\b(?:toggles?|on and off|on or off|on off)\b/.test(s);
    if (!pad) return absent("pad");
    if (!touching && !flips && /\b(?:print|prints|show|shows|read|reads|plot|plots|graph|display|log|measure|check)\b/.test(s)) {
      let every = 200;
      s = s.replace(/ (?:every|each|once a|once every|per) (?:(\d+(?:\.\d+)?|half a|half) )?(ms|milliseconds?|s|secs?|seconds?)(?= )/, (_, n, u) => { every = Math.round((n ? Number(n) || 0.5 : 1) * (/^m/.test(u) ? 1 : 1000)); return " "; });
      if (every > 60_000) return fail("unknown", "I test every sketch before I give it to you, so I keep times to a minute or less.");
      drop("@pad"); eat(/\b(?:prints?|shows?|reads?|measure|check|plots?|graph|log|display)\b/);
      return done({ do: "feel", pad, every: Math.max(20, every) });
    }
    if (flips) {
      if (about("@motor", "@beep")) return fail("unknown", "I can switch an LED on and off with each touch, but a motor or buzzer only runs while you touch the pad so far.");
      drop("@touched", "@pad"); eat(/\b(?:toggles?|on and off|on or off|on off|switch|switches)\b/);
      const lamps = pickLamps(bench, PLAIN.filter((c) => new RegExp(` ${c} `).test(s)), /\b(?:leds|lights|lamps)\b/.test(s), choice);
      if (!Array.isArray(lamps)) return lamps;
      eat(/\b(?:leds?|lights?|lamps?|red|yellow|green|blue)\b/);
      return done({ do: "tap", pad, lamps });
    }
  }
  if (on) {
    // ---- one thing switched by one sensor ----
    if (about("@servo") && /\bsweeps?\b/.test(s)) return fail("unknown", "That mixes two jobs, and I can only do one of them at a time with these parts so far. I can \"move the servo\" there and back when something happens.");
    if ([["@hot", "@cold", "@temp", "@humid", "@dht"], ["@near", "@cm", "@far"], ["@moved"], ["@press"], ["@touched", "@pad"], ["@dry", "@wet"], ["@dark", "@bright"]].filter((w) => about(...w)).length > 1) return fail("unknown", "I can react to one thing at a time so far. Pick the one that matters most.");
    const kind = SENSES[on];
    let sensor = kind && find(kind);
    if (on === "pressed") {
      const [b, second] = choice.button ? bench.buttons.filter((x) => x.id === choice.button) : bench.buttons;
      if (!b) return fail("missing", "I don't see a button on the bench. Add a Pushbutton, wire one side to a pin and the other to GND, then ask me again.");
      if (second) return { kind: "ask", what: "button", options: bench.buttons.map((x) => x.id) };
      sensor = b.id;
    }
    if (!sensor) return absent(kind!);
    if (/\b(?:print|show|plot|log)\b/.test(s)) return fail("unknown", "I can print a reading all the time, or switch something on when it changes, but not print only sometimes yet.");
    if (on === "near" && limit !== undefined && (limit < 4 || limit > 300)) return fail("unknown", "This sensor is reliable from about 4 cm to 300 cm, so pick a distance in that range.");
    if ((on === "hot" || on === "cold") && limit !== undefined && (limit < 2 || limit > 48)) return fail("unknown", "The sensor works between 0 and 50 °C, so pick a temperature inside that range.");
    drop("@near", "@cm", "@far", "@hot", "@cold", "@temp", "@deg", "@dht", "@moved", "@press", "@touched", "@pad", "@dry", "@wet", "@dark", "@bright"); if (on === "touched") eat(/\b(?:controls?|controlled)\b/);
    const off = eat(/\b(?:off|out|stop|stops)\b/) !== (on === "near" && more === true);
    let motor: string | undefined, buzzer: string | undefined, servo: string | undefined, lamps: string[] = [];
    if (about("@servo")) { servo = find("servo"); if (!servo) return absent("servo"); drop("@servo"); eat(/\b(?:swings?|rotates?|waves?|raises?|lifts?|up)\b/); }
    if (about("@motor")) { motor = find("motor"); if (!motor) return absent("motor"); drop("@motor"); eat(/\b(?:spin|spins|cool|blow)\b/); }
    if (about("@beep")) { buzzer = find("buzzer"); if (!buzzer) return absent("buzzer"); drop("@beep"); eat(/\bplay\b/); }
    const colors = PLAIN.filter((c) => new RegExp(` ${c} `).test(s)), many = /\b(?:leds|lights|lamps)\b/.test(s), named = eat(/\b(?:leds?|lights?|lamps?|lit|shine|glow|switch|bulb)\b/);
    if (named || colors.length || (!motor && !buzzer && !servo)) {
      const got = pickLamps(bench, colors, many, choice);
      if (!Array.isArray(got)) return got;
      lamps = got; for (const c of colors) eat(new RegExp(`\\b${c}\\b`));
    }
    return done({ do: "react", sensor, on, limit: limit ?? LIMITS[on] ?? 0, off, lamps, ...(motor && { motor }), ...(buzzer && { buzzer }), ...(servo && { servo }) });
  }

  if (about("@motor")) {
    const motor = find("motor");
    if (!motor) return absent("motor");
    drop("@motor");
    if (dial) {
      const id = find(dial);
      if (!id) return absent(dial);
      drop(`@${dial}`); eat(/\b(?:control|controls|controlled|follow|follows|change|changes|adjust|spin|sets?)\b/);
      return done({ do: "throttle", motor, dial: id, kind: dial });
    }
    const back = eat(/\b(?:backwards?|reverse|the other way|other way|anticlockwise|counterclockwise)\b/); eat(/\b(?:forwards?|clockwise)\b/);
    let speed: number | undefined;
    s = s.replace(/ (\d+(?:\.\d+)?) (?:percent|per cent)(?= )/, (_, n) => { speed = Math.round(Number(n)); return " "; });
    if (eat(/\b(?:half|medium)\b/)) speed = 50;
    if (eat(/\b(?:a )?quarter\b/)) speed = 25;
    if (eat(/\b(?:full|max|maximum|top)\b/)) speed = 100;
    const pace = slowly(); if (pace) speed ??= pace < 0 ? 40 : 100;
    if (eat(/\b(?:stop|stops|off)\b/)) speed = 0;
    if (speed !== undefined && speed > 100) return fail("unknown", "Speed goes from 0 to 100 percent.");
    const started = eat(/\b(?:spin|spins|spinning|power)\b/) || /\b(?:run|start|on|turn|go|move|make)\b/.test(s);
    if (speed === undefined && !started && !back) return fail("unknown", "What should the motor do? Try \"spin the motor at half speed\", \"control the motor with the knob\" or \"turn on the motor when it's hot\".");
    return done({ do: "spin", motor, speed: (back ? -1 : 1) * (speed ?? 100) || 0 });
  }

  const reading = eat(/\b(?:print|prints|show|shows|read|reads|plot|plots|graph|display|log|report|tell|send|draw|say|measure|measures|check)\b/);
  let every: number | undefined;
  s = s.replace(/ (?:every|each|once a|once every|per) (?:(\d+(?:\.\d+)?|half a|half) )?(ms|milliseconds?|s|secs?|seconds?|minutes?)(?= )/, (_, n, u) => { every = Math.round((n ? Number(n) || 0.5 : 1) * (/^m(s|illi)/.test(u) ? 1 : /^min/.test(u) ? 60_000 : 1000)); return " "; });
  if (every !== undefined && every > 60_000) return fail("unknown", "I test every sketch before I give it to you, so I keep times to a minute or less.");
  const pair = [about("@far"), about("@temp", "@humid", "@dht")];
  if (pair[0] && !pair[1]) {
    const sonar = find("sonar");
    if (!sonar) return absent("sonar");
    if (!reading) return fail("unknown", "What should the distance sensor do? Try \"print the distance\" or \"beep when something is close\".");
    drop("@far"); eat(/\bis\b/);
    return done({ do: "measure", sonar, every: Math.max(60, every ?? 200) });
  }
  if (pair[1] && !pair[0]) {
    const climate = find("climate");
    if (!climate) return absent("climate");
    if (!reading) return fail("unknown", "What should the temperature sensor do? Try \"print the temperature\" or \"turn on the LED when it's hot\".");
    const temp = about("@temp"), humid = about("@humid"); drop("@temp", "@humid", "@dht");
    return done({ do: "weather", climate, what: temp === humid ? "both" : temp ? "temperature" : "humidity", every: Math.max(2000, every ?? 2000) });
  }
  return fail("unknown", "That mixes two jobs, and I can only do one of them at a time with these parts so far.");
}

/** Every part this job needs a pin for. */
export const motionParts = (g: Motion): string[] => ["servo", "motor", "dial", "sonar", "climate", "sensor", "buzzer", "pad"].map((k) => (g as unknown as Record<string, string | undefined>)[k]).filter((x) => x !== undefined).concat("lamps" in g ? g.lamps : []);

/** Something about the wiring that would stop this job working, in words. Null when it's fine. */
export function motionBlocked(g: Motion, rig: Rig): string | null {
  const single = "motor" in g && rig.motors.find((x) => x.id === g.motor)?.b === undefined ? rig.motors.find((x) => x.id === g.motor) : undefined;
  if (single && g.do === "spin" && g.speed < 0) return "Behind a transistor, current only flows one way, so the motor only turns one way. To run it both ways, use a motor driver such as the L298N. To turn it the other way for good, swap the motor's two wires.";
  if (g.do !== "throttle" && !(g.do === "spin" && Math.abs(g.speed) % 100)) return null;
  if (rig.board.chip === "bcm2711") return null; // gpiozero sets the speed on the two IN pins, which any pin can do
  const m = rig.motors.find((x) => x.id === g.motor)!;
  const { pwm, nameOf, chip } = rig.board;
  if (single) return nameOf(single.a) in pwm ? null : `Setting the speed needs a pin that can switch very fast, and pin ${pinText(single.a, rig.board)} can't. Move the wire to the transistor's resistor to pin 3, 5, 6, 9, 10 or 11, then ask me again.`;
  const which = chip === "rp2040" ? "any free GP pin" : chip === "esp32" ? "a free pin such as GPIO25" : "pin 3, 5, 6, 9, 10 or 11";
  if (m.jumper) return `Setting the speed is ENA's job, and the driver's ${m.side} jumper is holding it at full speed. Click the driver, set the ${m.side} jumper to Off, and wire ${m.side} to ${which}. Then ask me again.`;
  if (m.speed === undefined || !(nameOf(m.speed) in pwm)) return `Setting the speed needs a pin that can switch very fast, and ${m.speed === undefined ? `${m.side} isn't on one` : `pin ${pinText(m.speed, rig.board)} can't`}. Move the driver's ${m.side} wire to ${which}, then ask me again.`;
  return null;
}

// ---- describing ----

const WHEN: Record<Event, (n: number) => [string, string]> = {
  near: (n) => [`when something is closer than ${n} cm`, "when it's farther away"], hot: (n) => [`when it's ${n} °C or hotter`, "when it's cooler"], cold: (n) => [`when it's ${n} °C or colder`, "when it's warmer"],
  moved: () => ["when something moves", "a few seconds after it stops"], pressed: () => ["while you hold the button", "when you let go"], touched: () => ["while you touch the pad", "when you let go"],
  dark: () => ["when it's dark", "when it's bright"], bright: () => ["when it's bright", "when it's dark"], dry: () => ["when the soil is dry", "when it has water"], wet: () => ["when the soil is wet", "when it dries out"], tilted: () => ["when the sensor is tilted", "when it's flat"],
};
export function describeMotion(g: Motion, rig: Pick<Rig, "lamps">): string {
  const often = (ms: number) => span(ms).replace(/^1 /, "");
  switch (g.do) {
    case "sweep": return `sweeps the servo from ${g.from} to ${g.to} degrees and back, taking about ${span(g.ms)} each way`;
    case "angle": return `turns the servo to ${g.angle} degrees and holds it there`;
    case "steer": return `turns the servo to match the ${LEVEL[g.kind]}`;
    case "tap": return `switches the ${andList(g.lamps.map((id) => lampName(rig.lamps, id)))} on and off, once for each touch of the pad`;
    case "feel": return `prints what the touch pad reads every ${often(g.every)}, which you can watch on the Plotter`;
    case "measure": return `prints the distance in centimetres every ${often(g.every)}, which you can watch on the Plotter`;
    case "weather": return `prints the ${g.what === "both" ? "temperature and humidity" : g.what} every ${often(g.every)}, which you can watch on the Plotter`;
    case "spin": return g.speed === 0 ? "keeps the motor stopped" : `spins the motor ${g.speed < 0 ? "backwards " : ""}at ${Math.abs(g.speed) === 100 ? "full" : `${Math.abs(g.speed)}%`} speed`;
    case "throttle": return `sets the motor's speed from the ${LEVEL[g.kind]}`;
    case "react": {
      const [yes, no] = WHEN[g.on](g.limit), does = andList([...(g.lamps.length ? [`turns ${g.off ? "off" : "on"} the ${andList(g.lamps.map((id) => lampName(rig.lamps, id)))}`] : []), ...(g.buzzer ? [g.off ? "silences the buzzer" : "sounds the buzzer"] : []), ...(g.motor ? [g.off ? "stops the motor" : "runs the motor"] : []), ...(g.servo ? [`turns the servo to ${g.off ? 0 : 90} degrees`] : [])]), steady = g.lamps.length || g.servo;
      return `${does} ${yes}, and ${g.off ? "starts again" : "stops"} ${no}`.replace(/and (?:stops|starts again)(?= [^,]*$)/, (w) => (steady ? "and goes back" : w));
    }
  }
}

// ---- writing ----

export const TOUCH_TIP = (read: string, limit: boolean) => `${read} gives a number that drops when a finger is on the pad. Every pad and wire is a little different${limit ? ', so ask me to "print the touch pad" on your real one and set LIMIT halfway between the two numbers' : ". Compare the number with and without your finger"}.`;
export const ping = ["// Sends a ping and turns the echo's time into centimetres.", "long readDistance() {", "  digitalWrite(TRIG, LOW);", "  delayMicroseconds(2);", "  digitalWrite(TRIG, HIGH);", "  delayMicroseconds(10);", "  digitalWrite(TRIG, LOW);",
  "  // Gives up after 30 ms.", "  long us = pulseIn(ECHO, HIGH, 30000);", "  if (us == 0) {", "    return 400;  // nothing in range", "  }", "  return us / 58;", "}"];
/** What a limit on each dial separates. */
export const BETWEEN: Record<DialKind, string> = { knob: "half way", ldr: "where dark ends and bright begins", soil: "where moist soil ends and dry soil begins" };
export const goesUp = (rising: boolean, kind: DialKind) => (kind === "soil" ? `With this sensor, a ${rising ? "higher" : "lower"} number means wetter soil.` : `With your wiring, a ${rising ? "higher" : "lower"} number means more light.`);
export function writeMotion(g: Motion, rig: Rig): Sketch {
  const head: string[] = [], top: string[] = [], setup: string[] = [], loop: string[] = [], helper: string[] = [], explain: string[] = [];
  const pin = (n: number) => codePin(n, rig.board), full = rig.board.reading;
  const hl = (v: number | boolean) => (v ? "HIGH" : "LOW");
  if ("servo" in g && g.servo) {
    head.push(`#include <${servoFile(rig.board.chip)}>`); top.push("Servo arm;"); setup.push(`arm.attach(${pin(rig.servos.find((x) => x.id === g.servo)!.pin)});`);
    explain.push(`The ${servoFile(rig.board.chip).replace(".h", "")} library sends the pulses a servo understands, so arm.write(90) is all it takes to turn it to 90 degrees.`);
  }
  if ("sonar" in g || (g.do === "react" && g.on === "near")) {
    const x = rig.sonars.find((y) => y.id === ("sonar" in g ? g.sonar : g.do === "react" ? g.sensor : ""))!;
    top.push(`const int TRIG = ${pin(x.trig)};`, `const int ECHO = ${pin(x.echo)};`); setup.push("pinMode(TRIG, OUTPUT);", "pinMode(ECHO, INPUT);"); helper.push(...ping);
    explain.push("readDistance() sends a ping and times the echo. Sound takes about 58 microseconds to travel 1 cm and back.");
  }
  if ("climate" in g || (g.do === "react" && (g.on === "hot" || g.on === "cold"))) {
    const x = rig.climates.find((y) => y.id === ("climate" in g ? g.climate : g.do === "react" ? g.sensor : ""))!;
    head.push("#include <DHT.h>"); top.push(`DHT dht(${pin(x.pin)}, ${x.kind});`); setup.push("dht.begin();");
    explain.push("The sensor needs 2 seconds between readings. isnan() means \"is not a number\", which is what you get when the sensor doesn't answer.");
  }
  const dial = "dial" in g ? rig.dials.find((d) => d.id === g.dial)! : null, input = dial?.kind === "knob" ? "KNOB" : "SENSOR";
  if (dial) top.push(`const int ${input} = ${pin(dial.pin)};`);
  const metal = rig.pads.find((x) => x.id === ("pad" in g ? g.pad : g.do === "react" ? g.sensor : ""));
  if (metal) { top.push(`const int PAD = ${pin(metal.pin)};`); explain.push(TOUCH_TIP("touchRead()", g.do !== "feel")); }
  const motor = "motor" in g && g.motor ? rig.motors.find((m) => m.id === g.motor)! : null;
  const start: string[] = [], stop: string[] = [];
  // Behind a transistor one pin does it all: HIGH runs the motor and PWM sets its speed.
  const single = !!motor && motor.b === undefined;
  if (single) {
    top.push(`const int MOTOR = ${pin(motor.a)};  // to the transistor`); setup.push("pinMode(MOTOR, OUTPUT);"); explain.push(VIA_NPN);
    if (g.do === "react") { start.push("digitalWrite(MOTOR, HIGH);"); stop.push("digitalWrite(MOTOR, LOW);"); }
  } else if (motor) {
    const back = g.do === "spin" && g.speed < 0;
    top.push(`const int IN1 = ${pin(back ? motor.b! : motor.a)};`, `const int IN2 = ${pin(back ? motor.a : motor.b!)};`); setup.push("pinMode(IN1, OUTPUT);", "pinMode(IN2, OUTPUT);");
    if (motor.speed !== undefined && !motor.jumper) { top.push(`const int SPEED = ${pin(motor.speed)};  // ${motor.side} on the driver`); setup.push("pinMode(SPEED, OUTPUT);"); }
    explain.push("One of the driver's IN pins HIGH and the other LOW makes the motor turn. Swap them to go the other way.");
    if (g.do === "react") { setup.push("digitalWrite(IN2, LOW);", ...(motor.speed !== undefined && !motor.jumper ? ["digitalWrite(SPEED, HIGH);"] : [])); start.push("digitalWrite(IN1, HIGH);"); stop.push("digitalWrite(IN1, LOW);"); }
  }
  const map = (to: number) => `map(reading, 0, ${full}, ${dial!.rising ? `0, ${to}` : `${to}, 0`})`;
  const own = g.do === "react" && g.on === "tilted" && startTilt(g.sensor, rig, head, top, setup, explain);
  switch (g.do) {
    case "sweep": {
      const step = Math.max(2, Math.round(g.ms / (g.to - g.from)));
      loop.push(`for (int angle = ${g.from}; angle <= ${g.to}; angle++) {`, "  arm.write(angle);", `  delay(${step});`, "}", `for (int angle = ${g.to}; angle >= ${g.from}; angle--) {`, "  arm.write(angle);", `  delay(${step});`, "}");
      explain.push("Each loop moves one degree at a time. A longer delay makes a slower sweep.");
      break;
    }
    case "angle": setup.push(`arm.write(${g.angle});`); loop.push("// Nothing to repeat: the servo holds its angle."); break;
    case "steer": loop.push(`int reading = analogRead(${input});`, `int angle = ${map(180)};`, "arm.write(angle);", "delay(15);"); explain.push(`map() rescales the reading, 0 to ${full}, to an angle, 0 to 180.`, ...roughly(rig.board)); break;
    case "measure": setup.push(serialBegin(rig.board)); loop.push("Serial.println(readDistance());", `delay(${g.every});`); break;
    case "weather": {
      setup.push(serialBegin(rig.board));
      const read = { temperature: "dht.readTemperature()", humidity: "dht.readHumidity()" };
      if (g.what === "both") loop.push(`float temperature = ${read.temperature};`, `float humidity = ${read.humidity};`, "if (isnan(temperature)) {", "  Serial.println(\"Can't read the sensor\");", "} else {", "  Serial.print(\"temperature:\");", "  Serial.print(temperature);", "  Serial.print(\",humidity:\");", "  Serial.println(humidity);", "}");
      else loop.push(`float ${g.what} = ${read[g.what]};`, `if (isnan(${g.what})) {`, "  Serial.println(\"Can't read the sensor\");", "} else {", `  Serial.println(${g.what});`, "}");
      loop.push(`delay(${g.every});`);
      break;
    }
    case "spin":
      if (single) {
        const flat = Math.abs(g.speed) % 100 === 0;
        setup.push(flat ? `digitalWrite(MOTOR, ${hl(g.speed)});` : `analogWrite(MOTOR, ${Math.round((g.speed * 255) / 100)});`); loop.push(`// Nothing to repeat: the motor ${g.speed ? "keeps running" : "stays off"}.`);
        if (!flat) explain.push("analogWrite sets the speed: 0 is stopped and 255 is full speed.");
        break;
      }
      if (g.speed === 0) { setup.push("digitalWrite(IN1, LOW);", "digitalWrite(IN2, LOW);"); loop.push("// Nothing to repeat: the motor stays off."); break; }
      setup.push("digitalWrite(IN1, HIGH);", "digitalWrite(IN2, LOW);");
      if (motor!.speed !== undefined && !motor!.jumper) { const flat = Math.abs(g.speed) === 100; setup.push(flat ? "digitalWrite(SPEED, HIGH);" : `analogWrite(SPEED, ${Math.round((Math.abs(g.speed) * 255) / 100)});`); if (!flat) explain.push("analogWrite sets the speed: 0 is stopped and 255 is full speed."); }
      loop.push("// Nothing to repeat: the motor keeps running.");
      break;
    case "throttle":
      if (!single) setup.push("digitalWrite(IN1, HIGH);", "digitalWrite(IN2, LOW);");
      loop.push(`int reading = analogRead(${input});`, `int level = ${map(255)};`, `analogWrite(${single ? "MOTOR" : "SPEED"}, level);`, "delay(10);");
      explain.push(`map() rescales the reading, 0 to ${full}, to a speed, 0 to 255. At the lowest speeds a motor hums but can't start.`);
      break;
    case "feel": setup.push(serialBegin(rig.board)); loop.push("Serial.println(touchRead(PAD));", `delay(${g.every});`); break;
    case "tap": {
      const names: string[] = [];
      for (const id of g.lamps) { const l = rig.lamps.find((x) => x.id === id)!; let n = `${l.color.toUpperCase()}_LED`; for (let i = 2; names.includes(n); i++) n = `${l.color.toUpperCase()}_LED_${i}`; names.push(n); top.push(`const int ${n} = ${pin(l.pin)};`); setup.push(`pinMode(${n}, OUTPUT);`); loop.push(`digitalWrite(${n}, lit ? ${l.on ? "HIGH : LOW" : "LOW : HIGH"});`); }
      top.push(`const int LIMIT = ${TOUCH_LIMIT.cpp};  // a touch reads lower than this`, "", "bool lit = false;", "bool wasTouched = false;");
      loop.unshift("bool touched = touchRead(PAD) < LIMIT;", "if (touched && !wasTouched) lit = !lit;  // each new touch flips it"); loop.push("wasTouched = touched;", "delay(20);");
      explain.push("wasTouched remembers the last look. That way one long touch counts once."); break;
    }
    case "react": {
      const names: string[] = [];
      for (const id of g.lamps) {
        const l = rig.lamps.find((x) => x.id === id)!; let n = `${l.color.toUpperCase()}_LED`; for (let i = 2; names.includes(n); i++) n = `${l.color.toUpperCase()}_LED_${i}`;
        names.push(n); top.push(`const int ${n} = ${pin(l.pin)};`); setup.push(`pinMode(${n}, OUTPUT);`); start.push(`digitalWrite(${n}, ${hl(l.on)});`); stop.push(`digitalWrite(${n}, ${hl(!l.on)});`);
      }
      if (g.buzzer) {
        const b = rig.buzzers.find((x) => x.id === g.buzzer)!; top.push(`const int BUZZER = ${pin(b.pin)};`); setup.push("pinMode(BUZZER, OUTPUT);");
        start.push(b.active ? `digitalWrite(BUZZER, ${hl(b.on)});` : "tone(BUZZER, 880);"); stop.push(b.active ? `digitalWrite(BUZZER, ${hl(!b.on)});` : "noTone(BUZZER);");
      }
      if (g.servo) { start.push("arm.write(90);"); stop.push("arm.write(0);"); }
      let cond = "", pause = 20;
      if (g.on === "near") { top.push(`const int LIMIT = ${g.limit};  // cm`); cond = "readDistance() < LIMIT"; pause = 60; }
      if (g.on === "hot" || g.on === "cold") { top.push(`const int LIMIT = ${g.limit};  // degrees C`); loop.push("float temperature = dht.readTemperature();"); cond = `temperature ${g.on === "hot" ? ">=" : "<="} LIMIT`; pause = 2000; }
      if (g.on === "moved") { top.push(`const int SENSOR = ${pin(rig.motions.find((x) => x.id === g.sensor)!.pin)};`); setup.push("pinMode(SENSOR, INPUT);"); cond = "digitalRead(SENSOR) == HIGH"; explain.push("The sensor's pin goes HIGH when something moves, and stays HIGH for a few seconds."); }
      const level = DIAL_EVENTS[g.on];
      if (level) {
        const d = rig.dials.find((x) => x.id === g.sensor)!;
        top.push(`const int SENSOR = ${pin(d.pin)};`, `const int LIMIT = ${d.limit};  // ${BETWEEN[level.kind]}`); cond = `analogRead(SENSOR) ${level.low === d.rising ? "<" : ">"} LIMIT`; explain.push(goesUp(d.rising, level.kind), ...roughly(rig.board));
      }
      if (g.on === "tilted") { top.push("const float LIMIT = 4.0;  // about 25 degrees"); loop.push(...readTilt); cond = "abs(a.acceleration.x) > LIMIT || abs(a.acceleration.y) > LIMIT"; pause = 50; explain.push("abs() ignores the sign, so it works whichever way you tilt it."); }
      if (g.on === "touched") { top.push(`const int LIMIT = ${TOUCH_LIMIT.cpp};  // a touch reads lower than this`); cond = "touchRead(PAD) < LIMIT"; }
      if (g.on === "pressed") { const b = rig.buttons.find((x) => x.id === g.sensor)!; top.push(`const int BUTTON = ${pin(b.pin)};`); setup.push(`pinMode(BUTTON, ${b.mode === "input" ? "INPUT" : "INPUT_PULLUP"});`); cond = `digitalRead(BUTTON) == ${hl(b.pressed)}`; }
      const [yes, no] = g.off ? [stop, start] : [start, stop], pad = (l: string[]) => l.map((x) => `  ${x}`);
      if (g.on === "moved") setup.push(...no, `delay(${PIR_WARM_S * 1000});  // lets the sensor warm up`);
      const hush = g.on === "hot" || g.on === "cold";
      loop.push(hush ? "if (isnan(temperature)) {" : `if (${cond}) {`, ...(hush ? ["  // No answer from the sensor, so change nothing.", `} else if (${cond}) {`] : []), ...pad(yes), "} else {", ...pad(no), "}", `delay(${pause});`);
      if (!["moved", "pressed", "touched"].includes(g.on)) explain.push("Change LIMIT to make it react sooner or later.");
    }
  }
  if (own) nameBus(rig, setup, explain);
  const pad = (l: string[]) => l.map((x) => (x ? `  ${x}` : x));
  return { explain, code: ["// Written by the Lab TA.", ...head, "", ...top, "", "void setup() {", ...pad(setup), "}", ...(helper.length ? ["", ...helper] : []), "", "void loop() {", ...pad(loop), "}", ""].join("\n") };
}

// ---- proving ----

/** Runs the sketch while moving the object, warming the room or waving, and checks that the right thing happens. */
export function proveMotion(g: Motion, sim: Bench2Sim): string | null {
  const live = (id: string) => sim.snapshot().live[id] ?? {}, last = () => sim.takeSerial().trim().split("\n").at(-1) ?? "";
  const numbers = (t: string) => (t.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const turnTo = (id: string, kind: DialKind, v: number) => { sim.interact(id, setDial(kind, v)); sim.advance(700); };
  switch (g.do) {
    case "sweep": {
      let least = 999, most = -999, ends = 0, up = true;
      for (let t = 0; t < g.ms * 4 + 1000; t += 10) { sim.advance(10); const a = live(g.servo).angle; if (t > 500) { least = Math.min(least, a); most = Math.max(most, a); } if (up ? a > g.to - 8 : a < g.from + 8) { ends++; up = !up; } }
      return ends >= 2 && Math.abs(least - g.from) < 8 && Math.abs(most - g.to) < 8 ? null : "the servo didn't reach both ends";
    }
    case "angle": sim.advance(700); return Math.abs(live(g.servo).angle - g.angle) < 4 ? null : "the servo didn't reach that angle";
    case "steer": {
      const seen = [0, 0.5, 1].map((v) => { turnTo(g.dial, g.kind, v); return live(g.servo).angle; });
      if (g.wide) return Math.abs(seen[2] - seen[0]) > 40 && (seen[1] - seen[0]) * (seen[2] - seen[1]) > 0 ? null : "the servo didn't follow it";
      return seen[1] > seen[0] && seen[2] > seen[1] && seen[2] - seen[0] > (g.kind === "knob" ? 160 : 40) ? null : "the servo didn't follow it";
    }
    case "feel": { const at = (pressed: boolean) => { sim.interact(g.pad, { pressed }); sim.advance(g.every * 2 + 60); return numbers(last())[0]; }; return at(false) > 2 * at(true) ? null : "the printed number didn't drop with a touch"; }
    case "tap": {
      const lit = () => g.lamps.map((id) => (sim.snapshot().leds[id]?.brightness ?? 0) > 0.05), tap = () => { sim.interact(g.pad, { pressed: true }); sim.advance(200); const a = lit(); sim.interact(g.pad, { pressed: false }); sim.advance(200); const b = lit(); return a.every((x, i) => x === b[i]) ? a : [true, false]; };
      sim.advance(200); const before = lit(), one = tap(), two = tap();
      return !before.includes(true) && !one.includes(false) && !two.includes(true) ? null : "the LED didn't flip with each touch";
    }
    case "measure": {
      const at = (cm: number) => { sim.interact(g.sonar, { cm }); sim.advance(g.every * 2 + 200); return numbers(last())[0]; };
      return Math.abs(at(20) - 20) <= 2 && Math.abs(at(150) - 150) <= 4 ? null : "the printed distance was wrong";
    }
    case "weather": {
      const at = (temp: number, humid: number) => { sim.interact(g.climate, { temp, humid }); sim.advance(g.every * 2 + 200); return numbers(last()); };
      const want = (t: number, h: number) => (g.what === "both" ? [t, h] : g.what === "temperature" ? [t] : [h]), right = (t: number, h: number) => { const n = at(t, h), w = want(t, h); return n.length === w.length && n.every((x, i) => Math.abs(x - w[i]) <= 1.5); };
      return right(20, 40) && right(35, 70) ? null : "the printed reading was wrong";
    }
    case "spin": {
      sim.advance(1500); const v = live(g.motor).speed ?? 0;
      return g.speed === 0 ? (Math.abs(v) < 0.05 ? null : "the motor didn't stop") : v * g.speed > 0 && Math.abs(v) > 0.08 ? null : Math.abs(g.speed) < 100 && Math.abs(v) < 0.05 ? "that speed is too low to get the motor turning" : "the motor didn't turn the right way";
    }
    case "throttle": {
      const seen = [0, 0.6, 1].map((v) => { turnTo(g.dial, g.kind, v); return Math.abs(live(g.motor).speed ?? 0); });
      if (g.wide && seen[0] > seen[2]) seen.reverse();
      return seen[1] >= seen[0] - 0.02 && seen[2] >= seen[1] - 0.02 && seen[2] - seen[0] > 0.2 ? null : "the motor's speed didn't follow it";
    }
    case "react": {
      const level = DIAL_EVENTS[g.on], climate = g.on === "hot" || g.on === "cold", { wide } = g;
      const set = (yes: boolean) => {
        if (g.on === "near") sim.interact(g.sensor, { cm: wide ? (yes ? 5 : 200) : yes ? Math.max(RANGE.min, Math.round(g.limit * 0.6)) : Math.min(RANGE.none, Math.round(g.limit * 1.5 + 10)) });
        else if (climate) sim.interact(g.sensor, { temp: wide ? (yes === (g.on === "hot") ? 42 : 2) : g.limit + (yes === (g.on === "hot") ? 4 : -4), humid: CLIMATE.humid });
        else if (level) sim.interact(g.sensor, setDial(level.kind, yes === level.low ? (wide ? 0.02 : 0.1) : wide ? 0.95 : 0.6));
        else if (g.on === "tilted") sim.interact(g.sensor, { tiltX: yes ? 70 : 0, tiltY: yes ? 50 : 0 });
        else if (g.on === "pressed" || g.on === "touched") sim.interact(g.sensor, { pressed: yes });
        else if (yes) sim.interact(g.sensor, { wave: true });
        sim.advance(climate ? 4600 : g.on === "moved" && !yes ? PIR_HOLD_S * 1000 + 1200 : 700);
      };
      const angles: number[] = [];
      const all = (want: boolean) => {
        const now = sim.snapshot(); if (g.servo) angles.push(now.live[g.servo]?.angle ?? 90);
        return g.lamps.every((id) => (now.leds[id]?.brightness ?? 0) > 0.05 === want) && (!g.buzzer || g.buzzer in now.sounds === want) && (!g.motor || Math.abs(now.live[g.motor]?.speed ?? 0) > 0.1 === want);
      };
      if (g.on === "moved") sim.advance(PIR_WARM_S * 1000 + 200);
      for (const yes of [false, true, false]) { set(yes); if (!all(yes !== g.off)) return "it didn't react the way you asked"; }
      // Which angles it uses is up to the student. It has to move, and come back.
      if (g.servo && !(Math.abs(angles[1] - angles[0]) > 20 && Math.abs(angles[2] - angles[0]) < 8)) return "the servo didn't move there and back";
      return null;
    }
  }
}
