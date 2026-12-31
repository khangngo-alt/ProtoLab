import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthPage } from "./auth/AuthPage";
import { Privacy } from "./auth/Privacy";
import { ACCOUNTS } from "./auth/accounts";
import { useAuth } from "./auth/useAuth";
import { Dashboard } from "./dashboard/Dashboard";
import { LoadGuard } from "./lib/LoadGuard";
import { NotFound } from "./lib/NotFound";

const Bench = lazy(() => import("./workbench/Bench"));
const SharePage = lazy(() => import("./share/SharePage").then((m) => ({ default: m.SharePage })));
const Loading = () => <p className="grid h-full place-items-center text-mute">Loading…</p>;

export function App() {
  const { status, start } = useAuth();
  useEffect(() => { void start(); }, [start]);
  if (status === "loading") return <Loading />;
  return (
    // As a low-priority update, leaving a project would wait up to 5 s behind a running simulation.
    <BrowserRouter useTransitions={false}>
      <LoadGuard what="This page" home>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/login" element={status === "user" || ACCOUNTS !== "local" ? <Navigate to="/" replace /> : <AuthPage />} />
          <Route path="/" element={<Dashboard />} />
          <Route path="/project/:id" element={<Bench />} />
          <Route path="/share" element={<SharePage />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      </LoadGuard>
    </BrowserRouter>
  );
}
