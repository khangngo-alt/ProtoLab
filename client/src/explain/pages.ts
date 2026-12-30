/** One thing people often get wrong. `rule` is what the Lab TA calls it, when the TA can spot it. */
export interface Mistake { what: string; see: string; fix: string; rule?: string }
export interface Page {
  /** What the part is for, in a sentence or two. */
  use: string;
  mistakes: Mistake[];
  /** How it works inside. */
  inside: string[];
  /** What differs once it's on a real table. */
  real: string[];
  /** The finished circuit that comes with the page. */
  example: {
    /** What to look for after pressing Run. */
    see: string;
    /** The only boards it runs on, best first. None at all for one with its own supply. */
    boards?: string[];
    /** Why it can't use every board. */
    why?: string;
    /** Runs with no code to read. */
    noCode?: boolean;
  };
}
const UNO = "arduino-uno", NANO = "arduino-nano", PICO = "raspberry-pi-pico", ESP = "esp32-devkit", PI = "raspberry-pi-4";

const unpowered = (see: string): Mistake => ({ what: "Only the signal wire is connected", see, fix: "Every sensor and motor also needs its power wire and its GND wire. The signal wire only carries information.", rule: "part-unpowered" });
const backwards: Mistake = { what: "Power and GND are swapped", see: "The Lab TA stops you. On a real table the part gets hot and can be ruined in seconds.", fix: "Read the names printed next to the legs before you connect power, then swap the two wires.", rule: "part-backwards" };
const crossed: Mistake = { what: "SDA and SCL are swapped", see: "Nothing shows up, and nothing is damaged.", fix: "Swap the two wires. SDA carries the data, and SCL keeps the beat.", rule: "i2c-swapped" };
const address = (one: string, other: string): Mistake => ({ what: "The code uses the wrong address", see: "The wiring is right, but nothing answers.", fix: `Try ${one}, and if that's silent, ${other}. The I2C detective template finds the address for you.`, rule: "i2c-address" });
const bothLegs = (name: string): Mistake => ({ what: "Both legs are in the same row", see: `The ${name} does nothing, because the row already joins its two ends.`, fix: "Move one leg to another numbered row.", rule: "same-row" });
const blink = { see: "The LED blinks. The code switches the pin on and off, and the resistor keeps the current safe." };
const strip = { see: "The LED lights as soon as the board has power. The five holes in each numbered row do the joining.", noCode: true };
const spins = { see: "The motor spins from the battery. The board only tells the driver what to do." };
const beeps = "It beeps once a second";
const PIN_LOAD: Mistake = { what: "A pin is asked to power something big", see: "The part barely works, and the pin can be damaged.", fix: "A pin is for signals and small LEDs. Give motors their own supply and a driver.", rule: "motor-on-pin" };
const NINE_ON_5V: Mistake = { what: "A 9V battery goes to the 5V pin", see: "The Lab TA stops you. That pin leads straight to the chip, and 9 V destroys it.", fix: "On an Uno or Nano, battery power goes to VIN, which brings the voltage down first.", rule: "overvoltage" };
const NO_LOAD: Mistake = { what: "A wire joins power straight to GND", see: "The board switches off or gets hot. This is a short circuit.", fix: "Take that wire out. There must always be a part between power and GND.", rule: "short-circuit" };
const FIVE_ON_3V: Mistake = { what: "5V reaches one of its pins", see: "The Lab TA stops you. These pins only take 3.3V, and 5V can kill them.", fix: "Run parts from 3.3V where you can. Bring a 5V signal down with two resistors.", rule: "pin-overvolt" };
const BREADBOARD: Pick<Page, "mistakes" | "inside"> = {
  mistakes: [
    { what: "Both legs of a part are in one row", see: "The part does nothing. The row joins its two ends, so current goes around it.", fix: "Give each leg its own numbered row.", rule: "same-row" },
    { what: "The rails are used before they have power", see: "Nothing on the rail turns on.", fix: "Run one wire from the board's power pin to the + rail and one from GND to the − rail." },
    { what: "The centre gap is forgotten", see: "Two legs with the same number aren't connected.", fix: "Rows a to e and rows f to j are separate. A wire across the gap joins them." },
  ],
  inside: ["Under the holes are metal clips. Each clip joins the five holes of one half of a numbered row.", "The long rails along the edges are clips too, joined all the way along. They make it easy to share power and GND.", "The gap in the middle keeps the two halves apart, so a button or a chip can sit across it without joining its own legs."],
};

