export const SESSION = "protolab:session";
const BACK = "protolab:back";
/** Whether Supabase is worth asking: there is a sign-in from before, or Google just sent the student back. */
export const maybeSignedIn = () => { const q = new URLSearchParams(location.search); return !!localStorage.getItem(SESSION) || (location.pathname === "/" && (q.has("code") || q.has("error"))); };

interface Back { path: string; project?: string }
export const goBackTo = (b: Back) => sessionStorage.setItem(BACK, JSON.stringify(b));
/** Where the student was before going to Google. Only a page of this site. */
export function takeBack(): Back | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(BACK) ?? "null") as Back | null;
    sessionStorage.removeItem(BACK);
    return b && /^\/(?!\/)/.test(b.path) ? b : null;
  } catch { return null; }
}
