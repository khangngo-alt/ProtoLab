import { setDial, type Rig, type ScreenRig } from "../../circuit/hardware";
import { hex } from "../../circuit/screenChecks";
import { oledGlyph } from "../../runtime/font";
import type { ScreenView } from "../../runtime/devices";
import { absent, fail, FILLER, pickLamps, type Bench2Sim } from "./gadgets";
import { petme } from "../../runtime/python/font";
import { layout } from "./layout";
import { ping } from "./motion";
import type { GadgetKind, Job, Motion, Plan, Show } from "./plan";
import type { Bench, Choice, Understood } from "./understand";
import { codePin, serialBegin, type Sketch } from "./write";

const JOBS = new Set(["words", "live", "smile", "tilts", "scan"]);
export const isShow = (g: Job): g is Show => JOBS.has(g.do);
type Source = Extract<Show, { do: "live" }>["what"];

// ---- understanding ----

const SCREEN = "(?:(?:16 ?x ?2 |i2c |character |little |small )?(?:lcd|oled|screen|display)(?: (?:screen|display))?)";
const EXTRA = new Set("current currently live as big large please value level it whole count seconds second counter there top row line first find scan which address addresses print show put write display draw tell me name report read log every always keep keeps than more over past to side sideways board sensor".split(" "));
const plan = (gadget: Show | Motion): Understood => ({ kind: "plan", plan: { tasks: [], gadget } });
const SOURCES: [Source, RegExp, GadgetKind | null][] = [
  ["weather", /\b(?:weather|climate|dht(?: ?11| ?22)?|(?:temperature|temp) and (?:the )?humidity|humidity and (?:the )?(?:temperature|temp))\b/, "climate"], ["temperature", /\b(?:temperature|temp|how (?:hot|warm|cold) it is)\b/, "climate"], ["humidity", /\b(?:humidity|how humid it is)\b/, "climate"],
  ["distance", /\b(?:distance|how far(?: away)? (?:it|something|that) is|how far(?: away)?|ultrasonic(?: sensor)?|sonar)\b/, "sonar"], ["tilt", /\b(?:tilt(?: angle)?|angle|lean|gyro(?:scope)?|accelerometer|mpu ?6050)\b/, "tilt"],
  ["soil", /\b(?:how (?:wet|dry|moist|damp) (?:the |my )?(?:soil|plant|dirt)(?: is)?|(?:soil |plant )?moisture(?: sensor| level)?|soil(?: sensor| level| wetness)?)\b/, "soil"],
  ["light", /\b(?:light level|brightness|light sensor|ldr|how (?:bright|dark|light) it is)\b/, "ldr"], ["knob", /\b(?:knob|potentiometer|pot|dial)(?:s)?(?: (?:value|reading|position))?\b/, "knob"],
  ["seconds", /\b(?:(?:count|counts|counting|show|the|elapsed|number of)(?: up)?(?: the)? (?:seconds|time)|timer|stopwatch|clock|seconds counter|uptime)\b/, null],
];

