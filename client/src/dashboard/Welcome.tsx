import { Lightbulb } from "lucide-react";
import { LiveDemo } from "./LiveDemo";

/** The first thing a new visitor sees. It goes once they have a project. */
export function Welcome({ busy, start }: { busy: boolean; start(): void }) {
  return (
    <section aria-label="Welcome" className="mt-10 grid items-center gap-10 lg:grid-cols-[1fr_1.35fr]">
      <div>
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance">Make your first wiring mistakes here</h1>
        <p className="mt-3 max-w-prose text-mute">Wire up a board, run real code on it, and find out what's wrong before anything burns. It's free, and you don't need an account or any parts.</p>
        <button className="btn btn-main mt-5 h-10" disabled={busy} onClick={start}><Lightbulb className="size-4" />Light your first LED</button>
        <p className="mt-2 text-sm text-mute">A guided lab in six small steps. No code.</p>
      </div>
      <LiveDemo />
    </section>
  );
}
