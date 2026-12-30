import { defOf } from "../parts/registry";
import { doesLabel, fitTo, NOTICES, noticesOn, sentence, type Does, type Idea, type Notice } from "./ideas";

/** What a typed goal comes down to. `say` is what the planner answers, and `start` is what its two menus begin with. */
export interface Goal { kind: "idea" | "half" | "lacks" | "two" | "unknown"; say: string; start: Partial<Idea>; /** Other plans to pick from, when one goal holds two. */ others?: Idea[] }

/** Everyday words for each thing a project can notice, in the order they are tried. */
const HEARD: [Notice, RegExp][] = [
  ["knob", /\b(?:knobs?|dials?|dimmers?|potentiometers?|(?:control|adjust|set|change) (?:the |its |my |a )?(?:brightness|speed|angle|position)|turn (?:it )?up and down|speed control(?:ler)?|by turning)\b/],
  ["moisture", /\b(?:how (?:wet|dry|moist|damp)|(?:soil |plant )?moisture|soil (?:meter|sensor|reading))\b/],
  ["dry", /\b(?:plants?|soil|gardens?|flowers?|dirt|houseplants?|cactus|basil|tomato(?:es)?|thirsty|watering|dry|dries|dried)\b/],
  ["hot", /\b(?:hot|hotter|heats?|heating|overheats?|overheating|warm|warmer|warms|(?:temperature|temp) (?:is |gets |goes )?(?:too )?(?:high|over|above|up|rises)|cool(?:s|ing)? (?:me|us|it|my|the|down|off)|summer|heatwave|\d+ degrees)\b/],
  ["cold", /\b(?:cold|colder|freez(?:es|ing|e)|frozen|chilly|frost|icy|(?:temperature|temp) (?:is |gets |goes )?(?:too )?(?:low|under|below|down|drops|falls))\b/],
  ["temperature", /\b(?:temperatures?|temp|thermometer|weather(?: station)?|climate|degrees|humidity)\b/],
  ["distance", /\b(?:how far|distances?|rulers?|tape measure|how (?:tall|high|deep)|measures? (?:the )?(?:length|height|depth))\b/],
  ["near", /\b(?:close (?:to|by|up|enough)|(?:gets?|comes?|is|too|moves|getting|coming|very) close|closer|near|nearby|nearer|approach(?:es|ing)?|park(?:s|ing)?|reversing|reverse|backing up|in front of|hands? over|obstacles?|bump(?:s|ing)?|touchless|(?:my|a|your|the) hand)\b/],
  ["moved", /\b(?:moves|moving|motion|movements?|burglars?|intruders?|thie(?:f|ves)|robbers?|security|sneak(?:s|ing)?|(?:someone|somebody|anyone|people|a person|i|cat|dog|pet|sister|brother|mum|mom|dad|kids?) (?:walks?|enters?|goes|comes?|gets?|steps?|breaks?|is|passes|runs?)(?: (?:by|past|in|into|inside|through|up|here|there|around))?|walk(?:s|ing)? (?:by|past|in|into)|enter(?:s|ing)?|doors? opens?|guards?|spy)\b/],
  ["bright", /\b(?:bright|brighter|sunrise|sun ?(?:rises|comes up|is up|shines|is out)|sunny|sunlight|daylight|mornings?|daytime|its light|it is light|it gets light|(?:box|drawer|fridge|lid|cupboard|closet|cabinet) (?:is |gets )?open(?:s|ed)?|opens? (?:the |a |my )?(?:box|drawer|fridge|lid|cupboard|closet|cabinet))\b/],
  ["dark", /\b(?:dark|darker|darkness|night|nights|nighttime|night ?lights?|nightlights?|sunset|evenings?|bedtime|dusk|sun (?:sets|goes down)|(?:light|lights) (?:go|goes|are|is|turn|turns|switch) (?:off|out|low)|gets dim)\b/],
  ["light", /\b(?:light (?:level|meter|sensor|reading)|how (?:bright|dark|light)|brightness)\b/],
  ["angle", /\b(?:spirit level|bubble level|inclinometer|tilt (?:angle|meter)|how (?:tilted|level|steep|flat)|angle)\b/],
  ["tilted", /\b(?:tilt(?:s|ed|ing)?|lean(?:s|ing)?|tip(?:s|ped|ping)?(?: over)?|(?:falls?|fell|knocked|falling|knock) (?:it )?over|picks? (?:it|this|my \w+) up|(?:is |gets )?(?:picked up|lifted|turned over|flipped|shaken)|flips?|shakes?|not level|slanted)\b/],
  ["touched", /\b(?:touch(?:es|ed|ing)?|fingers?|taps?|tapped|tapping)\b/],
  ["pressed", /\b(?:buttons?|press(?:es|ed|ing)?|push(?:es|ed|ing)?|click(?:s|ed)?|door ?bells?|switch(?:es)?|quiz|buzzer game|on command)\b/],
];
const DONE: [Does, RegExp][] = [
  ["light", /\b(?:lights?|lamps?|leds?|glow(?:s|ing)?|lanterns?|torch|flash(?:es|light|ing)?|bulbs?|nightlights?|lit|shine|shines|dimmers?|illuminate(?:s|d)?|beacon|candle|traffic light)\b/],
  ["buzz", /\b(?:buzz(?:es|er|ers|ing)?|beep(?:s|er|ers|ing)?|alarms?|sounds?|noises?|sirens?|rings?|door ?bells?|bells?|alerts?|warn(?:s|ing|ings)?|loud|wakes?|chimes?|parking sensor|scares?|scream(?:s|er)?|honks?)\b/],
  ["fan", /\b(?:fans?|motors?|spin(?:s|ning|ner)?|wheels?|propellers?|blows?|cool(?:s|ing)? (?:me|us|it|my|the|down|off)|windmill|turbine|breeze|rotate(?:s)?|carousel|merry go round|vibrat(?:e|es|ing))\b/],
  ["arm", /\b(?:servos?|arms?|waves?|waving|flags?|levers?|gates?|barriers?|pointers?|flaps?|locks?|unlocks?|latch|feeders?|feeds?|(?:open|opens|opening|close|closes|lift|lifts|raise|raises|moves?) (?:the |a |my |its |up )*(?:door|lid|box|bin|curtains?|blinds?|window|trash can|treasure chest|chest|hatch|roof)|(?:door|lid|bin|trash can|curtains?|blinds?|window|chest|hatch) (?:that |which )?(?:opens?|closes?)(?: itself| by itself)?|automatic (?:door|bin|trash can|curtains?|blinds?)|puppet|crane|catapult)\b/],
  ["screen", /\b(?:screens?|displays?|oled|lcd|readout|monitors?)\b/],
];
/** Words that only mean a screen when there is a reading to put on it. */
const SHOW = /\b(?:shows?|tells?|see|know|reads?|measures?|measuring|thermometer|meter|station|check|track|ruler|level|sensor|gauge)\b/;

