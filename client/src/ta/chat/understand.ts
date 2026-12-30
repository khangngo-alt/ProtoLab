import { understandGadget } from "./gadgets";
import { understandExtra } from "./extras";
import { understandMotion } from "./motion";
import { understandScreen } from "./screens";
import { understandSignal, type SignalAsk } from "./signals";
import type { Board } from "../../parts/types";
import type { Action, GadgetKind, Plan, Task } from "./plan";

export interface Bench { lamps: { id: string; color: string; pin?: number }[]; buttons: { id: string; pin?: number }[]; /** Knobs, sensors, buzzers, colours and digits. */ gadgets?: { id: string; kind: GadgetKind }[]; board?: Board }
export type Question = "wrong" | "code" | "help" | "pins" | "hello" | "thanks";
export type Understood =
  | { kind: "plan"; plan: Plan }
  | { kind: "ask"; what: "lamp" | "button"; options: string[] }
  | { kind: "question"; about: Question }
  /** What a pin or the I2C wires are doing. */
  | { kind: "signal"; ask: SignalAsk }
  | { kind: "undo" }
  /** Clear request, but something it needs isn't on the bench. */
  | { kind: "missing"; why: string; /** The kind of part to add. */ lacks?: GadgetKind }
  | { kind: "unknown"; why: string };
/** An answer to an earlier "which one?". */
export interface Choice { lamps?: string[]; button?: string }

const LONGEST = 60_000, SHORTEST = 20;
class Stop extends Error { constructor(readonly result: Understood) { super(); } }
const unknown = (why: string) => new Stop({ kind: "unknown", why });
const missing = (why: string) => new Stop({ kind: "missing", why });

const COLORS = ["red", "yellow", "green", "blue"];
const OTHER_COLORS = ["purple", "pink", "orange", "white", "violet", "cyan", "amber"];
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** Words that carry no instruction. Anything outside these and the tokens below stops the TA, so it never guesses. */
const FILLER = new Set(`please can could would will you i we want need to the a an my your this that these those it its them they make let lets have has get do does is are be being am im should
  led leds light lights lamp lamps bulb bulbs one ones of for in at with from by so just only now okay ok hey ta kindly go goes going come comes keep stay stays sketch code program write me some
  together same time times both each every all up again if using use control controls controlled work works turn turns switch switches set leave there here arduino uno board pin pins and then as while when
  button push press presses pressed pressing pushed pushing hold holds held holding click clicked tap tapped down not cause causes start starts begin like once color colour colored coloured
  try id thing things simple repeat repeatedly forever loop looping constantly steady steadily between really very how about also too`.split(/\s+/));
const FIXABLE = [...COLORS, "blink", "flash", "fade", "button", "traffic", "faster", "slower", "toggle", "second", "seconds", "press", "pressed", "print", "alternate", "together", "breathe", "instead", "every", "turn", "light", "lights", "slowly", "quickly", "please", "otherwise"];
const REAL = new Set("right night sight might eight fight bottom reed read bed led bread turns burn torn flask slash fades face made shade later faded fast blank brink drink sprint point paint prints dress".split(" "));

