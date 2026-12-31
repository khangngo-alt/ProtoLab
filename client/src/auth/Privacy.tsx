import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../lib/Logo";
import { useTitle } from "../lib/useTitle";
import { ACCOUNTS } from "./accounts";

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="mt-7"><h2 className="text-lg font-semibold">{title}</h2><div className="mt-1.5 grid gap-2">{children}</div></section>;
/** What ProtoLab keeps, in plain words. Google's sign-in links here. */
export function Privacy() {
  // The link to it is at the foot of a long page.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  useTitle("Privacy");
  return (
    <main className="mx-auto max-w-2xl px-6 py-6 leading-relaxed">
      <Link to="/" aria-label="ProtoLab, back to the dashboard"><Logo /></Link>
      <h1 className="mt-10 text-3xl font-semibold tracking-tight">Privacy</h1>
      <p className="mt-2 text-mute">ProtoLab has no ads and no visitor tracking, and it doesn't sell or share what you make.</p>
      <Part title="If you don't sign in">
        <p>Your projects, checkpoints and lab progress are kept by your own browser, on this computer. They aren't sent to ProtoLab. Clearing your browser data deletes them.</p>
      </Part>
      {ACCOUNTS === "supabase" && <Part title="If you sign in with Google">
        <p>Google tells ProtoLab your name, email address and profile picture link. They're kept in your sign-in record, and only used to know which projects are yours. ProtoLab never sees your Google password or anything else in your Google account.</p>
        <p>Your projects, checkpoints and lab progress are saved online, so you can open them on another computer. Nobody else who uses ProtoLab can open them. The person who runs this site could see them when fixing a problem.</p>
        <p>Your browser keeps a sign-in pass until you log out.</p>
      </Part>}
      {ACCOUNTS === "supabase" && <Part title="Deleting it">
        <p>Choose <strong>Your account</strong>, then <strong>Delete my account</strong>. That removes your sign-in record and everything saved with it. Copies in our database provider's backups can last a little longer.</p>
      </Part>}
      <Part title="If you share a project">
        <p>The link itself holds the project: its name, circuit, shapes and code, with anything you typed in them. It doesn't hold your email address, checkpoints or lab progress. Anyone who has the link can open it, and it can't be taken back.</p>
        <p>Browsers don't send that part of a link to ProtoLab, so opening one tells us nothing about the project. The app you send it with does see it.</p>
      </Part>
      <Part title="Who else is involved">
        <p>Cloudflare delivers the site{ACCOUNTS === "supabase" ? ", and Supabase stores accounts and online projects" : ""}. Like any web host, they see technical details such as your IP address.</p>
        <p>Ask Gemini only copies text for you. Nothing goes to Google unless you paste it there yourself.</p>
      </Part>
      <Part title="Questions"><p>Ask on <a className="text-amber underline" href="https://github.com/khangngo-alt/ProtoLab/issues" target="_blank" rel="noreferrer">ProtoLab's GitHub page</a>. Questions there are public, so leave out anything private.</p></Part>
      <p className="mt-10 pb-10"><Link className="text-amber hover:underline" to="/">Back to ProtoLab</Link></p>
    </main>
  );
}
