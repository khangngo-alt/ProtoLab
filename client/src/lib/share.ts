import type { ProjectDoc } from "@protolab/shared";
import { exportProject, parseProject, UnknownPart } from "./files";

/** Longer links get cut by too many apps. */
export const MAX_LINK = 16_000;
/** As much as a project saved online may be, and then some. A small link can be made to unpack into far more. */
const MAX_UNPACKED = 2_000_000;
const FORMAT = "1";
const DAMAGED = "This link is damaged or incomplete, so the project can't be opened. Ask for it again, and check that the whole link was copied.";

/** Everything that comes out of a stream, or an error once it's more than `max` bytes. */
async function gather(from: ReadableStream<Uint8Array>, max = Infinity): Promise<Uint8Array> {
  const parts: Uint8Array[] = [], reader = from.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > max) { await reader.cancel(); throw new Error("Too big"); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}
/** "deflate" ends with a checksum, so a link that was cut or changed on the way is noticed. */
const through = (data: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream, max?: number) => gather(new Blob([data]).stream().pipeThrough(by), max);

const toText = (data: Uint8Array) => { let s = ""; for (const b of data) s += String.fromCharCode(b); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""); };
const toBytes = (text: string) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/**
 * A link with the whole project in it, or null if it would be too long. Browsers never send the part after the # to the site.
 * Lab progress is the student's own, so it stays behind.
 */
export async function linkFor(site: string, name: string, { lab: _lab, ...doc }: ProjectDoc): Promise<string | null> {
  const text = JSON.stringify(JSON.parse(exportProject(name.trim() || "Untitled project", doc)));
  const link = `${site}/share#${FORMAT}.${toText(await through(new TextEncoder().encode(text), new CompressionStream("deflate")))}`;
  return link.length > MAX_LINK ? null : link;
}

/** Reads the part of a link after the #. Throws an Error whose message can be shown as is. */
export async function openLink(hash: string): Promise<{ name: string; doc: ProjectDoc }> {
  if (hash.length < 2) throw new Error("There's no project in this link. Ask for it again, and check that the whole link was copied.");
  // Chat apps can take the full stop or bracket after a link for a part of it.
  const [, format, data] = /^#(\d+)\.([\w-]+)/.exec(hash) ?? [];
  if (!format || !data) throw new Error(DAMAGED);
  if (format !== FORMAT) throw new Error("This link was made by a newer version of ProtoLab. Reload the page, then open the link again.");
  try { return parseProject(new TextDecoder().decode(await through(toBytes(data), new DecompressionStream("deflate"), MAX_UNPACKED))); }
  catch (e) { throw e instanceof UnknownPart ? e : new Error(DAMAGED); }
}
