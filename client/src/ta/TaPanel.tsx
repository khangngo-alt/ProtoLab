import type { ProjectDoc } from "@protolab/shared";
import { Check, ChevronRight, CircleCheck, Eye, Lightbulb, OctagonAlert, RotateCcw } from "lucide-react";
import { useState } from "react";
import type { Advice, Move, Topic } from "../circuit/coach";
import { specOf } from "../circuit/board";
import type { Finding } from "../circuit/rules";
import { LED_VF } from "../parts/led";
import { findDef } from "../parts/registry";
import { formatOhms } from "../parts/resistor";
import type { CoachView } from "./memory";

function OhmsLaw({ doc, led, volts = specOf(doc).vcc }: { doc: ProjectDoc; led?: string; volts?: number }) {
  const color = String(doc.parts.find((p) => p.id === led)?.props.color ?? "red");
  const vf = LED_VF[color] ?? 1.8, left = volts - vf, amps = volts < 5 ? 0.007 : 0.015, ohms = Math.round(left / amps);
  const sizes = [220, 330, 470, 1000, 1500, 2200].filter((r) => r >= ohms).slice(0, 2).map(formatOhms).join(" and ");
  return (
    <>
      <p>Ohm's Law says resistance = voltage ÷ current.</p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5">
        <li>The supply gives {volts} V. A {color} LED uses about {vf} V of it, so {left.toFixed(1)} V is left for the resistor.</li>
        <li>Aim for {amps * 1000} mA ({amps} A), which is bright and safe{volts < 5 ? " for a pin on this board" : ""}.</li>
        <li className="text-ink">{left.toFixed(1)} V ÷ {amps} A = {ohms} Ω. Round up to a common size: {sizes} both work.</li>
      </ol>
    </>
  );
}
/** Where an ESP32 needs another explanation than an Arduino. */
const ON_ESP32: Partial<Record<Topic, string>> = {
  code: "GPIO23 in the code is the pin marked D23. The board has no idea what you wired where, so the number in the code has to match the hole the wire is in.",
  supply: "Every pin has a highest voltage it can survive. VIN carries the 5 V from the USB cable, and without USB it takes 5 to 12 V. The board makes its own 3.3 V from that, and 3.3 V is the most any GPIO pin can take.",
  i2c: "I2C lets many parts share two wires. SCL ticks like a clock, and on each tick SDA carries one bit. An ESP32 can use almost any two pins for it. Arduino code uses 21 for SDA and 22 for SCL unless Wire.begin() names others, and Python uses the ones you name.",
};
/** Where a Pico needs another explanation than an Arduino. */
const ON_PYTHON: Partial<Record<Topic, string>> = {
  code: "Pin(15, Pin.OUT) only controls the pin marked GP15. The board has no idea what you wired where, so the number in the code has to match the hole the wire is in.",
  supply: "Every pin has a highest voltage it can survive. VBUS is the 5 V from the USB cable. A battery goes into VSYS, which takes 1.8 to 5.5 V, and the board makes its own 3.3 V from that.",
  i2c: "I2C lets many parts share two wires. SCL ticks like a clock, and on each tick SDA carries one bit. A Pico has two I2C blocks, and your code chooses their pins, so the wires have to go to the ones it names.",
};
/** And where a Raspberry Pi does. */
const ON_PI: Partial<Record<Topic, string>> = {
  code: "LED(17) only controls GPIO17. The Pi has no idea what you wired where, so the number in the code has to match the hole the wire is in.",
  supply: "Every pin has a highest voltage it can survive. The 5V pins come straight from the Pi's own power supply, and 3.3 V is the most any GPIO pin can take. A Pi has nothing in between to protect it.",
  i2c: "I2C lets many parts share two wires. SCL ticks like a clock, and on each tick SDA carries one bit. On a Raspberry Pi, SDA is GPIO2 and SCL is GPIO3. Two resistors on the board already hold them HIGH.",
};
const WHY: Record<Exclude<Topic, "ohms">, string> = {
  loop: "Current only flows around a complete loop: out of the pin or 5V, through your parts, and back to GND. If any step is missing, nothing flows anywhere, not even part of the way.",
  rows: "Under the plastic, a metal clip joins the five holes that share a row number on one side of the gap. Legs in the same row are connected. Legs in different rows aren't, even when the holes are neighbours. Hover any hole to see its clip light up.",
  gap: "The gap down the middle splits each row into two separate clips. That's so a chip can straddle it without its opposite legs touching.",
  rails: "The long + and - rails let you share power along the whole board. They are only metal strips, so each one does nothing until you wire it to 5V or GND, and + and - must never touch.",
  polarity: "An LED is a one-way street. The long leg (anode) goes towards the + side and the short leg (cathode) towards GND. On a real LED, the flat edge of the rim marks the short leg.",
  short: "A wire has almost no resistance. By Ohm's Law, 5 V across nearly nothing is a huge current, limited only by what the supply can push before something gets hot. Something that resists current always has to sit between power and GND.",
  button: "A pushbutton has four legs but only two sides. The legs on each side are always joined. Pressing joins one side to the other, so your two wires need to be on different sides.",
  code: "digitalWrite(13, HIGH) only changes the pin marked 13. The board has no idea what you wired where, so the number in the sketch has to match the hole the wire is in.",
  supply: "Every pin has a highest voltage it can survive. The 5V pin skips the board's regulator and feeds the chip directly. VIN goes through the regulator first, so it can take 7-12 V.",
  ground: "Voltage isn't a property of one wire. It's the difference between two points. Joining the GNDs gives both supplies the same zero to measure from.",
  divider: "Two resistances in a row share the voltage between them. The point where they meet sits somewhere in between, and moves as either one changes. A knob is one long resistor with a sliding contact. A light sensor needs a second resistor to share with.",
  switch: "The middle leg is the part that moves. It always touches exactly one of the outer legs, never both. With 5V on one side and GND on the other, the middle leg is always a clean HIGH or LOW.",
  capacitor: "Two metal layers sit either side of a very thin insulator. In an electrolytic capacitor that insulator is a film grown by the voltage itself, so it only holds in one direction and up to its rated voltage.",
  common: "Several LEDs share one leg to save pins. If they share their minus side it's common cathode, and the shared leg goes to GND. If they share their plus side it's common anode, and it goes to 5V, so a pin has to go LOW to light its LED.",
  buzzer: "An active buzzer has its own little circuit that makes the note, so it needs power the right way round. A passive one is only a disc that moves when the voltage changes, so your code has to keep changing it.",
  power: "A sensor or driver is a small circuit of its own. It needs power and GND before it can do anything, and it has a highest and lowest voltage it can work with. The signal wires only carry messages.",
  motor: "A motor turns current into movement, so it needs a lot of it, and the most when it starts from standing still. A pin is made for signals of a few milliamps. The usual answer is a separate supply for the motor and a driver that the pin controls.",
  transistor: "A transistor is a switch that current turns on. A small current from the pin goes in at the base and out at the emitter. That opens the way for up to about 100 times as much from the collector to the emitter. So the pin only does the light work, and the battery does the rest.",
  stepper: "Inside are four coils around a magnet. Switching them on one after another pulls the magnet around, one small step at a time. Any other order pulls it back and forth, so it hums and stays put.",
  sonar: "Trig is short for trigger: the board tells the sensor to send a ping. Echo is the answer coming back. One is an output from the board and the other is an input to it, so they can't trade places.",
  driver: "Each motor on the driver has an enable pin. HIGH switches that motor on. The jumper simply ties it to 5V, which means always on. With the jumper off, a PWM pin can switch it on and off quickly, and that sets the speed.",
  i2c: "I2C lets many parts share two wires. SCL ticks like a clock, and on each tick SDA carries one bit. Only A4 and A5 have the circuit for it on an Uno or Nano, which is why those two pins are fixed.",
  address: "Every part on the I2C wires hears every message. Each message starts with an address, like a house number on a letter, and only the part with that number answers. That is how two wires can serve many parts.",
  lcd: "The screen reads its data wires at the moment E pulses. RS tells it whether they hold a letter or a command, and RW must be LOW for writing. Each wire has its own job, so the order in the code has to match.",
  contrast: "Liquid crystal twists when it feels a voltage, and that blocks or passes the light behind it. V0 sets how strong that voltage is. Too weak and nothing shows, too strong and every cell shows.",
  levels: "Boards don't all speak at the same voltage. An Uno's HIGH is 5 V and on a Pico, ESP32 or Raspberry Pi it is 3.3 V, and the thin layers inside a 3.3 V chip break down when they get more. Two resistors in a row share the voltage in proportion to their size. With 1 kΩ and then 2 kΩ to GND, the point between them sits at two thirds of 5 V, about 3.3 V.",
  touch: "Your body stores a little electric charge, and so does any piece of metal. A touch pin fills and empties the pad thousands of times a second and counts how long that takes. A finger adds its own share, so the number drops. It works through thin plastic too.",
  esp: "Not every pin on an ESP32 is the same. 34, 35, 36 and 39 can only read and have no pull-up inside. 0, 2, 5, 12 and 15 are looked at while the board starts, so a part that pulls on them can change how it starts. 16 to 19, 21 to 23, 25 to 27, 32 and 33 are safe for anything.",
  adc: "A digital pin only answers one question: HIGH or LOW? An analog chip compares a voltage with its own supply in 1,024 small steps and gives you a number. It talks over four wires: CS says \"listen\", CLK keeps the beat, DIN carries the question and DOUT carries the answer.",
  python: "Python is the language, and libraries connect it to a board. A Pico or an ESP32 runs MicroPython, a small version with a library called machine. A Raspberry Pi runs full Python on Linux, where libraries such as gpiozero do that job. Loops, functions and print() are the same on both.",
  pinout: "Every pin on a Raspberry Pi's header has two numbers. Counting along the header gives its position, from 1 to 40. The number after GPIO is the one the chip uses, and the two don't follow each other. gpiozero always means the GPIO number.",
  pin: "Each hole along the header does one job, and the label is printed right beside it. Hover a pin to check its name before you plug in.",
};