/** Things people ask for that ProtoLab has no part for, with the nearest project. What the goal does say is kept. */
const LACKS: { what: string; words: RegExp; near: Idea; /** The half that can't be kept. */ not?: "notice" | "does" }[] = [
  { what: "a water pump", words: /\b(?:pumps?|irrigat\w*|sprinklers?|water(?:s|ing)? (?:my|the|a|its|your)(?: \w+)? (?:plants?|flowers?|garden|soil|cactus|tomatoes)|waters (?:itself|plants?|flowers?)|self watering|(?:auto|automatic(?:ally)?|plant) water(?:s|ing|er)?|waterer|valve|faucet|hose)\b/, near: { notice: "dry", does: "light" }, not: "does" },
  { what: "a camera", words: /\b(?:cameras?|photos?|pictures? of|videos?|films?|recogni[sz]\w*|faces?|webcam)\b/, near: { notice: "moved", does: "light" } },
  { what: "Wi-Fi or phone messages", words: /\b(?:wi ?fi|phones?|text(?:s)? me|sms|e ?mails?|apps?|blue ?tooth|internet|notifications?|notif(?:y|ies)|websites?|online|alexa|siri|google|smart home|remotely|remote control|messages? me|discord|whatsapp|send(?:s)?)\b/, near: { notice: "pressed", does: "buzz" }, not: "does" },
  { what: "a smoke or gas sensor", words: /\b(?:smoke|gas|fires?|flames?|carbon|air quality|co2|burning)\b/, near: { notice: "hot", does: "buzz" }, not: "notice" },
  { what: "GPS", words: /\b(?:gps|locations?|tracks? (?:my|where)|trackers?|where (?:it|my|i)|maps?|lost)\b/, near: { notice: "moved", does: "buzz" }, not: "notice" },
  { what: "a microphone", words: /\b(?:claps?|clapping|microphones?|mic|voices?|speech|speak|say|shout|hears|listen(?:s|ing)?|snor(?:e|es|ing)|barks?|(?:when|if) (?:its|it is|it gets) (?:too )?(?:loud|noisy|quiet))\b/, near: { notice: "pressed", does: "light" }, not: "notice" },
  { what: "a rain sensor", words: /\b(?:rain(?:s|ing)?|snow(?:s|ing)?|flood(?:s|ing)?|leaks?|water level|wind speed)\b/, near: { notice: "moisture", does: "screen" }, not: "notice" },
  { what: "a keypad or card reader", words: /\b(?:keypads?|passwords?|pin code|codes?|rfid|nfc|fingerprints?|cards?|combination)\b/, near: { notice: "pressed", does: "arm" }, not: "notice" },
  { what: "a heart rate sensor", words: /\b(?:heart|heartbeat|pulse|blood|steps|pedometer|fitness)\b/, near: { notice: "temperature", does: "screen" } },
  { what: "a scale", words: /\b(?:weigh(?:s|t|ing)?|scales?|heavy)\b/, near: { notice: "distance", does: "screen" } },
  { what: "a speaker that plays music", words: /\b(?:music|songs?|melod(?:y|ies)|mp3|radio|speakers?|piano|guitar|instrument|talks?|talking)\b/, near: { notice: "pressed", does: "buzz" }, not: "does" },
  { what: "a clock", words: /\b(?:clocks?|oclock|timers?|every (?:day|hour|morning|night)|\d+ ?(?:am|pm)|minutes?|hours?|countdown|schedule|pomodoro|stopwatch)\b/, near: { notice: "pressed", does: "buzz" }, not: "notice" },
  { what: "wheels and a robot body", words: /\b(?:robots?|cars?|drones?|vehicles?|rovers?|planes?|boats?|helicopters?|rockets?)\b(?! (?:gets?|comes?|is|parks?|parking|reverses?|alarm))/, near: { notice: "near", does: "fan" } },
  { what: "a way to switch things that plug into the wall", words: /\b(?:wall socket|mains|outlets?|plugs?|relays?|coffee|kettle|tv|television|heaters?|air con\w*|washing machine|oven|toaster|appliances?|ceiling (?:light|fan))\b/, near: { notice: "pressed", does: "light" }, not: "does" },
  { what: "an LED strip", words: /\b(?:led strips?|strips?|neo ?pixels?|rgb|rainbow|colou?rs?|colou?r changing)\b/, near: { notice: "dark", does: "light" }, not: "does" },
];

