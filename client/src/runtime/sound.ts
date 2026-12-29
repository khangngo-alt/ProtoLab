import { create } from "zustand";

const KEY = "protolab:mute";
/** Square waves are harsh, so this stays quiet. */
const VOLUME = 0.03;
let audio: AudioContext | null = null;
const voices = new Map<string, { osc: OscillatorNode; gain: GainNode }>();

/** Plays exactly these notes, in hertz by part, and lets every other one fall silent. */
export function play(sounds: Record<string, number>) {
  const wanted = useSound.getState().muted ? {} : sounds;
  // Browsers only allow sound after a click. Pressing Run is one, so the first note is the time to ask.
  if (!audio) { if (!Object.keys(wanted).length || typeof AudioContext === "undefined") return; audio = new AudioContext(); }
  const now = audio.currentTime;
  for (const [id, v] of voices) if (!(id in wanted)) { v.gain.gain.setTargetAtTime(0, now, 0.004); v.osc.stop(now + 0.05); voices.delete(id); }
  for (const [id, hz] of Object.entries(wanted)) {
    let v = voices.get(id);
    if (!v) {
      v = { osc: audio.createOscillator(), gain: audio.createGain() };
      v.osc.type = "square"; v.gain.gain.value = 0;
      v.osc.connect(v.gain).connect(audio.destination);
      v.osc.start(); v.gain.gain.setTargetAtTime(VOLUME, now, 0.004);
      voices.set(id, v);
    }
    if (Math.abs(v.osc.frequency.value - hz) > 0.5) v.osc.frequency.setValueAtTime(hz, now);
  }
}
export const useSound = create<{ muted: boolean; toggle(): void }>((set, get) => ({
  muted: typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1",
  toggle() { const muted = !get().muted; set({ muted }); localStorage.setItem(KEY, muted ? "1" : "0"); if (muted) play({}); },
}));