export const PAGES: Record<string, Page> = {
  [UNO]: {
    use: "A small computer that runs one program, again and again. Its pins switch parts on and off, and read what sensors say.",
    mistakes: [NINE_ON_5V, NO_LOAD, PIN_LOAD],
    inside: ["The black chip is an ATmega328P. It starts your program as soon as it has power, runs setup once, then repeats loop.", "A pin set as an output gives 5V or 0V. A pin set as an input feels whether it's near 5V or 0V.", "A0 to A5 can measure a voltage, as a number from 0 to 1023. The pins marked ~ can switch fast enough to dim an LED, which is called PWM."],
    real: ["Keep each pin to about 20 mA. One LED with its resistor is fine.", "Pins 0 and 1 also carry messages to the computer, so leave them free if you can.", "Unplug it before you change wires."],
    example: blink,
  },
  [NANO]: {
    use: "An Uno that fits in a breadboard. It has the same chip and runs the same programs, plus two more analog pins.",
    mistakes: [NINE_ON_5V, NO_LOAD, PIN_LOAD],
    inside: ["It has the same ATmega328P chip as the Uno, so the pins have the same numbers and do the same jobs.", "It sits across the centre gap, so every pin has free holes next to it for wires.", "A6 and A7 can only measure. They can't switch anything on, or read a button with digitalRead."],
    real: ["New ones often come with the legs loose, and need soldering.", "Some copies need a driver called CH340 before your computer can see them.", "Keep each pin to about 20 mA."],
    example: blink,
  },
  [PICO]: {
    use: "A small, fast board that fits in a breadboard and runs MicroPython. Its pins work at 3.3V.",
    mistakes: [FIVE_ON_3V, { what: "The number on the edge is used in the code", see: "The code runs, but nothing happens on your pin.", fix: "Code uses the GP number. GP15 is Pin(15), even though it's the 20th leg on the board.", rule: "code-pin" }, NO_LOAD],
    inside: ["The chip is an RP2040. It runs MicroPython, which reads your program line by line.", "Every GP pin can switch, read and dim. Only GP26, GP27 and GP28 can measure a voltage.", "VBUS gives the 5V from the USB cable. 3V3 gives the 3.3V that parts on its pins should use."],
    real: ["To install MicroPython, hold the BOOTSEL button while you plug it in, then copy the file over.", "Keep each pin to about 12 mA, so use at least 220 Ω with an LED.", "The Pico W looks the same, but its own LED is reached another way."],
    example: blink,
  },
  [ESP]: {
    use: "A powerful board with Wi-Fi and Bluetooth in real life, and pins that can feel a finger. Its pins work at 3.3V.",
    mistakes: [FIVE_ON_3V, { what: "An LED is on GPIO34, 35, 36 or 39", see: "It never lights.", fix: "Those four pins can only read. Any other GPIO pin can switch an LED.", rule: "input-only" }, { what: "Something holds GPIO12 HIGH", see: "It runs here, but a real board may restart over and over.", fix: "The board reads GPIO12 as it starts. Use another pin.", rule: "boot-pin" }],
    inside: ["The metal box holds the chip and its radio. It runs either Arduino C++ or MicroPython.", "Nearly every pin can dim an LED. The number after GPIO is the one your code uses.", "Nine pins can feel a touch, by noticing the small charge a finger adds."],
    real: ["Copies differ. Go by the names printed on your board, not by the position.", "If uploading fails, hold the BOOT button until it starts.", "With Wi-Fi on, only GPIO32 to 39 can still measure a voltage."],
    example: blink,
  },
  [PI]: {
    use: "A whole computer with a row of pins along its edge. Python programs on it can switch parts and read sensors at 3.3V.",
    mistakes: [FIVE_ON_3V, { what: "A knob goes straight to a pin", see: "The Lab TA says the pin can't measure it.", fix: "These pins only tell HIGH from LOW. Add the analog chip (MCP3008) and wire the knob to that.", rule: "no-analog" }, { what: "The position on the header is used as the pin number", see: "The code runs, but nothing happens on your pin.", fix: "Use the number after GPIO, not the count along the header.", rule: "code-pin" }],
    inside: ["It runs Linux from an SD card, with a screen and keyboard if you like. Your Python program is one of many running at once.", "gpiozero is the library that gives your code simple names, such as LED and Button.", "The first pins on the header give power: 3.3V for parts on its pins, and 5V for motors and sensors that need it."],
    real: ["Shut it down before you pull the plug, or the SD card can be damaged.", "Always check a wire twice near the 5V pins. They sit right next to the others.", "Keep each pin to about 16 mA."],
    example: blink,
  },
  "battery-9v": {
    use: "Power you can carry. It suits a circuit away from a computer, and the motor side of a driver.",
    mistakes: [NINE_ON_5V, { what: "An LED has only 220 Ω", see: "The LED gets too much current and wears out.", fix: "9 V pushes harder, so use 470 Ω or more.", rule: "led-overcurrent" }, { what: "Its − isn't joined to the board's GND", see: "Signals between the board and the battery's side don't get through.", fix: "Run a wire from the battery's − to any GND on the board.", rule: "ground-apart" }],
    inside: ["A chemical reaction inside pushes current out of the + and pulls it back in at the −.", "Current only flows when there's a complete path between the two."],
    real: ["Never join + and − directly. The battery gets hot.", "A small 9V battery is weak. It tires quickly with motors, where a pack of AA batteries lasts far longer.", "Don't carry a loose one with keys or coins."],
    example: { see: "A battery, a resistor and an LED. That's a whole circuit, with no board. 9 V pushes harder than 5 V, so it needs 470 Ω.", boards: [], noCode: true },
  },
  "battery-aa": {
    use: "Power you can carry, strong enough for motors. Each battery adds 1.5 V, so four of them make 6 V.",
    mistakes: [{ what: "It feeds VIN with only a few batteries", see: "The board starts badly, or not at all.", fix: "VIN needs 7 V or more. Use 6 batteries, or run only the motor from the pack.", rule: "vin-low" }, { what: "Its − isn't joined to the board's GND", see: "The motor or servo ignores the code.", fix: "Run a wire from the pack's − to any GND on the board.", rule: "ground-apart" }, { what: "One battery is in backwards", see: "The pack gives much less than it should.", fix: "Look at the + and − marks inside the holder. They change from slot to slot." }],
    inside: ["The holder joins the batteries in a row, so their voltages add up.", "AA batteries hold several times more energy than a 9V one, and can push out far more current."],
    real: ["Rechargeable AAs give about 1.2 V each, so four of them make 4.8 V.", "Take a battery out when you're done. Many holders have no switch.", "Don't mix old and new batteries."],
    example: { see: "Four batteries, a resistor and an LED. Click the pack and choose another number of batteries to see the brightness change.", boards: [], noCode: true },
  },
  buck: {
    use: "It turns a higher voltage into a lower one, such as 9 V into 5 V for a servo, and wastes very little on the way.",
    mistakes: [{ what: "The output is set too high", see: "The Lab TA stops you. The part it feeds would burn out.", fix: "Set the output before you connect anything to it.", rule: "part-overvolt" }, { what: "In and out are swapped", see: "Nothing gets power.", fix: "The battery goes to IN+ and IN−, and your parts to OUT+ and OUT−.", rule: "buck-ends" }, { what: "The input is too low", see: "The output sags below what you set.", fix: "It can only step down. Give it at least 1.5 V more than the output.", rule: "buck-low" }],
    inside: ["A switch turns on and off about 150,000 times a second. A coil and a capacitor smooth that into a steady voltage.", "Little is wasted, so when the voltage goes down, the current it can give goes up."],
    real: ["Turn the small screw while a meter is on the output. New ones can come set to anything, and it may take many turns.", "Above 2 A it gets hot.", "Cheap ones without a display look the same. Always measure first."],
    example: { see: "The battery gives 9 V, and the LED's side gets 5 V. Click the converter and change its output to see the LED change.", boards: [], noCode: true },
  },
  "bench-supply": {
    use: "Power you can set. Choose the voltage your parts need, and a limit on the current to protect them.",
    mistakes: [{ what: "The voltage is set too high for the part", see: "The Lab TA stops you before a sensor or a servo burns out.", fix: "Look up the part's voltage first, and set the supply before you connect it.", rule: "part-overvolt" }, { what: "Its − isn't joined to the board's GND", see: "Signals between the board and the supply's side don't get through.", fix: "Run a wire from − to any GND on the board.", rule: "ground-apart" }, { what: "The wires are swapped", see: "The Lab TA stops you. Backwards power ruins many parts at once.", fix: "Red goes to +, and black to −.", rule: "part-backwards" }],
    inside: ["It turns power from the wall into a steady voltage, and keeps it steady as parts switch on and off.", "When a circuit asks for more current than the limit, it lowers the voltage until the current fits."],
    real: ["Start with a low current limit, such as 0.1 A. A mistake then does far less harm.", "Switch the output off before you change wires."],
    example: { see: "The LED lights. Click the supply and turn the voltage down. Near 2 V the LED goes dark.", boards: [], noCode: true },
  },
  "breadboard-half": { use: "A board for building circuits without soldering. Push legs into its holes, and holes in the same row are joined.", ...BREADBOARD, real: ["If a part seems dead, push it in again. A loose leg is the most common fault of all.", "Trim long legs, so bare metal can't touch the leg next to it.", "It's for small currents. A motor's current should go through its own wires."], example: strip },
  "breadboard-full": { use: "The same board, twice as long. Use it when a circuit has a screen, or many parts side by side.", ...BREADBOARD, real: ["On many long boards the rails are cut in the middle. Join the two halves with short wires if the far end has no power.", "If a part seems dead, push it in again. A loose leg is the most common fault of all."], example: strip },
  resistor: {
    use: "It holds back current. Put one in line with an LED to protect it, or use a pair to bring a voltage down.",
    mistakes: [bothLegs("resistor"), { what: "It's too small for the LED", see: "The LED shines too brightly, and wears out.", fix: "Use 220 Ω with 3.3V or 5V, and 470 Ω with 9V.", rule: "led-overcurrent" }, { what: "It's far too big", see: "The LED is so dim that it looks broken.", fix: "Check the stripes. 220 Ω is red, red, brown, and 10 kΩ is brown, black, orange.", rule: "led-dark" }],
    inside: ["It's a thin film that current has to squeeze through. More ohms means less current.", "Ohm's Law says how much: current = voltage ÷ resistance. 3 V across 220 Ω gives about 14 mA.", "It works the same in both directions, so it can't be put in backwards."],
    real: ["The coloured stripes give the value. A gold stripe goes last, and means it can be 5% off.", "An ordinary one is made for a quarter of a watt. If it's too hot to touch, something is wrong."],
    example: { see: "Two equal LEDs. The one with 220 Ω is bright, and the one with 1 kΩ is dim, because less current gets through.", noCode: true },
  },
  capacitor: {
    use: "It stores a little charge and gives it back. Use one to smooth bumps in the power, or to make something fade.",
    mistakes: [{ what: "An electrolytic one is in backwards", see: "The Lab TA stops you. A real one can swell and burst.", fix: "The stripe marks the − leg. Face it towards GND.", rule: "cap-reversed" }, { what: "The voltage is higher than its rating", see: "The Lab TA stops you, because it can fail with a pop.", fix: "Pick one rated well above your supply, such as 16 V for a 5 V circuit.", rule: "cap-overvoltage" }],
    inside: ["Two metal sheets sit very close together without touching. Charge piles up on them, and flows back when it can.", "A resistor sets how fast it fills. Bigger parts take longer: 1 kΩ × 1000 µF is about one second."],
    real: ["It keeps its charge after the power is off. Small ones here are harmless, but never open a mains power supply.", "Put 0.1 µF next to a chip's power legs, and about 100 µF next to a motor. It stops odd restarts."],
    example: { see: "Hold the button and the LED lights. Let go and it fades out slowly, running on the charge in the capacitor.", noCode: true },
  },
  pushbutton: {
    use: "It joins two wires while you hold it down. Code can read that and react.",
    mistakes: [{ what: "Nothing holds the pin steady", see: "The code sees presses that never happened.", fix: "Set the pin as an input with a pull-up. It then rests HIGH, and a press makes it LOW.", rule: "floating-input" }, { what: "Both wires are on the same side", see: "The code thinks it's always pressed.", fix: "The two legs on one side are always joined. Use one leg from each side of the button." }, { what: "The code expects HIGH for a press", see: "Everything happens the wrong way round.", fix: "With a pull-up, pressed reads LOW and released reads HIGH." }],
    inside: ["Four legs, but only two sides. The legs on each side are always joined to each other.", "Pressing pushes a small metal plate down that bridges the two sides."],
    real: ["The metal bounces for a few thousandths of a second, so one press can count as several. Waiting 20 ms before you read again fixes that.", "Press it firmly into the breadboard, across the gap."],
    example: { see: "The LED is on until you hold the button down." },
  },
  "touch-pad": {
    use: "A piece of metal that feels your finger. It works as a button with no moving parts, on an ESP32.",
    mistakes: [{ what: "It's on a pin that can't feel a touch", see: "Touching it does nothing.", fix: "Use GPIO4, 13, 14, 27, 32 or 33.", rule: "touch-pin" }, { what: "The number for \"touched\" is guessed", see: "The code reacts all the time, or never.", fix: "Print the reading first, touched and untouched, then pick a number between the two." }],
    inside: ["The board keeps charging and emptying the pad, and counts how long that takes.", "Your body stores a little charge too. With a finger there it takes longer, so the reading changes."],
    real: ["A coin, foil or a banana works. Keep the wire short, because a long one picks up noise.", "The readings drift with the weather, so check the number again if it stops working."],
    example: { see: "Press and hold the pad. Each touch switches the LED on or off.", boards: [ESP], why: "Of the boards here, only an ESP32 can feel a touch." },
  },
  "slide-switch": {
    use: "A switch that stays where you leave it. Use it to choose between two modes, or as an on and off switch.",
    mistakes: [{ what: "The middle leg isn't connected", see: "Sliding it changes nothing.", fix: "The middle leg is the one that switches sides. Wire it to your pin.", rule: "switch-middle" }, { what: "Power, GND and the middle leg are mixed up", see: "The Lab TA warns that sliding it would short the power.", fix: "Power and GND go on the two outer legs, never on the middle one.", rule: "switch-short" }],
    inside: ["A small metal clip always joins the middle leg to one of its neighbours. Sliding moves the clip across.", "Its pin is always on power or on GND, so it needs no pull-up."],
    real: ["It's made for signals and small currents, not for wall power.", "The legs of many cheap ones are too short for a breadboard. Choose one made for it."],
    example: { see: "Click the switch to slide it. The LED follows, and stays that way when you let go." },
  },
  potentiometer: {
    use: "A knob your code can read. Use it to set a brightness, a speed or an angle.",
    mistakes: [{ what: "Only one outer leg is connected", see: "The reading hardly moves, whatever you do.", fix: "One outer leg goes to power and the other to GND.", rule: "knob-end" }, { what: "Power goes to the middle leg", see: "The Lab TA stops you. At the end of its turn, power would run straight to GND.", fix: "Power and GND go on the outer legs. The middle one goes to an analog pin.", rule: "knob-short" }, { what: "The middle leg isn't connected", see: "The code reads nothing useful.", fix: "Wire it to an analog pin. That's where the voltage comes out.", rule: "knob-middle" }],
    inside: ["Inside is one long resistor, bent into a ring. Turning the knob slides a contact along it.", "The contact splits the voltage in two. Halfway round, it sits at half of it."],
    real: ["If it works backwards, swap the two outer wires.", "The readings jump by one or two even when you don't touch it. That's normal."],
    example: { see: "Turn the knob and the LED gets brighter or dimmer. The Serial monitor shows the reading." },
  },
  ldr: {
    use: "It senses light. Use it for a lamp that comes on when it gets dark.",
    mistakes: [{ what: "The 10 kΩ resistor is missing", see: "The reading is stuck at one end, in any light.", fix: "The pin has to sit between the sensor and a 10 kΩ resistor.", rule: "light-stuck" }, { what: "The number for \"dark\" is guessed", see: "The light comes on at the wrong time.", fix: "Print the reading in your own room first, then pick a number between light and dark." }],
    inside: ["It's a resistor that light changes. In the dark it is around 200 kΩ, and in bright sun around 500 Ω.", "The board can only measure voltage. The partner resistor shares the voltage with it, and the share shifts with the light."],
    real: ["Point it away from the lamp it controls, or the two will make each other flicker.", "It takes a moment to settle when the light changes."],
    example: { see: "Click the light sensor and slide Light down. The LED comes on when it gets dark." },
  },
  "ir-receiver": {
    use: "It hears a remote control. Each button sends its own number, so your code can tell them apart.",
    mistakes: [unpowered("No button does anything."), backwards, { what: "It runs from 5V on a 3.3V board", see: "The Lab TA stops you. Its signal would be 5V too.", fix: "Wire VCC to 3.3V. It works just as well.", rule: "pin-overvolt" }, { what: "The code forgets resume()", see: "Only the first press works.", fix: "Call IrReceiver.resume() after each message, so there is room for the next." }],
    inside: ["The remote flashes a light you can't see, 38,000 times a second. The receiver ignores everything slower, such as sunlight.", "Long and short gaps between the flashes spell out a number. This way of sending is called NEC."],
    real: ["Point your phone's camera at the remote and press a button. You can often see it flash.", "Another remote sends other numbers. Print them first, then change your code.", "Pull the plastic strip out of a new remote, or its battery isn't connected.", "On a Raspberry Pi it can miss a press now and then, because the Pi is busy with other things too."],
    example: { see: "Press the power button on the remote. The LED turns on, and the next press turns it off." },
  },
  soil: {
    use: "It tells how wet the soil is. Use it for a light that says when a plant needs water.",
    mistakes: [unpowered("The reading means nothing, in dry soil or in wet."), { what: "Aout is on a pin that can't measure", see: "The code only ever sees HIGH or LOW.", fix: "Use an analog pin. A Raspberry Pi needs the analog chip (MCP3008).", rule: "no-analog" }, { what: "The code expects a higher number for wetter soil", see: "The light comes on just after you water the plant.", fix: "This sensor works the other way round: the wetter the soil, the lower the number." }],
    inside: ["The blade stores a tiny charge, and water around it lets it store more. A chip on the board turns that into a voltage.", "Nothing metal touches the soil, so it doesn't rust. The cheap kind with two bare prongs does."],
    real: ["Push it in up to the line, and keep the parts at the top dry. Water there ruins it.", "Every one is a little different. Print the reading in dry soil and in a glass of water, then pick your limit between the two."],
    example: { see: "Drag the slider above the plant down until the soil is dry. The LED comes on, and goes off again once there is water." },
  },
  mcp3008: {
    use: "It measures voltage for a board that can't. On a Raspberry Pi, it's how you read a knob or a light sensor.",
    mistakes: [{ what: "The data wires are mixed up", see: "Every reading comes out as 0.", fix: "CLK goes to GPIO11, DOUT to GPIO9, DIN to GPIO10 and CS to GPIO8.", rule: "mcp-wires" }, { what: "VREF or AGND is left empty", see: "The readings mean nothing.", fix: "VREF goes to 3.3V, and AGND and DGND both go to GND.", rule: "mcp-power" }, { what: "It runs from 5V", see: "The Lab TA stops you, because it would send 5V back to the Pi.", fix: "Run it from 3.3V.", rule: "pin-overvolt" }],
    inside: ["It compares each input with VREF, and answers with a number from 0 to 1023.", "It talks over four wires, called SPI. CS says \"listen\", CLK keeps the beat, DIN carries the question and DOUT the answer."],
    real: ["The notch marks the end with pin 1. Check it before you give it power.", "Press the legs a little closer together on a table, and it slides into the breadboard."],
    example: { see: "Turn the knob and the LED gets brighter or dimmer. The Serial monitor shows the reading.", boards: [PI], why: "The other boards can measure voltage by themselves." },
  },
  "hc-sr04": {
    use: "It measures how far away something is, with sound. Use it for a parking alarm, or a robot that stops in time.",
    mistakes: [{ what: "Trig and Echo are swapped", see: "The distance is always 0.", fix: "Swap the two wires, or swap the two numbers in the code.", rule: "echo-swapped" }, { ...backwards }, { ...FIVE_ON_3V, what: "Echo goes straight to a 3.3V pin", fix: "Echo gives 5V. On a Pico, ESP32 or Raspberry Pi, take it through 1 kΩ to the pin, with 2 kΩ from the pin to GND." }],
    inside: ["One of its two eyes sends a click too high to hear. The other listens for the echo.", "Echo stays HIGH for as long as the sound was away. Sound needs about 58 millionths of a second for every centimetre, there and back."],
    real: ["Soft things such as curtains swallow the sound, and slanted ones send it elsewhere.", "Wait about 60 ms between readings, so an old echo can't confuse it.", "It works from about 2 cm to 4 m."],
    example: { see: "Drag the box in front of the sensor. The closer it gets, the faster the beeps." },
  },
  dht: {
    use: "It measures temperature and humidity, over one wire. It's the start of a small weather station.",
    mistakes: [unpowered("Every reading fails."), backwards, { what: "It's read too often", see: "Readings repeat, or fail.", fix: "Wait 2 seconds between readings." }],
    inside: ["A small chip measures the air, and sends both numbers as a quick burst of pulses. The library turns those back into numbers.", "The blue one is a DHT11. The white one is a DHT22, which is more precise and also works below freezing."],
    real: ["Many bare ones need a 10 kΩ resistor from Data to VCC. The ones on a small board already have it.", "Keep it away from the board's own warmth, or it reads too high."],
    example: { see: "Open the Serial monitor, then drag the temperature above the sensor. The numbers follow." },
  },
  pir: {
    use: "It notices when a person or an animal moves. Use it for a light that turns itself on, or an alarm.",
    mistakes: [unpowered("It never notices anything."), { what: "It runs from 3.3V", see: "It works badly, or not at all.", fix: "This sensor needs 5V. Its signal is only 3.3V, so it's safe for every board.", rule: "part-undervolt" }, backwards],
    inside: ["It sees heat, as invisible light. The white dome splits its view into stripes.", "Something warm that moves from one stripe to the next makes it go HIGH. Sitting still doesn't."],
    real: ["Give it up to a minute after power on. Here it only takes five seconds.", "Two small screws set how far it sees and how long it stays HIGH.", "Sunlight and heaters can set it off."],
    example: { see: "Give it five seconds to warm up, then press Wave. The LED lights for a few seconds." },
  },
  mpu6050: {
    use: "It feels which way is down, and how fast it's turning. Use it for a level, a game controller or a balancing robot.",
    mistakes: [crossed, address("0x68", "0x69"), unpowered("Nothing answers.")],
    inside: ["Tiny weights on springs, made of silicon, shift when it tilts. The chip measures how far.", "It talks over two wires, called I2C. Several parts can share them, because each has its own address."],
    real: ["Shaking looks like tilting to it. Averaging a few readings helps.", "It's never exactly level at rest. Note what it reads on a flat table, and take that away."],
    example: { see: "Open the Serial monitor, then drag the pad above the sensor to tilt it." },
  },
  led: {
    use: "A small light. It's the simplest way for a circuit to show you something.",
    mistakes: [{ what: "There's no resistor", see: "It flashes brightly and burns out.", fix: "Always put a resistor in line with it. 220 Ω suits 3.3V and 5V.", rule: "led-no-resistor" }, { what: "It's in backwards", see: "It stays dark, but isn't damaged.", fix: "Turn it around. The long leg faces the power, and the short leg faces GND.", rule: "led-reversed" }, bothLegs("LED")],
    inside: ["Current can only pass one way, from the long leg to the short one. On the way it turns into light.", "Below about 2 V it does nothing. Just above that it takes as much current as it can get, which is why it needs a resistor.", "Blue and white ones need about 3 V."],
    real: ["If the legs have been cut, look for the flat edge on the rim. That side is the short leg.", "Its colour comes from the material inside, not from the plastic."],
    example: blink,
  },
  "rgb-led": {
    use: "Three lights in one: red, green and blue. Mix them to make any colour.",
    mistakes: [{ what: "The longest leg isn't connected", see: "No colour lights at all.", fix: "All three colours share that leg. It goes to GND on a common cathode LED.", rule: "common-open" }, { what: "It's wired for the other kind", see: "It stays dark.", fix: "On a common anode LED the longest leg goes to power, and the code works the other way round.", rule: "common-wrong" }, { what: "The three colours share one resistor", see: "The colours change each other, and mostly red wins.", fix: "Give each colour its own 220 Ω." }],
    inside: ["Three tiny LEDs sit side by side, so close that your eye mixes them.", "The code sets each one's brightness by switching it very fast. Red and blue together make purple."],
    real: ["Same numbers, different shades: green often looks brighter than red. Adjust by eye.", "A piece of paper in front blends the colours nicely."],
    example: { see: "The LED glows purple, a mix of red and blue. Change the numbers in the code to mix another colour." },
  },
  "seven-segment": {
    use: "It shows one digit, made of seven bars. Good for a counter, a dice or a timer.",
    mistakes: [{ what: "The middle leg isn't connected", see: "Nothing lights at all.", fix: "All the bars share it. It goes to GND on a common cathode display.", rule: "common-open" }, { what: "It's wired for the other kind", see: "It stays dark.", fix: "On a common anode display the middle leg goes to power, and the code works the other way round.", rule: "common-wrong" }, { what: "Two segment wires are swapped", see: "The digits look wrong, though every bar lights.", fix: "Light one bar at a time and check its letter." }],
    inside: ["Every bar is an LED of its own, named a to g, and the dot is dp.", "The code decides which bars make each digit. A 1 is only b and c."],
    real: ["Use a resistor for each bar, not one on the middle leg, or a 1 shines brighter than an 8.", "The two middle legs are the same connection, so you only need one."],
    example: { see: "The display counts from 0 to 9, and starts again.", boards: [UNO], why: "It needs eight wires, so this one comes ready made on an Uno." },
  },
  "buzzer-active": {
    use: "It beeps whenever it has power. The easiest way to make a sound, always on the same note.",
    mistakes: [{ what: "It's in backwards", see: "It stays silent.", fix: "The long leg goes to the pin, and the short leg to GND.", rule: "buzzer-reversed" }, { what: "It's used to play a tune", see: "Every note sounds the same, or crackles.", fix: "Use a passive buzzer for tunes." }],
    inside: ["A small circuit inside makes the note. All it needs from you is power.", "Your code only switches the pin on and off."],
    real: ["The sticker keeps it quiet in the box. Peel it off for full volume.", "To tell the two kinds apart, touch it to 5V. An active one beeps, and a passive one only clicks."],
    example: { see: `${beeps}, always on the same note.` },
  },
  "buzzer-passive": {
    use: "A tiny speaker. It can play any note, so it can play a tune.",
    mistakes: [{ what: "The pin is only switched on", see: "You hear one click, then nothing.", fix: "It needs a pin that keeps switching. That's what tone() does, or PWM in Python." }, { ...bothLegs("buzzer"), rule: undefined, what: "Both legs lead to the same place", see: "It stays silent.", fix: "One leg goes to the pin, and the other to GND." }],
    inside: ["A thin disc bends each time the voltage changes. Bending it 440 times a second makes the note A.", "The faster the pin switches, the higher the note."],
    real: ["Its volume depends a lot on the note. Try a few between 2000 and 4000.", "A 100 Ω resistor in line makes it quieter."],
    example: { see: `${beeps}. Change the number for the note in the code, and the pitch changes.` },
  },
  servo: {
    use: "A motor that turns to an exact angle and stays there. Use it for an arm, a gate or a steering wheel.",
    mistakes: [{ ...unpowered("The arm doesn't move."), fix: "Red goes to 5V and brown to GND. The orange wire only tells it where to turn." }, backwards, { what: "It runs from more than 6 V", see: "The Lab TA stops you before it burns out.", fix: "Use the board's 5V, or a supply set to 5 V.", rule: "part-overvolt" }, { what: "Several servos share the board's 5V", see: "The board restarts whenever they move.", fix: "Give them their own 5 V supply, and join its − to the board's GND." }],
    inside: ["It holds a small motor, some gears and a knob on the same shaft. The knob tells it where it is.", "The signal is a pulse, 50 times a second. The length of the pulse sets the angle."],
    real: ["If it buzzes at 0 or 180, it's pushing against its own stop. Stay a few degrees away.", "Don't turn the arm by hand while it has power. The gears are small.", "Its wires come in other colours too. The middle one is nearly always power."],
    example: { see: "The arm swings from one side to the other and back." },
  },
  "dc-motor": {
    use: "It spins. Use it for a fan or a wheel, together with a motor driver.",
    mistakes: [{ what: "It's wired straight to a pin", see: "The Lab TA stops you. It needs far more current than a pin can give.", fix: "Put a motor driver between them, and run the motor from a battery.", rule: "motor-on-pin" }, { what: "It turns the wrong way", see: "The wheel goes backwards.", fix: "Swap its two wires, or swap IN1 and IN2 in the code." }],
    inside: ["Current through a coil makes it a magnet, which pushes against the magnets around it.", "More voltage makes it faster. Swapping the two wires makes it turn the other way."],
    real: ["It takes the most current when it starts, or when something holds it still.", "It makes electrical noise that can restart a board. A capacitor across its two wires helps.", "Keep hair and fingers away from a spinning fan."],
    example: spins,
  },
  npn: {
    use: "A switch with no moving parts. A tiny current from a pin turns a much larger one on, such as a fan's.",
    mistakes: [{ what: "The base has no resistor", see: "The Lab TA stops you. Too much current flows out of the pin.", fix: "Put 1 kΩ between the pin and the base, or 470 Ω on a 3.3V board.", rule: "base-no-resistor" }, { what: "The outer legs are swapped", see: "The motor barely turns, or doesn't turn at all.", fix: "With the flat side facing you, the legs are E, B and C. E goes to GND.", rule: "npn-legs" }, { what: "The base resistor is too large", see: "The motor is weak, and the transistor gets warm.", fix: "Use a smaller one. 1 kΩ suits most small motors.", rule: "base-weak" }],
    inside: ["Current into the base opens the way from C to E. About 100 times as much can flow there.", "It works in one direction only, so a motor behind it can't be reversed. An L298N can do that."],
    real: ["A motor kicks back when it stops. Put a diode across its two wires, stripe towards +, or the transistor may die.", "Not every type has its legs in the same order. Look yours up by the number printed on it.", "Up to about half an amp is fine. Bigger motors need a driver."],
    example: { see: "The motor spins from the batteries. The pin gives only a few thousandths of an amp." },
  },
  stepper: {
    use: "A motor that moves in exact small steps, so you always know how far it has turned. Use it for a dial or a clock.",
    mistakes: [{ what: "The code names the pins in plain order", see: "The motor hums and shakes but doesn't turn.", fix: "The Stepper library wants IN1, IN3, IN2, IN4, with the middle two swapped.", rule: "stepper-order" }, { what: "It's asked to turn too fast", see: "It loses steps, or only hums.", fix: "Stay at 15 turns a minute or less.", rule: "stepper-fast" }, { what: "It's wired straight to the pins", see: "The Lab TA stops you. Each coil takes more than a pin can give.", fix: "Put a ULN2003 driver in between.", rule: "motor-on-pin" }],
    inside: ["Four coils sit around a magnet. Switching them on one after another pulls the magnet around.", "Gears inside slow it down 64 times. That takes 2048 steps for one turn, and makes it strong."],
    real: ["It doesn't know where it is when it gets power. Move it to a known place first.", "It gets warm even when it stands still, because its coils stay on. That's normal.", "The plug only fits the driver one way."],
    example: { see: "The motor keeps turning, a small step at a time. Watch the four lights on the driver run along." },
  },
  uln2003: {
    use: "It sits between the board and a stepper motor. Four small signals go in, and four strong switches come out.",
    mistakes: [{ what: "Only the signal wires are connected", see: "The motor doesn't move.", fix: "Wire + to 5V and − to GND. The four signals only say when to switch.", rule: "part-unpowered" }, { what: "The battery's − isn't joined to the board", see: "The driver ignores the code.", fix: "The battery's −, the driver's − and the board's GND all have to meet.", rule: "ground-apart" }, backwards],
    inside: ["Each switch is two transistors in a row, so a very small current is enough to control it.", "A switch only joins its coil to GND. The motor's red wire brings the power."],
    real: ["The four lights show which coils are on. If they run in order and the motor still hums, check its plug.", "For longer use, give it its own 5 V or 4 AA batteries, not the board's 5V."],
    example: { see: "The four lights run along, and the motor turns with them." },
  },
  l298n: {
    use: "It sits between the board and a motor. Small signals go in, and the battery's power comes out. It can run two motors.",
    mistakes: [{ what: "The GNDs aren't joined", see: "The motor ignores the code.", fix: "The battery's −, the driver's GND and the board's GND all have to meet.", rule: "ground-apart" }, { what: "The motor runs from the board's 5V", see: "It turns weakly, and the board may restart.", fix: "Wire the driver's 12V pin to a battery. The driver uses up about 2 V by itself.", rule: "motor-on-board" }, { what: "The jumper is on while the code sets a speed", see: "The motor is always at full speed.", fix: "Take the ENA jumper off, then wire ENA to a PWM pin.", rule: "jumper-on" }],
    inside: ["Four switches sit around each motor. Closing one pair sends the current one way, and the other pair sends it back.", "IN1 and IN2 choose the direction. ENA switches the motor on, and switching it very fast sets the speed."],
    real: ["The metal fins get hot with a big motor. That's what they're for.", "The pin marked 12V takes anything from about 5 V up.", "Its 5V pin is an output here. Don't join it to the board's 5V."],
    example: spins,
  },
  "lcd-i2c": {
    use: "A screen with two rows of 16 letters. It only needs four wires, so it's the easy one to start with.",
    mistakes: [crossed, address("0x27", "0x3F"), { what: "The contrast is too low", see: "The light is on, but there are no letters.", fix: "Turn the small blue screw on the back until they appear.", rule: "lcd-contrast" }],
    inside: ["Liquid crystals turn dark where there's a voltage, and block the light behind them.", "The small board on the back listens on two wires, called I2C, and works the screen's many pins for you."],
    real: ["It holds SDA and SCL at 5V. A Pico or an ESP32 needs a level shifter, or two resistors on each wire.", "It writes over old letters but doesn't clear the rest. Clear the row first, or add spaces."],
    example: { see: "Hello appears on the screen. Change the words in the code and run it again.", boards: [UNO, NANO], why: "It holds its two data wires at 5V, which is too much for a 3.3V board." },
  },
  "lcd-1602": {
    use: "The classic screen from starter kits, with two rows of 16 letters. It needs more wires, but no address.",
    mistakes: [{ what: "RW is left empty", see: "The screen ignores everything you send.", fix: "Wire RW to GND.", rule: "lcd-rw" }, { what: "V0 is left empty", see: "The screen looks blank, though the light is on.", fix: "V0 sets the contrast. Wire it to the middle of a 10 kΩ knob, or to GND for the strongest.", rule: "lcd-contrast" }, { what: "The code's pins don't match the wires", see: "You see boxes, or nonsense.", fix: "The order in the code is RS, E, D4, D5, D6, D7.", rule: "lcd-pins" }],
    inside: ["Its own chip keeps the letters and draws them. Your code only sends each letter once.", "Every letter travels in two halves, over D4 to D7. A pulse on E says \"read them now\"."],
    real: ["The legs come loose in the box, and have to be soldered on.", "The light needs a 220 Ω resistor. Some screens have one built in, but another does no harm."],
    example: { see: "Hello appears on the screen. V0 is on GND here, which gives the strongest letters. With a knob you can adjust them.", boards: [UNO], why: "It needs twelve wires, so this one is laid out for an Uno." },
  },
  oled: {
    use: "A small, sharp screen for words, numbers and shapes. It glows by itself, and only needs four wires.",
    mistakes: [crossed, address("0x3C", "0x3D"), { what: "The code never says \"show\"", see: "The screen stays black, with no error.", fix: "Drawing happens in memory first. Call display() in C++, or show() in Python, to send it to the screen." }, backwards],
    inside: ["It has 128 by 64 dots, and each one is a tiny light. Black dots are simply off.", "It talks over two wires, called I2C, and shares them happily with other parts."],
    real: ["The order of the legs differs. Some start with GND and some with VCC, so always read the names.", "A picture left on for months leaves a faint shadow. Clear the screen when nobody is looking."],
    example: { see: "Hello appears on the screen. Change the words in the code and run it again." },
  },
};
/** The page for a part. Every part has one. */
export const pageOf = (type: string): Page | undefined => PAGES[type];
/** The board this part's example uses when the student has `board`, or null when it uses none. */
export function exampleBoard(type: string, board: string): string | null {
  if ([UNO, NANO, PICO, ESP, PI].includes(type)) return type;
  const only = PAGES[type].example.boards;
  return !only ? board : only.includes(board) ? board : only[0] ?? null;
}