const WORDS = "button buttons press pressed pushes pushed touch touches touched temperature thermometer weather humidity distance parking motion movement burglar intruder moves moving moisture plant plants soil flower flowers garden thirsty watering brightness bright darkness night light lights nightlight sunset sunrise morning buzzer buzzes alarm sounds noise doorbell motor motors spins screen display servo tilts tilted tilting close closer approaches something someone knob dimmer camera phone message microphone freezing heating".split(" ");
/** One slip apart: a letter missing, extra, wrong, or two swapped. */
function slip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const everyday = new Set("might sight right tight plane planet plate moved lights nights closed closes sound motto phones plans places alarms touchy displays screens spin display".split(" "));
const spell = (w: string) => (w.length < 5 || WORDS.includes(w) || everyday.has(w) ? w : WORDS.find((k) => slip(w, k)) ?? w);
const plain = (s: string) => ` ${s.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").map(spell).join(" ")} `
  // What it should do without says nothing about what it should do.
  .replace(/ (?:without|no|not|dont|doesnt|isnt|instead of)(?: (?:a|an|any|the|my|need|needs|want|use|using|have|having|to))* \w+/g, " ");

/** Reads which half of a plan a goal mentions. */
function halves(t: string): { notices: Notice[]; does?: Does; shows: boolean } {
  let rest = t; const notices: Notice[] = [];
  for (const [n, re] of HEARD) if (re.test(rest)) { notices.push(n); rest = rest.replace(new RegExp(re.source, "g"), " · "); }
  const has = (n: Notice) => notices.includes(n), drop = (...n: Notice[]) => { for (const x of n) if (has(x)) notices.splice(notices.indexOf(x), 1); };
  // A light, a light sensor and "it gets light" share a word, so what was already used up doesn't count again.
  const left = has("light") ? rest : t, did = DONE.filter(([, re]) => re.test(left)).map(([d]) => d), acts = did.filter((d) => d !== "screen");
  // "Opens" can be what it notices, so a light or a sound beats an arm.
  const both = acts.includes("light") && acts.includes("buzz"), does = (both ? "both" : acts.includes("fan") ? "fan" : acts.find((a) => a !== "arm") ?? did[0]) as Does | undefined;
  // The same thing said twice, or a word that helps another one along.
  if (has("touched")) drop("pressed");
  if (has("near") || has("moved") || has("tilted")) drop("pressed");
  if (has("near")) drop("distance"); if (has("near") && has("moved")) drop(/\b(?:burglar|intruder|motion|security|walks? (?:by|past))\b/.test(t) ? "near" : "moved");
  if (has("hot") || has("cold")) drop("temperature"); if (has("moisture") && has("dry")) drop(does && does !== "screen" ? "moisture" : "dry");
  if (has("tilted")) drop("angle"); if (has("dark") || has("bright")) drop("light"); if (has("knob")) drop("light", "angle");
  // With something to switch, a reading means its high or low end. Heat and nearness are what people nearly always mean.
  const act = does && does !== "screen", swap = (a: Notice, b: Notice) => { if (act && has(a)) { drop(a); if (!has(b)) notices.push(b); } };
  swap("temperature", "hot"); swap("distance", "near"); swap("moisture", "dry"); swap("angle", "tilted"); swap("light", "dark");
  // And with a screen, an event means its reading.
  if (does === "screen" || (!does && SHOW.test(t) && !/\b(?:when|if|whenever|once)\b/.test(t))) for (const [a, b] of [["dry", "moisture"], ["hot", "temperature"], ["cold", "temperature"], ["near", "distance"], ["tilted", "angle"], ["dark", "light"], ["bright", "light"]] as const) if (has(a) && !(does === "screen" && /\b(?:when|if|whenever|once)\b/.test(t))) { drop(a); if (!has(b)) notices.push(b); }
  return { notices, does, shows: did.includes("screen") };
}
const NEEDS = (does: Does) => ({ screen: "What should the screen show?" } as Record<string, string>)[does] ?? "When should it do that?";

