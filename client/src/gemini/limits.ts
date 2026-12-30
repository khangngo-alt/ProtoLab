import { targetOf } from "../runtime/cpp/target";
import type { Board } from "../parts/types";

/** The Python libraries worth naming, per chip. A test checks each one against the simulator. */
export const PYTHON: Record<Exclude<Board["chip"], "avr">, string[]> = {
  rp2040: ["machine", "time", "math", "random", "dht", "ssd1306", "pico_i2c_lcd", "gpio_lcd", "imu", "ir_rx.nec"],
  esp32: ["machine", "time", "math", "random", "dht", "ssd1306", "pico_i2c_lcd", "gpio_lcd", "imu", "ir_rx.nec"],
  bcm2711: ["gpiozero", "RPi.GPIO", "time", "math", "random", "signal", "adafruit_dht", "RPLCD", "luma.oled", "mpu6050", "smbus2"],
};
export const langName = (b: Board) => (b.language === "cpp" ? "Arduino C++" : b.chip === "bcm2711" ? "Python" : "MicroPython");
/** What the simulator can run, in a few lines an AI can follow. */
export function limits(b: Board): string[] {
  const libs = b.language === "cpp" ? targetOf(b.chip).headers : PYTHON[b.chip as "rp2040"];
  return [
    `I run this in a simulator that only has these libraries: ${libs.join(", ")}.`,
    b.language === "cpp" ? "It can't run struct, class, pointers, references, templates or interrupts, so please don't use them." : "It can't run async, yield, threading or files, so please don't use them.",
    ...(b.chip === "esp32" || b.chip === "bcm2711" ? ["It has no Wi-Fi, Bluetooth or internet."] : []),
    ...(b.chip === "esp32" && b.language === "cpp" ? ["Use version 3 of the ESP32 Arduino core, such as ledcAttach(pin, frequency, bits)."] : []),
  ];
}
