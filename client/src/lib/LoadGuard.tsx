import { Component, type ReactNode } from "react";
import { hasUnsaved, saveNow } from "../workbench/useProject";

interface Props { /** What the student was opening, to start a sentence with. */ what: string; /** Offers the dashboard too. */ home?: boolean; children: ReactNode }
/** Without this, one part of the site that can't load takes the whole page down with it. Reloading is the way to try again, because the browser remembers the failure. */
export class LoadGuard extends Component<Props, { failed: boolean; stuck: boolean }> {
  override state = { failed: false, stuck: false };
  static getDerivedStateFromError() { return { failed: true }; }
  private again = async () => { await saveNow(); if (hasUnsaved()) this.setState({ stuck: true }); else location.reload(); };
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid h-full place-items-center px-6">
        <div className="max-w-md text-center">
          <p className="text-xl font-semibold">{this.props.what} didn't load</p>
          <p className="mt-2 text-mute">{this.state.stuck ? "Your last change isn't saved yet, so the page hasn't reloaded. Check your connection, then try again." : "The site may have just been updated, or your connection dropped. Your work is saved before the page reloads."}</p>
          <div className="mt-4 flex justify-center gap-2"><button className="btn btn-main" onClick={() => void this.again()}>Try again</button>{this.props.home && <a className="btn btn-quiet" href="/">My projects</a>}</div>
        </div>
      </div>
    );
  }
}