/** Turns a goal in someone's own words into a plan for this board, or says plainly what is missing. */
export function understandGoal(text: string, board: string): Goal {
  const t = plain(text), { notices, does } = halves(t), lack = LACKS.find((x) => x.words.test(t));
  const fit = (idea: Idea): { idea: Idea; note: string } => { const f = fitTo(idea, board); return { idea: f, note: f.notice === idea.notice ? "" : ` Only an ESP32 can feel a touch, so on ${/^[AEIOU]/.test(defOf(board).name) ? "an" : "a"} ${defOf(board).name} this plan uses a button.` }; };
  if (lack) {
    // Whatever else the goal says is still good.
    const other = halves(t.replace(new RegExp(lack.words.source, "g"), " · ")), n = lack.not === "notice" ? undefined : other.notices[0] ?? notices[0], d = lack.not === "does" ? undefined : other.does ?? does;
    const wish: Idea = { notice: n ?? lack.near.notice, does: d ?? lack.near.does }, { idea } = fit(NOTICES[wish.notice].does.includes(wish.does) ? wish : NOTICES[wish.notice].does.includes(lack.near.does) ? { ...wish, does: lack.near.does } : lack.near);
    return { kind: "lacks", say: `ProtoLab doesn't have ${lack.what} yet. The closest project I can plan is this one: "${sentence(idea)}"`, start: idea };
  }
  if (notices.length > 1) {
    const act = does ?? "light", list = [...new Set(notices.filter((n) => NOTICES[n].does.includes(act) || NOTICES[n].does.length === 1).slice(0, 2).map((n) => fit({ notice: n, does: NOTICES[n].does.includes(act) ? act : NOTICES[n].does[0] }).idea))];
    if (list.length > 1) return { kind: "two", say: "That notices two things at once, and I can plan one of those at a time. Which one matters most?", start: list[0], others: list };
  }
  const [notice] = notices;
  if (!notice && !does) return { kind: "unknown", say: "I can't tell from that what your project should notice or do. Pick one of each below, or say it another way, like \"a light that comes on when it's dark\".", start: {} };
  if (notice && does) {
    if (NOTICES[notice].does.includes(does)) { const { idea, note } = fit({ notice, does }); return { kind: "idea", say: note.trim(), start: idea }; }
    if (does === "screen") return { kind: "lacks", say: `A screen can show a reading all the time, but I can't plan a message that waits for something to happen yet. The closest is this: "${sentence(fit({ notice, does: "light" }).idea)}"`, start: fit({ notice, does: "light" }).idea };
  }
  if (notice) {
    const can = NOTICES[notice].does; if (can.length === 1) return { kind: "idea", say: "", start: { notice, does: can[0] } };
    const n = noticesOn(board).includes(notice) ? notice : "pressed"; return { kind: "half", say: `${n === "knob" ? "A knob it is" : `Got it: ${NOTICES[n].when.toLowerCase()}`}. What should it do then?`, start: { notice: n } };
  }
  return { kind: "half", say: `Got it: ${doesLabel(does!, "dark").toLowerCase().replace("an led", "an LED")}. ${NEEDS(does!)}`, start: { does } };
}

