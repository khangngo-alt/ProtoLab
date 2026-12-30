import type { Board } from "../../parts/types";
import { HEADERS } from "../libraries";
import { CONSTANTS, ESP32_CONSTANTS, ESP32_NATIVES, NATIVES, SERIAL, STRING_METHODS, type Native } from "../natives";
import type { Scalar, Type } from "./parser";

/** What a sketch is compiled for. The same C++ means different things on different chips. */
export interface Target {
  /** Numbers here are 32 bits wide, where the Uno's are 16. */
  wide: boolean;
  int: Scalar; uint: Scalar;
  /** What `double` and a plain 1.5 are. On an Uno both are ordinary floats. */
  double: Scalar;
  natives: Record<string, Native>; serial: Record<string, Native>; strings: Record<string, Native & { mutates?: boolean }>;
  constants: Record<string, { t: Scalar; v: number }>;
  /** The files a sketch can include, with the ones worth naming first. */
  headers: string[];
  /** Names that exist on a real board but not here, and what to say about each. */
  refused: Record<string, string>;
  /** Bytes for variables, as messages put it. */
  memory: { bytes: number; most: number };
  /** The I2C pins when the sketch doesn't choose. Undefined where there is only one pair. */
  bus?: [sda: number, scl: number];
}
const only = (file: string, use: string, board: string) => `${file} is for ${board}. Use #include <${use}> instead. The rest of the code stays the same.`;
const OLD_IR = "This is how older versions of the library worked. Now there is one object that is ready to use: IrReceiver.begin(2); in setup(), then if (IrReceiver.decode()) { ... IrReceiver.resume(); } in loop(). The button's number is IrReceiver.decodedIRData.command.";
const IR = { IRrecv: OLD_IR, decode_results: OLD_IR };
const WIFI = "Wi-Fi and Bluetooth aren't in ProtoLab yet, so this part of the sketch can't run here. Everything on the pins works.";
const LEDC = "Newer versions of the ESP32's Arduino software set up fading by pin, with no channel.";
const TASKS = "ProtoLab runs one program at a time, so tasks on the second core aren't available. Use millis() to share the time in loop().";
const SLEEP = "Sleep modes aren't in ProtoLab yet. Use delay() to wait.";
const files = (skip: string) => { const all = Object.keys(HEADERS).filter((h) => h !== skip), side = ["Adafruit_GFX.h", "Adafruit_Sensor.h", "SPI.h"]; return [...all.filter((h) => !side.includes(h)), ...side]; };

export const AVR: Target = {
  wide: false, int: "i16", uint: "u16", double: "float", natives: NATIVES, serial: SERIAL, strings: STRING_METHODS, constants: CONSTANTS, headers: files("ESP32Servo.h"), memory: { bytes: 2048, most: 2048 },
  refused: {
    ...IR,
    "ESP32Servo.h": only("ESP32Servo.h", "Servo.h", "the ESP32"), "WiFi.h": "This board has no Wi-Fi.", INPUT_PULLDOWN: "This board has no pull-down resistors inside. Use INPUT_PULLUP, or add a 10 kΩ resistor to GND.",
    ...Object.fromEntries(Object.keys(ESP32_NATIVES).map((n) => [n, `${n}() only works on an ESP32.`])),
  },
};

const widen = <T extends Type>(t: T): T => (t === "i16" ? "i32" : t === "u16" ? "u32" : t) as T;
const wide = <N extends Native>(from: Record<string, N>): Record<string, N> => Object.fromEntries(Object.entries(from).map(([k, n]) => [k, { ...n, args: n.args.map(widen), ret: widen(n.ret) }]));
const MATHS = ["atan2", "atan", "asin", "acos", "sqrt", "sin", "cos", "tan", "log", "exp", "floor", "ceil", "fabs", "pow"];
const natives = wide({ ...NATIVES, ...ESP32_NATIVES });
for (const m of MATHS) natives[m] = { ...natives[m], args: natives[m].args.map(() => "double"), ret: "double" };
natives.isnan = { ...natives.isnan, args: ["double"] };
natives.round = { ...natives.round, args: ["double"] };

export const ESP32: Target = {
  wide: true, int: "i32", uint: "u32", double: "double", natives, serial: wide(SERIAL), strings: wide(STRING_METHODS), headers: files("Servo.h"), memory: { bytes: 320_000, most: 40_000 }, bus: [21, 22],
  constants: Object.fromEntries(Object.entries({ ...Object.fromEntries(Object.entries(CONSTANTS).filter(([k]) => !/^A\d$/.test(k))), ...ESP32_CONSTANTS }).map(([k, c]) => [k, { t: k === "PI" ? "double" : widen(c.t), v: k === "PI" ? Math.PI : c.v }])),
  refused: {
    ...IR,
    "Servo.h": only("Servo.h", "ESP32Servo.h", "Arduino boards"),
    ...Object.fromEntries(["WiFi.h", "WiFiClient.h", "WiFiServer.h", "WebServer.h", "HTTPClient.h", "ESPAsyncWebServer.h", "PubSubClient.h", "BluetoothSerial.h", "BLEDevice.h", "esp_now.h", "WiFi", "BluetoothSerial"].map((n) => [n, WIFI])),
    ledcSetup: `${LEDC} Replace ledcSetup() and ledcAttachPin() with one line: ledcAttach(pin, 5000, 8);`,
    ledcAttachPin: `${LEDC} Replace ledcSetup() and ledcAttachPin() with one line: ledcAttach(pin, 5000, 8);`,
    ledcDetachPin: `${LEDC} This one is now ledcDetach(pin);`,
    dacWrite: "ProtoLab doesn't have the ESP32's two analog outputs yet. analogWrite() can fade an LED on any output pin.",
    hallRead: "hallRead() was removed from the ESP32's Arduino software.",
    touchAttachInterrupt: "Interrupts aren't in ProtoLab yet. Read the pad in loop() with touchRead().",
    ...Object.fromEntries(["xTaskCreate", "xTaskCreatePinnedToCore", "vTaskDelay"].map((n) => [n, TASKS])),
    ...Object.fromEntries(["esp_deep_sleep_start", "esp_light_sleep_start", "esp_sleep_enable_timer_wakeup"].map((n) => [n, SLEEP])),
  },
};
export const targetOf = (chip: Board["chip"]): Target => (chip === "esp32" ? ESP32 : AVR);
/** The Servo library's file on this chip. */
export const servoFile = (chip: Board["chip"]) => (chip === "esp32" ? "ESP32Servo.h" : "Servo.h");
