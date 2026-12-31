import type { ProjectDoc } from "@protolab/shared";
import { Check, Copy, Download } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { Dialog } from "../lib/Dialog";
import { download, exportProject, fileName } from "../lib/files";
import { linkFor } from "../lib/share";

/** A longer link makes a code with squares too small for a phone to tell apart. */
const MAX_QR = 1700;

/** Drawn here, so that no other service sees the link. The white edge is part of the code: phones look for it. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => { const { data, size } = encode(text, { ecc: "L", border: 4 }); return { size, path: data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("") }; }, [text]);
  return <svg role="img" aria-label="QR code of the link" data-testid="qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mt-4 w-full rounded-md bg-white"><path d={path} fill="#000" /></svg>;
}

/** Makes a link that holds the project as it is right now. */
export function ShareWindow({ name, doc, close }: { name: string; doc: ProjectDoc; close(): void }) {
  // Nothing can change the project behind an open window, so one link is enough.
  const [link, setLink] = useState<string | null | undefined>(undefined), [copied, setCopied] = useState<"yes" | "no" | null>(null), field = useRef<HTMLInputElement>(null);
  useEffect(() => { let on = true; linkFor(location.origin, name, doc).then((l) => { if (on) setLink(l); }, () => { if (on) setLink(null); }); return () => { on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => { try { await navigator.clipboard.writeText(link!); setCopied("yes"); } catch { setCopied("no"); field.current?.select(); } };
  return (
    <Dialog title="Share this project" close={close}>
      {link === undefined ? <p role="status" className="mt-2 text-mute">Making the link…</p> : link === null ? (
        <>
          <p className="mt-2">This project is too big for a link. Imported 3D models are usually the reason.</p>
          <p className="mt-2 text-mute">Send it as a file instead. Whoever gets it can open it with <strong>Import project</strong> on their dashboard.</p>
          <button className="btn btn-main mt-4" onClick={() => download(fileName(name, "json"), exportProject(name.trim() || "Untitled project", doc))}><Download className="size-4" />Download the file</button>
        </>
      ) : (
        <>
          <p className="mt-2">Anyone with this link can see this version of your project, with its code, and make their own copy.</p>
          <p className="mt-2 text-mute">The link can't be taken back. If you change the project, share it again.</p>
          <div className="mt-4 flex gap-2">
            <input ref={field} readOnly aria-label="Link" className="field h-9 min-w-0 flex-1" value={link} onFocus={(e) => e.target.select()} />
            <button autoFocus className="btn btn-main h-9 shrink-0" onClick={() => void copy()}>{copied === "yes" ? <><Check className="size-4" />Copied</> : <><Copy className="size-4" />Copy link</>}</button>
          </div>
          <p role="status" className={copied === "no" ? "mt-2" : "sr-only"}>{copied === "no" ? "Your browser didn't allow copying. The link is selected, so press Ctrl+C, or ⌘C on a Mac." : copied === "yes" ? "Link copied" : ""}</p>
          {link.length <= MAX_QR ? <><QrCode text={link} /><p className="mt-2 text-xs text-mute">Point a phone's camera at the code to open the project there.</p></>
            : <p className="mt-3 text-mute">This project is too detailed for a QR code that phones can read, so send the link.</p>}
        </>
      )}
    </Dialog>
  );
}
