import { CircleUser, LogOut } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Account } from "../auth/Account";
import { ACCOUNTS } from "../auth/accounts";
import { SignIn } from "../auth/SignIn";
import { useAuth } from "../auth/useAuth";

interface Props { beforeLeave?: () => Promise<void>; /** Saves open work before going to Google, and gives back the guest project to take along. */ prepare?: () => Promise<string | undefined> }
export function AccountMenu({ beforeLeave, prepare }: Props) {
  const { user, lost, signOut } = useAuth(), /** Which window is open. After logging out, the account window mustn't turn into the other one. */ [open, setOpen] = useState<"in" | "account" | null>(null), closeIt = () => setOpen(null);
  const go = useNavigate();
  if (ACCOUNTS === "none") return null;
  if (ACCOUNTS === "supabase") {
    const out = !user || lost;
    return (
      <>
        {out ? <button className="btn btn-quiet" onClick={() => setOpen("in")}>{lost ? "Sign in again" : <>Sign in<span className="max-lg:sr-only"> to save everywhere</span></>}</button>
          : <button className="btn btn-bare px-2" title={user.email} aria-label="Your account" onClick={() => setOpen("account")}><CircleUser className="size-4.5" /></button>}
        {open === "in" && out && <SignIn prepare={prepare} close={closeIt} />}
        {open === "account" && !out && <Account prepare={prepare} close={closeIt} />}
      </>
    );
  }
  if (!user) return <button className="btn btn-quiet" onClick={async () => { await beforeLeave?.(); go("/login"); }}>Sign in<span className="max-lg:sr-only"> to save everywhere</span></button>;
  return (
    <div className="flex items-center gap-1 text-sm text-mute">
      <span className="hidden max-w-48 truncate xl:inline" title={user.email}>{user.email}</span>
      <button className="btn btn-bare px-2" title="Log out" aria-label="Log out" onClick={async () => { await beforeLeave?.(); await signOut(); go("/"); }}><LogOut className="size-4" /></button>
    </div>
  );
}
