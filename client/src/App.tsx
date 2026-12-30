import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthPage } from "./auth/AuthPage";
import { useAuth } from "./auth/useAuth";
import { Dashboard } from "./dashboard/Dashboard";

// The editor is large, so it only loads when a project opens.
const Workspace = lazy(() => import("./workbench/Workspace"));
const Loading = () => <p className="grid h-full place-items-center text-mute">Loading…</p>;

export function App() {
  const { status, start } = useAuth();
  useEffect(() => { void start(); }, [start]);
  if (status === "loading") return <Loading />;
  const signedIn = status !== "out";
  return (
    // As a low-priority update, leaving a project would wait up to 5 s behind a running simulation.
    <BrowserRouter useTransitions={false}>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/login" element={status === "user" ? <Navigate to="/" replace /> : <AuthPage />} />
          <Route path="/" element={signedIn ? <Dashboard /> : <Navigate to="/login" replace />} />
          <Route path="/project/:id" element={signedIn ? <Workspace /> : <Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