interface Props {
  view: CoachView; live: Finding[]; doc: ProjectDoc; paused: boolean; shown: Move | null;
  onShow(m: Move | null): void; onApply(m: Move): void;
}
export function TaPanel({ view, live, doc, paused, shown, onShow, onApply }: Props) {
  const { now, later, reply } = view;
  const next = !doc.parts.some((p) => ["Boards", "Power"].includes(findDef(p.type)?.category ?? "")) ? "Add a board from the parts list and we'll get going."
    : !doc.parts.some((p) => ["Inputs", "Outputs"].includes(findDef(p.type)?.category ?? "")) ? "Try adding an LED and a resistor, and push them into the breadboard. Two parts connect when their legs share a row."
    : !doc.wires.length ? "Now for the wires. Click a pin, then click the hole you want it to reach."
    : "I don't see a problem. Press Run and let's see what your code does.";
  return (
    <div className="h-full overflow-y-auto" data-testid="ta-panel">
      {paused && <p className="bg-danger/15 px-4 py-2.5 text-sm font-medium text-danger">I paused the simulation to protect the circuit. Fix this, then run it again.</p>}
      <div aria-live="polite">
        {reply && (
          <p data-testid="ta-reply" className={`flex gap-2 px-4 py-2.5 text-sm font-medium ${reply.tone === "good" ? "bg-live/12 text-live" : "bg-raised text-ink"}`}>
            {reply.tone === "good" ? <Check className="mt-0.5 size-4 shrink-0" /> : <RotateCcw className="mt-0.5 size-4 shrink-0" />}{reply.text}
          </p>
        )}
        {now && <Main key={now.id} a={now} doc={doc} shown={shown} onShow={onShow} onApply={onApply} />}
        {live.map((f) => (
          <article key={f.rule + f.title} data-rule={f.rule} className="border-t border-line px-4 py-3 first:border-t-0">
            <h3 className="font-medium text-amber">{f.title}</h3>
            <p className="mt-1.5 text-sm">{f.message}</p>
            {f.measured && <p className="mt-1.5 text-sm text-mute">{f.measured}</p>}
          </article>
        ))}
        {!now && !live.length && <p className="flex gap-2 px-4 py-3 text-sm"><CircleCheck className="mt-0.5 size-4.5 shrink-0 text-live" /><span>{next}</span></p>}
      </div>
      {later.length > 0 && (
        <details className="group border-t border-line px-4 py-3 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-mute hover:text-ink"><ChevronRight className="size-4 transition-transform group-open:rotate-90" />{later.length === 1 ? "One more thing to look at" : `${later.length} more things to look at`}</summary>
          <ul className="mt-2 space-y-1.5 pl-5">{later.map((a) => <li key={a.id}>{a.title}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Main({ a, doc, shown, onShow, onApply }: { a: Advice; doc: ProjectDoc; shown: Move | null; onShow(m: Move | null): void; onApply(m: Move): void }) {
  const [why, setWhy] = useState(false);
  const Icon = a.kind === "danger" ? OctagonAlert : Lightbulb;
  const visual = a.moves.find((m) => m.doc.parts !== doc.parts || m.doc.wires !== doc.wires);
  const showing = !!visual && shown === visual;
  return (
    <article data-rule={a.rule} data-kind={a.kind} className="px-4 py-3">
      <h3 className={`flex gap-2 font-medium ${a.kind === "danger" ? "text-danger" : "text-amber"}`}><Icon className="mt-0.5 size-4.5 shrink-0" />{a.title}</h3>
      <p className="mt-1.5 text-sm">{a.message}</p>
      {a.praise && <p className="mt-1.5 flex gap-1.5 text-sm text-live"><Check className="mt-0.5 size-4 shrink-0" />{a.praise}</p>}
      {a.measured && <p className="mt-1.5 text-sm text-mute">{a.measured}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {visual && <button className="btn btn-main" aria-pressed={showing} onClick={() => onShow(showing ? null : visual)}><Eye className="size-4" />{showing ? "Hide" : "Show me where"}</button>}
        {a.moves.map((m) => <button key={m.label} className="btn btn-quiet" onClick={() => onApply(m)}>{m.label}</button>)}
        <button className="btn btn-bare" aria-expanded={why} onClick={() => setWhy(!why)}>{a.topic === "ohms" ? (why ? "Hide Ohm's Law" : "Show me Ohm's Law") : why ? "Got it" : "Why?"}</button>
      </div>
      {why && <div className="mt-3 rounded-md bg-bench p-3 text-sm text-mute">{a.topic === "ohms" ? <OhmsLaw doc={doc} volts={a.volts} led={a.parts.find((id) => doc.parts.find((p) => p.id === id)?.type === "led")} /> : (specOf(doc).chip === "esp32" ? ON_ESP32[a.topic] : specOf(doc).chip === "bcm2711" ? ON_PI[a.topic] : specOf(doc).language === "python" && ON_PYTHON[a.topic]) || WHY[a.topic]}</div>}
    </article>
  );
}