/** Requests about screens, the tilt sensor and I2C addresses. Null when the text isn't about any of those. */
export function understandScreen(text: string, bench: Bench, _last?: Plan, choice: Choice = {}): Understood | null {
  const quote = /["“”]([^"“”]*)["“”]/.exec(text), bare = text.replace(/["“”][^"“”]*["“”]/, " @text ");
  let s = ` ${bare.toLowerCase().replace(/['’]/g, "").replace(/\bi ?(?:2|squared) ?c\b/g, "i2c").replace(/[^a-z0-9@ ]/g, " ").replace(/\s+/g, " ").trim()} `;
  const find = (...kinds: GadgetKind[]) => bench.gadgets?.find((g) => kinds.includes(g.kind))?.id;
  const eat = (re: RegExp) => { const got = re.test(s); s = s.replace(new RegExp(re.source, "g"), " ").replace(/\s+/g, " "); return got; };
  const done = (g: Show | Motion): Understood => {
    const w = s.trim().split(" ").filter(Boolean).find((x) => !FILLER.has(x) && !EXTRA.has(x));
    return !w ? plan(g) : fail("unknown", /^(not|dont|unless|until|except|without|never|then|after|when|if|while|blink|blinks|fade|flash|beep|sweep|spin|count)$/.test(w) ? `With these parts I can do one job at a time, and "${w === "dont" ? "don't" : w}" would make it two. Try asking for the main thing first.` : `I don't know the word "${w}" yet.`);
  };

  // ---- I2C addresses ----
  if (/\bi2c\b.*\baddress(?:es)?\b|\baddress(?:es)?\b.*\b(?:i2c|screen|lcd|oled|display|sensor)\b|\bi2c scan(?:ner)?\b|\bscan\b.*\bi2c\b|^ (?:find|scan|print|show|whats|what is)(?: for)?(?: me)?(?: the| my)* address(?:es)? $/.test(s)) return find("lcd", "oled", "tilt") ? plan({ do: "scan" }) : fail("missing", `I don't see an I2C part on the bench. Add an LCD screen (I2C), an OLED screen or a tilt sensor, wire SDA to ${bench.board?.i2c[0][0] ?? "A4"} and SCL to ${bench.board?.i2c[0][1] ?? "A5"}, then ask me again.`);
  if (/^ (?:why|how|which|is|does|do i|are) | (?:wrong|code|program|sketch|blank|empty|working|work) |\bwh(?:at|ich) pins?\b/.test(s)) return null;

  const named = /\b(lcd|oled)\b/.exec(s)?.[1], lcd = find("lcd"), oled = find("oled"), smile = /\b(?:smiley|smile|happy face|smiling)(?: face)?\b/;
  const onto = new RegExp(`\\b(?:on|onto|to|across|over|in|at|using|with|along|through) (?:the |my |a |an )*${SCREEN}\\b|\\b(?:the|my) ${SCREEN}\\b|\\b(?:lcd|oled)\\b`);
  const screen = named === "lcd" ? lcd : named === "oled" ? oled : lcd ?? oled;
  const wantsScreen = named || ((onto.test(s) || smile.test(s)) && (lcd || oled || smile.test(s) || (/\bscreen\b/.test(s) && /\b(?:smiley|scroll|scrolls|draw)\b/.test(s))));

  // ---- the tilt sensor without a screen ----
  const tilting = /\b(?:tilts?|tilted|tilting|tipped|tips?|tipping|leans?|leaning|not flat|not level|angle|gyro(?:scope)?|accelerometer|mpu ?6050)\b/;
  if (!wantsScreen) {
    if (!tilting.test(s)) return null;
    const when = / (?:when|whenever|while|if|once) /.test(s);
    if (!when && / servo | arm /.test(s)) return null;
    const tilt = find("tilt");
    if (!tilt) return absent("tilt");
    if (when) {
      eat(tilting); eat(/\b(?:sideways|over|over there|too far|a bit|far)\b/);
      if (/\b(?:print|show)\b/.test(s)) return fail("unknown", "I can \"print the tilt\" all the time, but not print only when it tilts yet.");
      const wants = ([["buzzer", /\b(?:buzzer|beeps?|buzz|alarm|sounds?|noise)\b/], ["motor", /\b(?:motor|fan|propeller|wheel)\b/], ["servo", /\b(?:servo(?: motor)?|arm)\b/]] as const).filter(([k, re]) => re.test(k === "motor" ? s.replace(/servo motor/g, "servo") : s)).map(([k]) => k), lost = wants.find((k) => !find(k));
      if (lost) return absent(lost);
      const extra = Object.fromEntries(wants.map((k) => [k, find(k)!]));
      eat(/\b(?:motor|fan|propeller|wheel|servo|arm|move|moves|turn|swing|spin|spins|run|runs|start|starts|stop|stops)\b/);
      eat(/\b(?:buzzer|beeps?|buzz|alarm|sounds?|noise|ring|set|goes)\b/);
      const colors = ["red", "yellow", "green", "blue"].filter((c) => s.includes(` ${c} `)), off = eat(/\boff\b/), many = /\b(?:leds|lights|lamps)\b/.test(s), lit = eat(/\b(?:leds?|lights?|lamps?|bulb|lit|switch|glow)\b/);
      let lamps: string[] = [];
      if (lit || colors.length || !wants.length) { const got = pickLamps(bench, colors, many, choice); if (!Array.isArray(got)) return got; lamps = got; for (const c of colors) eat(new RegExp(`\\b${c}\\b`)); }
      return done({ do: "react", sensor: tilt, on: "tilted", limit: 0, off, lamps, ...extra });
    }
    if (/\b(?:print|prints|show|shows|read|reads|plot|plots|measure|log|report|display|whats|what)\b/.test(s)) { eat(tilting); eat(/\b(?:prints?|shows?|reads?|plots?|measure|graph|sensor|whats|what is)\b/); return done({ do: "tilts", tilt }); }
    return fail("unknown", "What should the tilt sensor do? Try \"print the tilt\" or \"turn on the LED when it's tilted\".");
  }

  // ---- something on a screen ----
  if (!screen) return absent(named === "oled" || (!named && smile.test(s)) ? "oled" : "lcd");
  const small = screen === lcd;
  if (/ (?:when|whenever|while|if|once) /.test(s)) return fail("unknown", "I can keep a screen up to date all the time, but not change it only when something happens yet. Try \"show the temperature on the screen\".");
  if (smile.test(s)) { eat(smile); eat(onto); return done({ do: "smile", screen, lcd: small }); }
  const scroll = /\b(?:scroll|scrolls|scrolling|slide|slides)\b/.test(s);
  if (!quote) {
    for (const [what, re, kind] of SOURCES) {
      if (!re.test(s)) continue;
      const id = kind ? find(kind) : undefined;
      if (kind && !id) return absent(kind);
      eat(re); eat(onto); eat(/\b(?:shows?|displays?|prints?|live|counts?|counting|elapsed|whats|what is)\b/);
      return done({ do: "live", what, screen, lcd: small, ...(id && { part: id }) });
    }
  }
  // Plain words between the verb and the screen, with the student's own capitals.
  const between = quote ? null : new RegExp(`\\b(?:write|print|show|display|say|put|scroll|slide|type|make|let)s?\\s+(?:the (?:text|words?|message)\\s+|the (?:screen|lcd|oled|display) (?:say|show|display|read)s?\\s+)?(.+?)(?:\\s+(?:scroll|slide)s?)?\\s+(?:on|onto|to|across|over|in|along)\\s+(?:the |my |a |an )*${SCREEN}\\b`, "i").exec(text);
  const said = quote ? quote[1] : between?.[1] ?? new RegExp(`\\b${SCREEN}\\s+(?:say|show|display|read|print)s?\\s+(.+?)\\s*[.!?]*$`, "i").exec(text)?.[1];
  // Anything asked for besides the message mustn't be dropped without a word.
  if (quote || between) {
    s = quote ? s : ` ${text.slice(between!.index + between![0].length).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim()} `;
    eat(/@text/); eat(onto); eat(/\b(?:writes?|says?|types?|scrolls?|scrolling|slides?|sliding|forever|words?|text|message|across|over|along)\b/);
    const rest = done({ do: "scan" });
    if (rest.kind !== "plan") return rest;
  }
  const words = said?.trim().replace(/^(?:the (?:text|words?|message)|text)\s+/i, "");
  if (!words) return fail("unknown", "What should the screen show? Try \"write hello on the screen\", \"show the temperature on the screen\" or \"draw a smiley\".");
  if (/[^\x20-\x7e]/.test(words)) return fail("unknown", "That has a character these screens don't have. Plain letters, numbers and punctuation all work.");
  if (scroll ? words.length > 40 : !layout(words, small, bench.board?.language === "python")) return fail("unknown", scroll ? "The screen's memory holds 40 characters in a row, so keep a scrolling message shorter than that." : small ? "This screen has two rows of 16 letters, and that doesn't fit. Make it shorter, or ask me to scroll it." : "That's too long to fit on the screen. Make it a little shorter.");
  return plan({ do: "words", screen, lcd: small, text: words, scroll });
}

