import { Link } from "react-router-dom";
import { Logo } from "./Logo";
import { useTitle } from "./useTitle";

export function NotFound() {
  useTitle("Page not found");
  return (
    <main className="mx-auto max-w-2xl px-6 py-6">
      <Link to="/" aria-label="ProtoLab, back to the dashboard"><Logo /></Link>
      <h1 className="mt-[12vh] text-3xl font-semibold tracking-tight">This page isn't here</h1>
      <p className="mt-3 max-w-prose text-mute">The address may have a typing mistake in it, or the page may have moved. Your projects are safe on the dashboard.</p>
      <Link className="btn btn-main mt-6 h-10" to="/">Go to the dashboard</Link>
    </main>
  );
}