const LEAD = "(?:(?:i|we) (?:want|wanna|need|would like|would love|am trying|m trying|like)(?: to)?|id (?:like|love)(?: to)?|im (?:trying|going) to|how (?:do|can|could|would|should) (?:i|you|we)|how to|help me(?: to)?|(?:can|could|will) (?:you|i|we)(?: help me)?|lets|please|show me how to)";
const MAKE = "(?:make|build|create|design|invent|plan|do|have|get)", THING = "(?:me |us )?(?:a|an|something|some|some kind of|some sort of|my own)";
const WITH_LEAD = new RegExp(`^${LEAD} (?:please )?${MAKE} ${THING}\\b|^${LEAD} (?:a|an|something) (?:that|which|to|for)\\b`), BARE = new RegExp(`^(?:make|build|create|design|invent|plan) ${THING}\\b|^(?:a|an|something|some) .*\\b(?:that|which|for|when)\\b`), IDEA = /\b(?:project ideas?|what (?:can|could|should) i (?:make|build|create))\b/;
/** A goal typed in the Terminal, or null when it reads like an order for the circuit on the bench. */
export function goalIn(text: string, board: string): Goal | null {
  const t = text.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  if (IDEA.test(t)) return { kind: "unknown", say: "Every project here notices something and then does something. Pick one of each and I'll plan it for your board.", start: {} };
  const lead = WITH_LEAD.test(t); if (!lead && !BARE.test(t)) return null;
  const g = understandGoal(text, board);
  return g.kind === "unknown" || (!lead && g.kind === "half") ? null : g;
}