/** Every part this job needs wired. */
export const showParts = (g: Show): string[] => ["screen", "part", "tilt"].map((k) => (g as unknown as Record<string, string | undefined>)[k]).filter((x) => x !== undefined);

// ---- describing ----

const NAMES: Record<Source, string> = { temperature: "temperature", humidity: "humidity", weather: "temperature and humidity", distance: "distance in centimetres", knob: "knob's reading", light: "light level", soil: "soil moisture in percent", seconds: "number of seconds since it started", tilt: "tilt in degrees" };
export function describeShow(g: Show): string {
  const where = "lcd" in g ? (g.lcd ? "LCD" : "OLED screen") : "";
  switch (g.do) {
    case "words": return g.scroll ? `scrolls "${g.text}" across the ${where}` : `writes "${g.text}" on the ${where}`;
    case "live": return `shows the ${NAMES[g.what]} on the ${where} and keeps it up to date`;
    case "smile": return `draws a smiley on the ${where}`;
    case "tilts": return "prints how far the sensor is tilted, in degrees, which you can watch on the Plotter";
    case "scan": return "asks every I2C address in turn and prints the ones that answer";
  }
}

// ---- writing ----

const str = (t: string) => `"${t.replace(/[\\"]/g, "\\$&")}"`;
/** What one kind of reading needs, and the rows it fills. */
interface Feed { rows: { label: string; short: string; expr: string; places?: number; unit: string }[]; read: string[]; guard?: string; pause: number }
export function writeShow(g: Show, rig: Rig): Sketch {
  const head: string[] = [], top: string[] = [], setup: string[] = [], loop: string[] = [], helper: string[] = [], explain: string[] = [];
  const pad = (l: string[]) => l.map((x) => (x ? `  ${x}` : x));
  const own = movedBus(rig);
  const screen = "screen" in g ? rig.screens.find((x) => x.id === g.screen)! : null, lcd = screen?.kind !== "oled";
  if (screen) startScreen(screen, rig, head, top, setup, explain);
  const tiltId = "tilt" in g ? g.tilt : g.do === "live" && g.what === "tilt" ? g.part! : null;
  if (tiltId) startTilt(tiltId, rig, head, top, setup, explain);
  switch (g.do) {
    case "words": {
      if (g.scroll && lcd) { setup.push(`lcd.print(${str(g.text)});`); loop.push("lcd.scrollDisplayLeft();", "delay(300);"); explain.push("scrollDisplayLeft() slides everything one place to the left. The screen's memory is 40 characters wide, so the message comes around again."); break; }
      if (g.scroll) {
        setup.push("display.setTextSize(2);", "display.setTextColor(SSD1306_WHITE);", "display.setTextWrap(false);  // let it run off the edge");
        loop.push(`for (int x = 128; x > ${-12 * g.text.length}; x = x - 4) {`, "  display.clearDisplay();", "  display.setCursor(x, 24);", `  display.print(${str(g.text)});`, "  display.display();", "}"); explain.push("Each time around, the message is drawn a little farther left.");
        break;
      }
      const { rows, size } = layout(g.text, lcd)!;
      if (lcd) rows.forEach((r, i) => setup.push(...(i ? [`lcd.setCursor(0, ${i});  // column 0, row ${i}`] : []), `lcd.print(${str(r)});`));
      else setup.push("display.clearDisplay();", `display.setTextSize(${size});`, "display.setTextColor(SSD1306_WHITE);", "display.setCursor(0, 0);", ...rows.map((r) => `display.println(${str(r)});`), "display.display();");
      loop.push("// Nothing to repeat: the screen keeps showing it."); break;
    }
    case "smile":
      if (lcd) {
        top.push("", "// A 5 by 8 picture. Each 1 is a dot.", "byte smile[8] = {", ...["00000", "01010", "01010", "00000", "10001", "01110", "00000", "00000"].map((r) => `  0b${r},`), "};");
        setup.push("lcd.createChar(1, smile);", "lcd.setCursor(7, 0);", "lcd.write(1);"); explain.push("createChar() stores your own character in one of eight slots, and write() shows it.");
      } else { setup.push("display.clearDisplay();", "display.drawCircle(64, 32, 28, SSD1306_WHITE);", "display.fillCircle(64, 36, 15, SSD1306_WHITE);", "display.fillCircle(64, 32, 16, SSD1306_BLACK);", "display.fillCircle(54, 24, 3, SSD1306_WHITE);", "display.fillCircle(74, 24, 3, SSD1306_WHITE);", "display.display();"); explain.push("The mouth is a white circle with a black one on top, a little higher. Only a thin curve stays."); }
      loop.push("// Nothing to repeat: the screen keeps showing it."); break;
    case "live": {
      const f = feed(g, rig, head, top, setup, helper, explain);
      const show = lcd
        ? f.rows.length === 1
          ? ["lcd.setCursor(0, 0);", `lcd.print(${str(f.rows[0].label)});`, "lcd.setCursor(0, 1);", ...value(f.rows[0], "lcd"), `lcd.print("    ");  // wipes what is left of a longer number`]
          : f.rows.flatMap((r, i) => [`lcd.setCursor(0, ${i});`, `lcd.print(${str(`${r.short}: `)});`, ...value(r, "lcd"), `lcd.print("  ");`])
        : ["display.clearDisplay();", ...f.rows.flatMap((r, i) => { const y = i * 32, big = f.rows.length === 1 ? 3 : 2; return ["display.setTextSize(1);", `display.setCursor(0, ${y});`, `display.print(${str(r.label)});`, `display.setTextSize(${big});`, `display.setCursor(0, ${y + 12});`, ...value(r, "display")]; }), "display.display();"];
      if (!lcd) setup.push("display.setTextColor(SSD1306_WHITE);");
      const lost = lcd ? ["lcd.setCursor(0, 0);", `lcd.print("No reading      ");`] : ["display.clearDisplay();", "display.setTextSize(1);", "display.setCursor(0, 0);", `display.print("No reading");`, "display.display();"];
      loop.push(...f.read, ...(f.guard ? [`if (${f.guard}) {`, ...pad(lost), "} else {", ...pad(show), "}"] : show), `delay(${f.pause});`); break;
    }
    case "tilts": setup.push(serialBegin(rig.board)); loop.push(...readTilt, "float right = atan2(a.acceleration.x, a.acceleration.z) * 57.3;  // 57.3 turns radians into degrees", "float back = atan2(a.acceleration.y, a.acceleration.z) * 57.3;", `Serial.print("right:");`, "Serial.print(right);", `Serial.print(",back:");`, "Serial.println(back);", "delay(100);"); break;
    case "scan":
      head.push("#include <Wire.h>"); setup.push(...(own ? [] : ["Wire.begin();"]), serialBegin(rig.board), "for (int address = 1; address < 127; address++) {", "  Wire.beginTransmission(address);", "  if (Wire.endTransmission() == 0) {  // 0 means somebody answered", `    Serial.print("Found 0x");`, "    Serial.println(address, HEX);", "  }", "}", `Serial.println("Done");`);
      loop.push("// Nothing to repeat."); explain.push("Every I2C part answers to its own number, its address. LCDs are usually 0x27 or 0x3F, OLEDs 0x3C or 0x3D, and this tilt sensor 0x68 or 0x69.");
  }
  if (own && head.includes("#include <Wire.h>")) nameBus(rig, setup, explain);
  return { explain, code: ["// Written by the Lab TA.", ...head, "", ...top, ...(top.length ? [""] : []), "void setup() {", ...pad(setup), "}", ...(helper.length ? ["", ...helper] : []), "", "void loop() {", ...pad(loop), "}", ""].join("\n") };
}
/** An ESP32 can have the I2C wires on almost any pins, so the sketch says which when they aren't the usual two. */
const movedBus = (rig: Rig) => rig.board.chip === "esp32" && rig.bus.join() !== rig.board.i2c[0].join();
export function nameBus(rig: Rig, setup: string[], explain: string[]) { setup.unshift(`Wire.begin(${rig.bus.map(rig.board.numberOf).join(", ")});  // SDA, SCL`); explain.push("An ESP32 can use almost any two pins for I2C. Wire.begin() names yours, and it has to come before anything that uses them."); }
/** Adds the tilt sensor's library and object. True when the I2C pins have to be named. */
export function startTilt(id: string, rig: Rig, head: string[], top: string[], setup: string[], explain: string[]): boolean {
  const { address } = rig.tilts.find((t) => t.id === id)!;
  if (!head.includes("#include <Wire.h>")) head.unshift("#include <Wire.h>");
  head.push("#include <Adafruit_MPU6050.h>", "#include <Adafruit_Sensor.h>"); top.push("Adafruit_MPU6050 mpu;"); setup.push(`mpu.begin(${address === 0x68 ? "" : hex(address)});`);
  explain.push("The sensor feels gravity. Flat, all 9.8 m/s² is on z. As it tilts, some of that moves to x or y.");
  return movedBus(rig);
}
export const readTilt = ["sensors_event_t a, g, temp;", "mpu.getEvent(&a, &g, &temp);"];
function startScreen(x: ScreenRig, rig: Rig, head: string[], top: string[], setup: string[], explain: string[]) {
  if (x.kind === "oled") {
    head.push("#include <Wire.h>", "#include <Adafruit_GFX.h>", "#include <Adafruit_SSD1306.h>"); top.push("Adafruit_SSD1306 display(128, 64, &Wire, -1);"); setup.push(`display.begin(SSD1306_SWITCHCAPVCC, ${hex(x.address!)});`);
    explain.push("The library draws in the board's memory. display.display() sends the finished picture to the screen.");
  } else if (x.kind === "lcd-i2c") {
    head.push("#include <Wire.h>", "#include <LiquidCrystal_I2C.h>"); top.push(`LiquidCrystal_I2C lcd(${hex(x.address!)}, 16, 2);  // address, columns, rows`); setup.push("lcd.init();", "lcd.backlight();"); explain.push(`${hex(x.address!)} is the screen's address on the I2C wires. setCursor() takes the column first, then the row, both counted from 0.`);
  } else {
    head.push("#include <LiquidCrystal.h>"); top.push(`LiquidCrystal lcd(${x.pins!.map((p) => codePin(p, rig.board)).join(", ")});  // ${x.pins!.length === 7 ? "RS, RW, E" : "RS, E"}, D4, D5, D6, D7`); setup.push("lcd.begin(16, 2);  // columns, rows"); explain.push("The numbers in the brackets are the pins your screen is wired to, in a fixed order. setCursor() takes the column first, then the row, both counted from 0.");
  }
}
export const DRY_WET = "DRY and WET turn the reading into a percentage. Every real sensor is a little different, so print the reading in dry soil and in a glass of water, and put your own two numbers there.";
const value = (r: Feed["rows"][number], obj: "lcd" | "display") => [`${obj}.print(${r.expr}${r.places === undefined ? "" : `, ${r.places}`});`, ...(r.unit === "°C" ? [`${obj}.print((char)${obj === "lcd" ? 223 : 247});  // the ° sign on this screen`, `${obj}.print("C");`] : r.unit ? [`${obj}.print(${str(r.unit)});`] : [])];
function feed(g: Extract<Show, { do: "live" }>, rig: Rig, head: string[], top: string[], setup: string[], helper: string[], explain: string[]): Feed {
  const t = { label: "Temperature", short: "Temp", expr: "temperature", places: 1, unit: "°C" }, h = { label: "Humidity", short: "Humidity", expr: "humidity", places: 0, unit: "%" };
  switch (g.what) {
    case "temperature": case "humidity": case "weather": {
      const c = rig.climates.find((x) => x.id === g.part)!; head.push("#include <DHT.h>"); top.push(`DHT dht(${codePin(c.pin, rig.board)}, ${c.kind});`); setup.push("dht.begin();"); explain.push("The sensor needs 2 seconds between readings. isnan() means \"is not a number\", which is what you get when the sensor doesn't answer.");
      const read = [...(g.what === "humidity" ? [] : ["float temperature = dht.readTemperature();"]), ...(g.what === "temperature" ? [] : ["float humidity = dht.readHumidity();"])];
      return { rows: g.what === "weather" ? [t, h] : g.what === "humidity" ? [h] : [t], read, guard: `isnan(${g.what === "humidity" ? "humidity" : "temperature"})`, pause: 2000 };
    }
    case "distance": {
      const x = rig.sonars.find((y) => y.id === g.part)!; top.push(`const int TRIG = ${codePin(x.trig, rig.board)};`, `const int ECHO = ${codePin(x.echo, rig.board)};`); setup.push("pinMode(TRIG, OUTPUT);", "pinMode(ECHO, INPUT);"); helper.push(...ping); explain.push("readDistance() sends a ping and times the echo. Sound takes about 58 microseconds to travel 1 cm and back.");
      return { rows: [{ label: "Distance", short: "Distance", expr: "cm", unit: " cm" }], read: ["long cm = readDistance();"], pause: 200 };
    }
    case "knob": case "light": { const d = rig.dials.find((x) => x.id === g.part)!, n = g.what === "knob" ? "KNOB" : "SENSOR"; top.push(`const int ${n} = ${codePin(d.pin, rig.board)};`); return { rows: [{ label: g.what === "knob" ? "Knob" : "Light", short: "", expr: "reading", unit: "" }], read: [`int reading = analogRead(${n});  // 0 to ${rig.board.reading}`], pause: 100 }; }
    case "soil": {
      const d = rig.dials.find((x) => x.id === g.part)!; top.push(`const int SENSOR = ${codePin(d.pin, rig.board)};`, `const int DRY = ${d.ends[0]};  // the reading in dry soil`, `const int WET = ${d.ends[1]};  // and in water`); explain.push(DRY_WET);
      return { rows: [{ label: "Soil moisture", short: "Soil", expr: "percent", unit: "%" }], read: ["int percent = map(analogRead(SENSOR), DRY, WET, 0, 100);"], pause: 200 };
    }
    case "seconds": explain.push("millis() is the time since the board started, in thousandths of a second."); return { rows: [{ label: "Seconds", short: "", expr: "seconds", unit: "" }], read: ["long seconds = millis() / 1000;"], pause: 100 };
    case "tilt": return { rows: [{ label: "Tilt right", short: "Right", expr: "right", unit: "" }, { label: "Tilt back", short: "Back", expr: "back", unit: "" }], read: ["sensors_event_t a, g, temp;", "mpu.getEvent(&a, &g, &temp);", "int right = atan2(a.acceleration.x, a.acceleration.z) * 57.3;  // 57.3 turns radians into degrees", "int back = atan2(a.acceleration.y, a.acceleration.z) * 57.3;"], pause: 100 };
  }
}

