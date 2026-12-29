import type { Advice } from "../circuit/coach";

export interface Reply { tone: "good" | "retry"; text: string }
export interface CoachView { now?: Advice; later: Advice[]; reply?: Reply }

const PRAISE: Record<string, string> = {
  led: "That's it. The LED now has a complete, safe loop.",
  btn: "That's it. Pressing the button now makes a difference.",
  code: "Now the code and the wiring agree.",
  row: "Good, each leg has its own row now.",
  "short-circuit": "Good catch. The short is gone.",
  "led-no-resistor": "Much better. The resistor is protecting that LED now.",
  "led-overcurrent": "Good. That's a safe amount of current.",
  "pin-overvolt": "Well done. That pin is safe now.",
  "led-reversed": "That's the right way round.",
};

/** Decides what the TA says out loud, based on what it has already said. */
export class CoachMemory {
  private said = new Map<string, string>(); // goal -> advice id
  private reply?: Reply;

  /** `settled` means the student has paused or pressed Run. `exists` says whether a goal's part is still on the bench. */
  view(advice: Advice[], settled: boolean, exists: (goal: string) => boolean = () => true): CoachView {
    const spoken = advice.filter((a) => settled || a.kind === "danger" || this.said.get(a.goal) === a.id);
    const open = new Set(advice.map((a) => a.goal));
    for (const [goal, id] of this.said) {
      if (!open.has(goal)) {
        this.said.delete(goal);
        if (exists(goal)) this.reply = { tone: "good", text: PRAISE[goal.split(":")[0]] ?? "That fixed it." };
      } else if (spoken.some((a) => a.goal === goal && a.id !== id)) this.reply = { tone: "retry", text: "That changed something, but it's not quite there yet." };
    }
    if (spoken[0]) this.said.set(spoken[0].goal, spoken[0].id);
    return { now: spoken[0], later: spoken.slice(1), reply: this.reply };
  }
  /** The student did something new, so an old reply is out of date. */
  next() { this.reply = undefined; }
}
