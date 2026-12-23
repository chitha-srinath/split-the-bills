import { createRootRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/router-devtools";
import { useEffect } from "react";
import { AppShell } from "../components/app-shell";
import { ErrorState } from "../components/state-views";
import { ThemeProvider } from "../components/theme-provider";
import { authClient, useAuthSetupPending } from "../lib/auth-client";

export const Route = createRootRoute({ component: RootLayout });

function RootLayout() {
  const { data: session, error, isPending: sessionPending, refetch } = authClient.useSession();
  const authSetupPending = useAuthSetupPending();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isPublic =
    ["/auth", "/forgot-password", "/reset-password", "/sign-in-code"].includes(pathname) ||
    pathname.startsWith("/shared/");
  // A failed check (offline, server error) doesn't mean signed out; only an empty session or a 401 does.
  const checkFailed = !session && !isPublic && !!error && error.status !== 401;
  useEffect(() => {
    if (sessionPending || checkFailed) return;
    if (!session && !isPublic) void navigate({ to: "/auth", replace: true });
    else if (session && (pathname === "/auth" || pathname === "/sign-in-code") && !authSetupPending)
      void navigate({ to: "/", replace: true });
  }, [authSetupPending, checkFailed, isPublic, navigate, pathname, session, sessionPending]);
  // Public pages stay mounted: a re-check on tab focus would otherwise wipe a half-filled form.
  if (sessionPending && !isPublic)
    return (
      <ThemeProvider>
        <div className="grid min-h-dvh place-items-center" aria-label="Loading application">
          <div className="h-8 w-8 animate-pulse rounded-full bg-primary/30" />
        </div>
      </ThemeProvider>
    );
  return (
    <ThemeProvider>
      {checkFailed ? (
        <main className="grid min-h-dvh place-items-center p-4">
          <ErrorState title="Could not reach Splinzu" onRetry={() => void refetch()} />
        </main>
      ) : isPublic ? (
        <Outlet />
      ) : (
        <AppShell />
      )}
      {import.meta.env.DEV && <TanStackRouterDevtools />}
    </ThemeProvider>
  );
}