// ---- proving ----

const CHARS = Array.from({ length: 95 }, (_, i) => i + 32).concat(247);
/** Reads one row of letters back off an OLED, given where they start and how big they are. */
export function oledRead(bits: Uint8Array, x: number, y: number, size: number): string {
  const dot = (a: number, b: number) => (a < 128 && b < 64 ? (bits[a + (b >> 3) * 128] >> (b & 7)) & 1 : 0);
  let out = "";
  for (; x + 5 * size <= 128; x += 6 * size) {
    const rows = Array.from({ length: 7 }, (_, r) => Array.from({ length: 5 }, (_, k) => dot(x + k * size, y + r * size)).reduce((n, b) => n * 2 + b, 0));
    const c = CHARS.find((code) => oledGlyph(code).every((v, r) => v === rows[r])); out += c === undefined ? "?" : c === 247 ? "°" : String.fromCharCode(c);
  }
  return out.trimEnd();
}
/** The same for MicroPython's letters, which fill all 8 by 8 dots. */
export function petmeRead(bits: Uint8Array, x: number, y: number): string {
  let out = "";
  for (; x + 8 <= 128; x += 8) {
    const cols = Array.from({ length: 8 }, (_, k) => Array.from({ length: 8 }, (_r, r) => (y + r < 64 ? (bits[x + k + ((y + r) >> 3) * 128] >> ((y + r) & 7)) & 1 : 0)).reduce((n, b, r) => n | (b << r), 0));
    const c = CHARS.find((code) => code < 127 && petme(code).every((v, k) => v === cols[k])); out += c === undefined ? "?" : String.fromCharCode(c);
  }
  return out.trimEnd();
}
/** The two rows of an LCD as text. */
/** Two readings far apart, to see whether a screen follows. */
const LIVE_ENDS: Partial<Record<string, [Record<string, number>, Record<string, number>]>> = { temperature: [{ temp: 20 }, { temp: 35 }], distance: [{ cm: 150 }, { cm: 20 }], light: [setDial("ldr", 0.1) as Record<string, number>, setDial("ldr", 0.9) as Record<string, number>], soil: [{ wet: 20 }, { wet: 80 }], tilt: [{ tiltX: 45, tiltY: 0 }, { tiltX: 0, tiltY: -30 }] };
const lcdRows = (v: ScreenView | undefined): string[] => (v?.kind === "lcd" && v.light > 0.2 && v.contrast > 0.3 ? [0, 16].map((at) => v.cells.slice(at, at + 16).map((c) => (c === 223 ? "°" : String.fromCharCode(c))).join("").trimEnd()) : ["", ""]);