/** Edits between two words, counting swapped neighbours as one. */
function edits(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const spell = (w: string) => {
  if (w.length < 4 || !/^[a-z]+$/.test(w) || FILLER.has(w) || FIXABLE.includes(w) || REAL.has(w)) return w;
  const near = FIXABLE.filter((f) => f.length > 3 && edits(w, f) === 1);
  return near.length === 1 ? near[0] : w;
};

const PUSHED = "(?:(?:press(?:es|ed|ing)?|push(?:ed|ing)?|hold(?:s|ing)?|held|click(?:ed)?|tap(?:ped)?)\\b)";
const LINK = "(?:i|you|we|the|my|a|button|is|am|m|s|are|re|it|its|im|being|get|gets|down|on|@p\\d+)";
/** Turns phrases into tokens: @blink, @hold, #d:500 and so on. */
function tokens(text: string): { line: string; quotes: string[] } {
  const quotes: string[] = [];
  let s = ` ${text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')} `.replace(/"([^"]*)"/g, (_, q: string) => ` @quote${quotes.push(q) - 1} `);
  s = s.toLowerCase().replace(/'/g, "").replace(/(\d)\s*(ms|s|sec|secs)\b/g, "$1 $2").replace(/(?<!\d)\.|\.(?!\d)|[!?;:()]/g, " ").replace(/,/g, " , ").replace(/-/g, " ");
  s = ` ${s.trim().split(/\s+/).map(spell).join(" ")} `;
  // Never matches inside a token that is already converted.
  const sub = (re: RegExp, to: string | ((...m: string[]) => string)) => { s = s.replace(new RegExp(`(?<![@#])(?:${re.source})`, re.flags), to as string); };
  // Text to print: quoted, or the words up to the next condition.
  sub(/\b(?:print|say|write|send)( out)? (?!.*@quote)(?!(?:when|if|every|the button|whether|button|a sketch|code|me|some)\b)(.+?)(?= (?:every|when|while|if|whenever|each|and|then|,)\b| , |\s*$)/, (_, __, t) => ` @print @quote${quotes.push(t.trim()) - 1}`);
  sub(/\b(?:print|say|write|send)(?: out)? (@quote\d+)/, "@print $1");
  sub(/\b(?:print|show|tell me|say|report)( me)? (the )?(button state|state of the button|button status|if|when|whether)( the button( is| gets)? (pressed|held|down|pushed))?/, (m) => (/button/.test(m) ? "@report" : m));
  // Numbers and times.
  sub(/\bhalf (a |of a )?second\b|\ba half second\b/g, "500 ms"); sub(/\bquarter (of a |second )?(second)?\b/g, "250 ms");
  sub(new RegExp(`\\b(${NUMBERS.join("|")})(?= (?:and a half )?(?:times|second|seconds|sec|secs|ms|millisecond|milliseconds|minute|minutes)\\b)`, "g"), (w) => String(NUMBERS.indexOf(w)));
  sub(/\b(\d+) and a half seconds\b/g, (_, n) => `${n}.5 s`); sub(/\ba couple (of )?seconds\b/g, "2 s");
  const time = (n: string, u: string) => Math.round(Number(n) * (/^m(s|illi)/.test(u) ? 1 : /^min/.test(u) ? 60_000 : 1000));
  sub(/\btwice as (?:fast|quick|quickly)\b/g, "#speed:0.5"); sub(/\b(?:half as (?:fast|quick|quickly)|half the speed|twice as slow(?:ly)?)\b/g, "#speed:2");
  sub(/\b(\d+) times (faster|quicker|slower)\b/g, (_, n, w) => `#speed:${w === "slower" ? Number(n) : 1 / Math.max(1, Number(n))}`);
  sub(/\btwice\b/g, "2 times"); sub(/\bthrice\b/g, "3 times");
  sub(/\b(\d+) times (?:per|a|every|each|in 1) (?:second|sec|s)\b/g, (_, n) => `#rate:${Math.round(1000 / Number(n))}`);
  sub(/\b(\d+) times\b/g, "#x:$1");
  sub(/\b(\d+(?:\.\d+)?) (ms|milliseconds?|millis|seconds?|secs?|s|minutes?|mins?)\b/g, (_, n, u) => `#d:${time(n, u)}`);
  sub(/\b(?:every|each) second\b/g, "#every:1000"); sub(/\b(?:every|each) minute\b/g, "#every:60000"); sub(/\b(?:a|1) second\b/g, "#d:1000"); sub(/\ba minute\b/g, "#d:60000");
  sub(/\b(?:every|each) #d:/g, "#every:"); sub(/\bfor (?:about )?#d:/g, "#for:");
  sub(/\b(?:turn|switch) on (?:the )?(?=pin \d)/g, "@on "); sub(/\blight (.{1,20}?) up\b/g, "@on $1");
  sub(/\b(?:connected to |wired to |on |in )?(?:the )?pin (\d+)\b/g, "@p$1");
  // Waiting, and on-for / off-for patterns.
  sub(/\b(?:wait|pause|rest|delay)s?\b/g, "@wait");
  sub(/\bon #(?:for|d):(\d+)( and)?( then)?( ,)?( turn)?( it)? off #(?:for|d):(\d+)/g, (_, ...g) => `@wave:${g[0]}:${g[6]}`);
  // What to do.
  sub(/\bin and out\b|\bup and down\b/g, "@fade"); sub(/\b(?:fades?|fading|breath|breathes?|breathing|pulses?|pulsing|glow slowly)\b/g, "@fade");
  sub(/\bone (?:after|by) (?:the other|another|one)\b|\b(?:take|taking|takes) turns\b|\bin turns?\b|\b(?:switch|switches|swap|go) between\b|\b(?:alternates?|alternating|chase|chasing|cycle)\b/g, "@chase");
  sub(/\btraffic lights?\b|\btraffic signal\b|\bstop ?light\b/g, "@traffic");
  const toggles = /\bbutton\b|\bpress/.test(s) && (/\btoggles?\b/.test(s) || /\b(?:once|1 time)\b.*\bagain\b/.test(s) || /\bon and off\b/.test(s));
  if (toggles) {
    sub(/ (?:,|and|then) (?:and |then )?(?:press |tap |push )?(?:it |the button )?again.*$/, " "); sub(/\btoggles?\b/g, "@on"); sub(/\bon and off\b/g, "@on");
    sub(new RegExp(`\\b(?:(?:when|whenever|if|every time|each time|with) )?(?:(?:${LINK}|${PUSHED}|each|once|with|using) )*button(?: (?:${LINK}|once|to|press))*\\b`), " @toggle ");
  }
  sub(/\bon and off\b/g, "@blink"); sub(/\b(?:blinks?|blinking|flash|flashes|flashing|flicker|strobe)\b/g, "@blink");
  if (/\b(?:button|it|down)(?: down)? #for:/.test(s) && /\b(?:hold|holding|held|press|pressed)\b[^,]*#for:\d+ (?:to|,|then|and)\b/.test(s)) throw unknown("I can't time how long a button is held yet. I can do things while you hold it, or once per press.");
  // Conditions. "Otherwise" first, since "when it's not pressed" also mentions pressing.
  sub(new RegExp(`\\b(?:or else|otherwise|else|when released|(?:when|if|while|whenever) (?:${LINK} )*(?:not|isnt|arent|dont) (?:being )?${PUSHED}(?: (?:it|the button))?|(?:when|if|once) (?:${LINK} )*(?:let go|release|released|releases)(?: of)?(?: (?:it|the button))?)\\b`, "g"), " , @else ");
  sub(new RegExp(`\\b(?:only )?(?:when|whenever|while|if|as long as|every time|each time|once|after) (?:${LINK} )*${PUSHED}(?: (?:it|the|my|a|button|down|@p\\d+)\\b)*`, "g"), (m) => ` @hold ${/@p\d+/.exec(m)?.[0] ?? ""} `);
  sub(/\b(?:press|push|hold|click|tap)(?: down)? (?:the |my |a )?button(?: @p\d+)?(?: down)? (?:to|and|makes?)\b/g, (m) => ` @hold ${/@p\d+/.exec(m)?.[0] ?? ""} `);
  sub(/\b(?:with |using |by )?(?:the |a |my )?button\b/g, " @hold ");
  sub(/\b(?:lights? up|turn(?:s|ed)? on|switch(?:es|ed)? on|on)\b/g, "@on"); sub(/^( (?:please|can|could|you|just|now|and|also))* light (?=the|my|up|red|green|yellow|blue|all|both)/, " @on ");
  sub(/\b(?:off|out|stop|dark)\b/g, "@off");
  // Speed and follow-up words.
  sub(/\b(?:much|way|a lot|lots) (faster|quicker|slower)\b/g, (_, w) => `#speed:${w === "slower" ? 4 : 0.25}`);
  sub(/\b(?:a bit|a little|slightly|bit) (faster|quicker|slower)\b/g, (_, w) => `#speed:${w === "slower" ? 1.5 : 0.7}`);
  sub(/\b(?:faster|quicker|speed (?:it )?up)\b/g, "#speed:0.5"); sub(/\b(?:slower|longer|slow (?:it )?down)\b/g, "#speed:2"); sub(/\bshorter\b/g, "#speed:0.5");
  sub(/\b(?:fast|quick|quickly|rapidly)\b/g, "#pace:fast"); sub(/\b(?:slow|slowly|gently)\b/g, "#pace:slow");
  sub(/\b(?:the )?(?:others?|rest of them|other ones?)\b/g, "@others"); sub(/\b(?:everything|all|both|every)\b/g, "@all"); sub(/\binstead\b/g, "@instead"); sub(/\b(?:also|too|as well|add)\b/g, "@also"); sub(/^ (?:and|plus)\b/, " @also ");
  sub(/\bover (?=#d)/g, " "); sub(/\bbut\b/g, " , "); sub(/\b(?:and )?(?:then|after that|afterwards|next)\b/g, " @then "); sub(/\band\b/g, " , ");
  return { line: s.replace(/\s+/g, " ").trim(), quotes };
}

const ASKS: [Question, RegExp][] = [
  ["help", /^(help|help me|examples?|commands?|what can (you|i) (do|say|ask|type).*|how do(es)? (i|this) .*work.*|)$/],
  ["code", /\bwhat (does|is|will|do) (this|the|my) (code|sketch|program)|\bexplain (this|the|my)? ?(code|sketch|program)/],
  ["pins", /\b(what|which) pins?\b/],
  ["wrong", /\b(whats|what is) (wrong|the problem)\b|\bany (problems?|mistakes?)\b|\bcheck (my |the |this )?(circuit|wiring|wires|work|board)\b|^why (isnt|is not|doesnt|does not|wont|arent|not|is)\b.*\b(lit|light|lighting|on|working|work|blinking|blink)\b|\b(not|isnt|doesnt|wont) (work|working|light|lighting|blinking)\b|\b(screen|lcd|oled|display)\b.*\b(blank|empty|boxes|squares)\b/],
  ["hello", /^(hi|hello|hey|yo|good (morning|afternoon|evening))( there| ta)?$/],
  ["thanks", /^(thanks|thank you|thx|ty|cool|nice|great|awesome|perfect|good job)( .*)?$/],
];

interface Clause { verb?: string; lamps: string[]; vague: boolean; others?: boolean; cond?: "hold" | "toggle"; front?: boolean; button?: string; isElse?: boolean; then?: boolean; wait?: number; ms?: number; forMs?: number; every?: number; rate?: number; times?: number; pace?: string; speed?: number; wave?: [number, number]; text?: string }
const VERBS = ["report", "print", "chase", "traffic", "wave", "fade", "blink", "off", "on"];

export function understand(text: string, bench: Bench, last?: Plan, choice: Choice = {}): Understood {
  const signal = understandSignal(text, bench.board);
  if (signal) return { kind: "signal", ask: signal };
  const gadget = understandExtra(text, bench, last, choice) ?? understandScreen(text, bench, last, choice) ?? understandMotion(text, bench, last, choice) ?? understandGadget(text, bench, last, choice);
  if (gadget) return gadget;
  // LED phrases can't build on a gadget job, so those start afresh.
  try { return read(text, bench, last?.gadget ? undefined : last, choice); } catch (e) { if (e instanceof Stop) return e.result; throw e; }
}

function read(text: string, bench: Bench, last: Plan | undefined, choice: Choice): Understood {
  const plain = text.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) throw unknown(text.trim() ? "I can only read plain words." : "Type what you'd like the circuit to do.");
  if (/^(undo|revert|go back|put it back|never ?mind)( (it|that|please))*$/.test(plain)) return { kind: "undo" };
  for (const [about, re] of ASKS) if (re.test(plain)) return { kind: "question", about };

  const { line, quotes } = tokens(text);
  const everyLamp = bench.lamps.map((l) => l.id);
  const pickButton = (pin?: number): string => {
    if (!bench.buttons.length) throw missing("I don't see a button on the bench. Add a Pushbutton, wire one side to a pin and the other to GND, then ask me again.");
    const b = pin !== undefined ? bench.buttons.find((x) => x.pin === pin) : choice.button ? bench.buttons.find((x) => x.id === choice.button) : bench.buttons.length === 1 ? bench.buttons[0] : undefined;
    if (b) return b.id;
    if (pin !== undefined) throw missing(`There's no button on pin ${pin}.`);
    throw new Stop({ kind: "ask", what: "button", options: bench.buttons.map((x) => x.id) });
  };

  // ---- split into clauses ----
  const clauses: Clause[] = [];
  let c: Clause = { lamps: [], vague: false }, sep = "", also = false, isReport = false;
  const empty = (x: Clause) => !x.verb && !x.lamps.length && !x.vague && !x.others && !x.cond && !x.isElse && [x.wait, x.ms, x.forMs, x.every, x.rate, x.times, x.pace, x.speed].every((v) => v === undefined);
  const close = () => { if (!empty(c)) clauses.push(c); c = { lamps: [], vague: false, then: sep === "then" }; };
  const verb = (v: string) => { if (!c.verb || VERBS.indexOf(v) < VERBS.indexOf(c.verb)) c.verb = v; };
  const addLamps = (ids: string[]) => { for (const id of ids) if (!c.lamps.includes(id)) c.lamps.push(id); };
  let waiting = false;
  for (const w of line.split(" ")) {
    const [tag, v, v2] = w.split(":"), n = Number(v);
    if (/^#(d|every|for)$/.test(tag) && (n > LONGEST || n < SHORTEST)) throw unknown(n > LONGEST ? "I test every sketch before I give it to you, so I keep times to a minute or less." : "That's too quick to see. Try 20 ms or more.");
    if (w === "," || w === "@then") { sep = w === "," ? "," : "then"; if (empty(c)) c.then ||= w === "@then"; else close(); waiting = false; }
    else if (w === "@else") { if (!empty(c)) { sep = ","; close(); } c.isElse = true; }
    else if (w === "@hold" || w === "@toggle") { c.front ??= !c.verb && !c.lamps.length && !c.vague; c.cond = w === "@toggle" ? "toggle" : c.cond ?? "hold"; }
    else if (w === "@wait") waiting = true;
    else if (tag === "#d" || (waiting && tag === "#for")) { if (waiting) c.wait = n; else c.ms = n; }
    else if (tag === "#for") c.forMs = n;
    else if (tag === "#every") c.every = n;
    else if (tag === "#rate") c.rate = n;
    else if (tag === "#x") { if (n < 1 || n > 50) throw unknown("I can count from 1 to 50."); c.times = n; }
    else if (tag === "#pace") c.pace = v;
    else if (tag === "#speed") c.speed = n;
    else if (tag === "@wave") { verb("wave"); c.wave = [n, Number(v2)]; }
    else if (w === "@instead") continue;
    else if (w === "@also") also = true;
    else if (w === "@others") c.others = true;
    else if (w === "@all") addLamps(everyLamp);
    else if (/^@quote\d+$/.test(w)) c.text = quotes[Number(w.slice(6))];
    else if (w === "@report") { verb("report"); isReport = true; }
    else if (/^@p\d+$/.test(w)) {
      const pin = Number(w.slice(2)), lamp = bench.lamps.filter((l) => l.pin === pin);
      if (bench.buttons.some((b) => b.pin === pin)) c.button = pickButton(pin);
      else if (lamp.length) c.lamps = lamp.map((l) => l.id);
      else throw missing(`Nothing I can control is wired to pin ${pin} yet.`);
    }
    else if (/^@/.test(w)) verb(w.slice(1));
    else if (COLORS.includes(w)) {
      const found = bench.lamps.filter((l) => l.color === w);
      if (!found.length) throw missing(`I don't see a ${w} LED on the bench. Add an LED and set its colour to ${w}, or pick one you have.`);
      const chosen = found.filter((l) => choice.lamps?.includes(l.id));
      if (found.length === 1) addLamps([found[0].id]);
      else if (chosen.length) addLamps(chosen.map((l) => l.id));
      else if (!/@p\d/.test(line)) throw new Stop({ kind: "ask", what: "lamp", options: found.map((l) => l.id) });
    }
    else if (OTHER_COLORS.includes(w)) throw missing(`ProtoLab's LEDs come in red, yellow, green and blue, so there's no ${w} one.`);
    else if (/^(leds|lights|lamps|bulbs)$/.test(w)) { if (!c.lamps.length) c.vague = true; if (!choice.lamps) addLamps(c.lamps.length ? [] : everyLamp); }
    else if (/^(led|light|lamp|bulb|it|one)$/.test(w)) c.vague = true;
    else if (w && w !== "not" && !FILLER.has(w) && /^(what|why|how|does|do|is|are|who|where|which)\b/.test(plain)) throw unknown("I can't answer that kind of question yet. The \"Why?\" buttons in the Lab TA tab explain the main ideas.");
    else if (w && w !== "not" && !FILLER.has(w)) throw unknown(/^(dont|never|unless|until|except|without|no|cant)$/.test(w) ? `I can't work with "${w === "dont" ? "don't" : w === "cant" ? "can't" : w}" yet. Try saying what you do want to happen.` : /^\d+$/.test(w) ? `I'm not sure what ${w} means here. Try "2 seconds" or "3 times".` : `I don't know the word "${w}" yet.`);
    else if (w === "not") throw unknown(`I can't work with "not" yet. Try saying what you do want to happen.`);
  }
  close();
  if (!clauses.length) throw unknown("I didn't catch what you'd like to happen.");

  // ---- join fragments such as "red | and green | then a second" ----
  const main: Clause[] = [];
  let front: Clause | undefined, waited = false;
  for (const x of clauses) {
    const prev = main.at(-1);
    const bare = !x.verb && !x.lamps.length && !x.others;
    if (bare && x.cond && !x.isElse && !main.length && x !== clauses.at(-1) && x.speed === undefined) { front = x; continue; }
    if (front && !x.cond && !x.isElse) { x.cond = front.cond; x.button = front.button; }
    if (x.cond && x.front && !x.isElse) front = x;
    // "Blink red when it's not pressed": the condition comes last and belongs to what was just said.
    if (x.isElse && bare && prev && !prev.isElse && !prev.cond) { prev.isElse = true; front = undefined; continue; }
    if (x.isElse) { front = undefined; main.push(x); continue; }
    if (prev && !prev.isElse && bare && !x.cond) {
      const pause = x.wait ?? (x.then ? x.ms : undefined);
      if (pause !== undefined) { prev.wait = pause; waited = true; } else for (const k of ["ms", "forMs", "every", "rate", "times", "pace", "speed"] as const) if (x[k] !== undefined) Object.assign(prev, { [k]: x[k] });
      if (x.vague && !prev.verb) prev.vague = true;
      continue;
    }
    // "blink red fast and green slow": the same verb, but each with its own timing.
    const timing = (y: Clause) => [y.pace, y.ms, y.every, y.rate, y.times].some((v) => v !== undefined);
    if (prev?.verb && !prev.isElse && !x.verb && !x.then && x.lamps.length && timing(x) && timing(prev)) { x.verb = prev.verb; x.cond ??= prev.cond; x.button ??= prev.button; main.push(x); continue; }
    // "turn on red and green when I press the button": the condition covers both.
    if (prev && !prev.isElse && !prev.cond && !x.verb && !x.then && x.lamps.length && x.cond && !x.front && x.speed === undefined) { prev.cond = x.cond; prev.button = x.button; }
    if (prev && !prev.isElse && !x.verb && !x.then && !x.cond === !prev.cond) { for (const id of x.lamps) if (!prev.lamps.includes(id)) prev.lamps.push(id); for (const k of ["ms", "forMs", "every", "times", "pace"] as const) if (x[k] !== undefined) Object.assign(prev, { [k]: x[k] }); continue; }
    if (prev && !prev.isElse && (!prev.verb || (x.verb === "chase" && (prev.verb === "blink" || prev.verb === "on"))) && prev.lamps.length && x.verb && !x.then) { x.lamps = [...new Set([...prev.lamps, ...x.lamps])]; x.cond ??= prev.cond; x.button ??= prev.button; main.pop(); }
    main.push(x);
  }

  // ---- follow-ups that change the last plan ----
  const lastAct = last?.tasks[0]?.act, lastLamps = last ? [...new Set(last.tasks.flatMap((t) => ("lamps" in t.act ? t.act.lamps : [])))] : [];
  const first = main[0];
  if (main.length === 1 && first.cond && !first.isElse && !first.verb && !first.lamps.length && first.speed === undefined && !isReport) {
    if (last?.tasks.length !== 1 || last.tasks[0].when !== "always" || last.tasks[0].act.do === "report") throw unknown("What should happen when you press the button? Try \"turn on the LED when I press the button\".");
    return { kind: "plan", plan: { tasks: [{ when: first.cond, button: first.button ?? pickButton(), act: last.tasks[0].act }] } };
  }
  if (main.length === 1 && !first.isElse && !isReport && !first.cond && (!first.verb || (first.verb === "blink" && first.speed !== undefined && !first.lamps.length))) {
    if (!last || !lastAct) throw unknown(first.lamps.length ? "What should it do? Try \"blink\", \"turn on\" or \"fade\"." : "I don't have a sketch to change yet. Tell me what you'd like first, such as \"blink the LED\".");
    return { kind: "plan", plan: { tasks: last.tasks.map((t) => ({ ...t, act: adjust(t.act, first, also), ...(t.otherwise && { otherwise: first.lamps.length ? adjust(t.otherwise, first, also) : t.otherwise }) })) } };
  }

  // ---- fill in the LEDs ----
  const mentioned: string[] = [];
  let prevClause: Clause | undefined;
  for (const x of main) {
    if (x.isElse && !x.verb) x.verb = prevClause?.verb;
    if (x.then && !x.verb) x.verb = prevClause?.verb;
    if (!x.verb && x.cond && x.speed !== undefined) x.verb = "blink";
    if (!x.verb) throw unknown("I didn't catch what it should do. Try \"blink\", \"turn on\", \"fade\" or \"take turns\".");
    if (x.others) x.lamps = everyLamp.filter((id) => !mentioned.includes(id));
    if (!["print", "report", "traffic"].includes(x.verb) && !x.lamps.length) {
      if (!everyLamp.length) throw missing("I don't see an LED on the bench. Add an LED and a resistor, wire them to a pin and GND, then ask me again.");
      if (prevClause?.lamps.length) x.lamps = prevClause.lamps;
      else if (x.verb === "chase" || everyLamp.length === 1) x.lamps = everyLamp;
      else if (lastLamps.length) x.lamps = lastLamps;
      else if (choice.lamps?.length) x.lamps = choice.lamps;
      else throw new Stop({ kind: "ask", what: "lamp", options: everyLamp });
    }
    mentioned.push(...x.lamps);
    prevClause = x;
  }

  // ---- one thing after another ----
  let list = main;
  const body = main.filter((x) => !x.isElse), switching = body.length > 1 && body.every((x) => x.verb === "on" || x.verb === "off");
  const timed = (x: Clause) => (x.ms ?? x.forMs) !== undefined, onOff = switching && body.length === 2 && `${body[0].lamps}` === `${body[1].lamps}` && body.every(timed);
  const sequence = body.slice(1).some((x) => x.then) || (waited && switching) || onOff;
  if (sequence) {
    const simple = body.every((x) => x.verb === "on" || x.verb === "off") && body.length === main.length, ms = (x: Clause) => x.ms ?? x.forMs ?? x.wait ?? 500;
    const [a, b] = body;
    if (simple && body.length === 2 && a.verb === "on" && b.verb === "off" && `${a.lamps}` === `${b.lamps}`) list = [{ ...a, verb: "wave", wave: [ms(a), ms(b)], wait: undefined }];
    else if (simple && body.every((x) => x.verb === "on") && new Set(body.flatMap((x) => x.lamps)).size === body.flatMap((x) => x.lamps).length) {
      const act: Action = { do: "chase", steps: body.map((x) => ({ lamps: x.lamps, ms: ms(x) })) };
      return { kind: "plan", plan: { tasks: [{ when: a.cond ?? "always", ...(a.cond && { button: a.button ?? pickButton() }), act }] } };
    } else throw unknown("I can only chain simple steps so far, such as \"turn on red for 2 seconds then green for 1 second\". Try asking for one part at a time.");
  }

  // ---- build the plan ----
  const tasks: Task[] = also && last ? [...last.tasks] : [];
  for (const x of list) {
    if (x.isElse) {
      const t = tasks.at(-1);
      if (!t && x.verb !== "print") {
        const act = action(x, bench), ids = uses(act);
        if (ids.length && act.do !== "off") { tasks.push({ when: "hold", button: x.button ?? pickButton(), act: { do: "off", lamps: ids }, otherwise: act }); continue; }
      }
      if (!t || t.when !== "hold") throw unknown("\"Otherwise\" needs a button to go with it. Try \"turn on red when I press the button, otherwise green\".");
      const act = action(x, bench);
      if (!(act.do === "off" && `${act.lamps}` === `${"lamps" in t.act ? t.act.lamps : ""}`)) t.otherwise = act;
      continue;
    }
    if (x.verb === "report") { tasks.push({ when: "always", act: { do: "report", button: x.button ?? pickButton() } }); continue; }
    const button = x.cond && (x.button ?? pickButton());
    if (x.cond && x.speed !== undefined && x.verb === "blink") {
      const base = tasks.find((t) => t.when === "always" && t.act.do === "blink")?.act ?? (lastAct?.do === "blink" && `${lastAct.lamps}` === `${x.lamps}` ? lastAct : action({ ...x, speed: undefined }, bench));
      const k = x.speed < 1 ? 0.3 : 3;
      if (base.do === "blink") { tasks.splice(0, tasks.length, ...tasks.filter((t) => t.act !== base), { when: "hold", button, act: { ...base, on: base.on * k, off: base.off * k }, otherwise: base }); continue; }
    }
    if (x.verb === "off" && x.cond === "toggle") throw unknown("Try \"toggle the red LED with the button\".");
    tasks.push({ when: x.cond ?? "always", ...(button && { button }), act: action(x, bench) });
  }
  const done = settle(tasks);
  // "Turn it off when I press the button" means it's doing something the rest of the time.
  for (const t of done) if (t.when === "hold" && t.act.do === "off" && !t.otherwise) {
    const { lamps } = t.act, before = last?.tasks.find((o) => o.when === "always" && `${uses(o.act)}` === `${lamps}` && o.act.do !== "off");
    t.otherwise = before?.act ?? { do: "on", lamps };
  }
  return { kind: "plan", plan: { tasks: done } };
}

const uses = (a?: Action) => (!a ? [] : a.do === "chase" ? a.steps.flatMap((s) => s.lamps) : "lamps" in a ? a.lamps : []);
/** "Blink red, but turn it off while I hold the button" is one job with two halves. Anything else that shares an LED is a clash. */
function settle(tasks: Task[]): Task[] {
  for (const t of [...tasks]) if (t.when === "hold" && !t.otherwise) {
    const base = tasks.find((o) => o !== t && o.when === "always" && uses(o.act).length && `${[...uses(o.act)].sort()}` === `${[...uses(t.act)].sort()}`);
    if (base) { t.otherwise = base.act; tasks = tasks.filter((o) => o !== base); }
  }
  const seen = new Set<string>();
  for (const t of tasks) { const mine = new Set([...uses(t.act), ...uses(t.otherwise)]); for (const id of mine) { if (seen.has(id)) throw unknown("That gives one LED two jobs at the same time. Pick one, or use a different LED for each."); seen.add(id); } }
  if (tasks.length > 1 && tasks.some((t) => t.when !== "always" && t.act.do === "blink" && t.act.times && !t.act.rest)) throw unknown("Blinking a set number of times on a button press only works by itself so far. Try asking for just that part.");
  return tasks;
}

function action(x: Clause, bench: Bench): Action {
  const { lamps } = x, half = (ms: number) => Math.max(SHORTEST, Math.round(ms / 2));
  switch (x.verb) {
    case "wave": return { do: "blink", lamps, on: x.wave![0], off: x.wave![1] };
    case "print": {
      if (!x.text?.trim()) throw unknown("What should it print? Put the words in quotes, such as print \"hello\".");
      if (x.text.length > 60 || !/^[\x20-\x7e]*$/.test(x.text)) throw unknown("Keep the message under 60 plain letters, numbers and symbols.");
      return { do: "print", text: x.text, ...((x.every ?? x.ms) && !x.cond ? { every: x.every ?? x.ms } : {}) };
    }
    case "traffic": {
      const steps = (["green", "yellow", "red"] as const).map((color) => {
        const l = bench.lamps.find((b) => b.color === color);
        if (!l) throw missing(`A traffic light needs a red, a yellow and a green LED, and I don't see a ${color} one. The Traffic light template has all three if you'd like a head start.`);
        return { lamps: [l.id], ms: color === "yellow" ? 1000 : 3000 };
      });
      return { do: "chase", steps: x.pace === "fast" ? steps.map((s) => ({ ...s, ms: s.ms / 2 })) : steps, traffic: true };
    }
    case "chase":
      if (lamps.length < 2) throw missing("Taking turns needs at least two LEDs.");
      return { do: "chase", steps: lamps.map((id) => ({ lamps: [id], ms: x.ms ?? x.every ?? x.forMs ?? (x.pace === "fast" ? 150 : x.pace === "slow" ? 1000 : 500) })), ...(x.wait && { rest: x.wait }) };
    case "fade":
      if (x.times) throw unknown("I can fade an LED over and over, but not a set number of times yet.");
      return { do: "fade", lamps, ms: x.ms ?? x.forMs ?? (x.every ? half(x.every) : x.pace === "fast" ? 300 : x.pace === "slow" ? 2500 : 1000) };
    case "off": return { do: "off", lamps };
    case "on": {
      const ms = x.forMs ?? x.ms;
      if (ms && x.wait) return { do: "blink", lamps, on: ms, off: x.wait };
      if (ms) return { do: "blink", lamps, on: ms, off: 200, times: 1 };
      if (!x.every && !x.times && !x.rate) return { do: "on", lamps };
    }
  }
  if (x.times && x.every) {
    // "3 times every 5 seconds": a burst, then a rest that fills up the time.
    const on = Math.max(SHORTEST, Math.min(500, Math.round((x.every * 0.8) / (x.times * 2)))), rest = x.every - on * 2 * x.times;
    if (rest < SHORTEST) throw unknown(`${x.times} blinks won't fit in that time. Try fewer blinks or a longer gap.`);
    return { do: "blink", lamps, on, off: on, times: x.times, rest };
  }
  const on = x.every ? half(x.every) : x.rate ? half(x.rate) : x.ms ?? (x.pace === "fast" || (x.speed ?? 1) < 1 ? 150 : x.pace === "slow" || (x.speed ?? 1) > 1 ? 1000 : 500);
  const times = x.times ?? (x.forMs ? Math.max(1, Math.round(x.forMs / (on * 2))) : undefined);
  return { do: "blink", lamps, on, off: on, ...(times && { times }), ...(x.wait && { rest: x.wait }) };
}

function adjust(a: Action, x: Clause, also: boolean): Action {
  let next: Action = structuredClone(a);
  if (x.lamps.length) {
    if (!("lamps" in next)) throw unknown("That one uses several LEDs in order. Tell me the new order, such as \"alternate red and green\".");
    // "do the green one too" adds; "the green one instead" (or just "green") replaces.
    next.lamps = also ? [...new Set([...next.lamps, ...x.lamps])] : x.lamps;
  }
  const clamp = (ms: number) => Math.min(LONGEST, Math.max(SHORTEST, Math.round(ms)));
  const ms = x.ms ?? x.forMs, still = () => unknown("There's no timing to change there, since it doesn't repeat. Try \"blink\" or \"fade\".");
  if (x.speed !== undefined || x.pace) {
    const k = x.speed ?? (x.pace === "fast" ? 0.5 : 2);
    if (next.do === "blink") next = { ...next, on: clamp(next.on * k), off: clamp(next.off * k), ...(next.rest && { rest: clamp(next.rest * k) }) };
    else if (next.do === "fade") next.ms = clamp(next.ms * k);
    else if (next.do === "chase") next.steps = next.steps.map((s) => ({ ...s, ms: clamp(s.ms * k) }));
    else if (next.do === "print" && next.every) next.every = clamp(next.every * k);
    else throw still();
  }
  if (ms || x.every || x.rate) {
    const each = ms ?? (x.every ?? x.rate)! / 2;
    if (next.do === "blink") next = { ...next, on: clamp(each), off: clamp(each) };
    else if (next.do === "fade") next.ms = clamp(each);
    else if (next.do === "chase") next.steps = next.steps.map((s) => ({ ...s, ms: clamp(ms ?? x.every!) }));
    else if (next.do === "print") next.every = clamp(ms ?? x.every!);
    else throw still();
  }
  if (x.times) { if (next.do !== "blink") throw unknown("I can only count blinks so far."); next.times = x.times; }
  if (x.wait) { if (next.do !== "blink" && next.do !== "chase") throw still(); next.rest = x.wait; }
  return next;
}
