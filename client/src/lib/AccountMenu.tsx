import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth";

export function AccountMenu({ beforeLeave }: { beforeLeave?: () => Promise<void> }) {
  const { user, signOut } = useAuth();
  const go = useNavigate();
  if (!user) return <button className="btn btn-quiet" onClick={async () => { await beforeLeave?.(); go("/login"); }}>Create account</button>;
  return (
    <div className="flex items-center gap-1 text-sm text-mute">
      <span className="hidden max-w-48 truncate xl:inline" title={user.email}>{user.email}</span>
      <button className="btn btn-bare px-2" title="Log out" aria-label="Log out" onClick={async () => { await beforeLeave?.(); await signOut(); }}><LogOut className="size-4" /></button>
    </div>
  );
}