/** Runs the sketch, moves whatever the screen should follow, and reads the screen back. */
export function proveShow(g: Show, rig: Rig, sim: Bench2Sim): string | null {
  const view = () => sim.snapshot().screens["screen" in g ? g.screen : ""], bits = () => { const v = view(); return v?.kind === "oled" && v.on ? v.bits : new Uint8Array(1024); };
  const numbers = (t: string) => (t.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const python = rig.board.language === "python", pi = rig.board.chip === "bcm2711", scrolled = (x: number) => (pi ? oledRead(bits(), x, 30, 1) : python ? petmeRead(bits(), x, 28) : oledRead(bits(), x, 24, 2)), look = (y: number, size: number) => (pi ? oledRead(bits(), 0, y + 2, 1) : python ? petmeRead(bits(), 0, y) : oledRead(bits(), 0, y, size));
  switch (g.do) {
    case "words": {
      sim.advance(500);
      if (!g.scroll) { const { rows, size } = layout(g.text, g.lcd, python)!, seen = g.lcd ? lcdRows(view()) : rows.map((_, i) => look(python ? i * 10 : i * 8 * size, size)); return rows.every((r, i) => seen[i] === r) ? null : "the words didn't show up on the screen"; }
      if (g.lcd) { const first = lcdRows(view())[0]; sim.advance(900); const then = lcdRows(view())[0]; return first !== then && [first, then].some((t) => t.trim() && g.text.includes(t.trim().slice(0, 5))) ? null : "the words didn't scroll"; }
      let seen = false; const first = bits(); for (let t = 0; t < 4000 && !seen; t += 50) { sim.advance(50); for (let x = 0; x < (pi ? 6 : python ? 8 : 4) && !seen; x++) seen = scrolled(x).includes(g.text.slice(0, 6).trim()); }
      return seen && bits().some((b, i) => b !== first[i]) ? null : "the words didn't scroll";
    }
    case "smile": { sim.advance(500); const v = view(); return (v?.kind === "lcd" ? v.cells[7] === 1 && v.contrast > 0.3 && v.light > 0.2 : bits().filter(Boolean).length > 40) ? null : "the face didn't show up"; }
    case "live": {
      if (g.wide) {
        // Only the reading changes, so the picture has to change with it, and change back.
        const ends = LIVE_ENDS[g.what]; if (!ends) return null;
        const picture = () => { const v = view(); return v?.kind === "lcd" ? lcdRows(v).join("\n") : [...bits()].join(); }, slow = g.what === "temperature" ? 4600 : 1200, look = (act: Record<string, number>) => { sim.interact(g.part!, act); sim.advance(slow); return picture(); };
        const [a, b, again] = [ends[0], ends[1], ends[0]].map(look);
        return a !== b && a === again && /[1-9A-Za-z]/.test(a.replace(/0,/g, "")) ? null : "the screen didn't follow the reading";
      }
      const read = (): number[] => { const n = g.what === "weather" || g.what === "tilt" ? 2 : 1; const t = g.lcd ? (n === 2 ? lcdRows(view()) : [lcdRows(view())[1]]) : Array.from({ length: n }, (_, i) => look(i * 32 + 12, n === 2 ? 2 : 3)); return t.map((x) => numbers(x)[0] ?? NaN); };
      const at = (act: Record<string, number | boolean>, ms: number) => { sim.interact(g.part!, act); sim.advance(ms); return read(); }, near = (a: number[], b: number[], by: number) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= by);
      let ok = false;
      switch (g.what) {
        case "temperature": ok = near(at({ temp: 20 }, 4600), [20], 1) && near(at({ temp: 35 }, 4600), [35], 1); break;
        case "humidity": ok = near(at({ humid: 40 }, 4600), [40], 1) && near(at({ humid: 70 }, 4600), [70], 1); break;
        case "weather": ok = near(at({ temp: 20, humid: 40 }, 4600), [20, 40], 1) && near(at({ temp: 35, humid: 70 }, 4600), [35, 70], 1); break;
        case "distance": ok = near(at({ cm: 150 }, pi ? 1200 : 700), [150], 4) && near(at({ cm: 20 }, 700), [20], 2); break;
        case "tilt": ok = near(at({ tiltX: 45, tiltY: 0 }, 400), [45, 0], 2) && near(at({ tiltX: 0, tiltY: -30 }, 400), [0, -30], 2); break;
        case "seconds": sim.advance(1500); ok = near(read(), [1], 0); sim.advance(2000); ok &&= near(read(), [3], 0); break;
        case "soil": ok = near(at({ wet: 20 }, 500), [20], 2) && near(at({ wet: 80 }, 500), [80], 2); break;
        default: { const kind = g.what === "knob" ? "knob" : "ldr", [a] = at(setDial(kind, 0), 400), [b] = at(setDial(kind, 1), 400); ok = Math.abs(a - b) > 50; }
      }
      return ok ? null : "the screen didn't show the right reading";
    }
    case "tilts": { const at = (tiltX: number, tiltY: number) => { sim.interact(g.tilt, { tiltX, tiltY }); sim.advance(500); return numbers(sim.takeSerial().trim().split("\n").at(-1) ?? ""); }; const a = at(45, 0), b = at(0, -30); return Math.abs(a[0] - 45) < 3 && Math.abs(b[1] + 30) < 3 ? null : "the printed tilt was wrong"; }
    case "scan": { sim.advance(1500); const said = sim.takeSerial(), want = [...rig.screens.flatMap((x) => x.address ?? []), ...rig.tilts.map((t) => t.address)]; return want.every((a) => said.toLowerCase().includes(hex(a).toLowerCase())) && said.includes("Done") ? null : "not every part answered"; }
  }
}
