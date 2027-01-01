import { createRootRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/router-devtools";
import { useEffect, useRef } from "react";
import { AppShell } from "../components/app-shell";
import { ErrorState } from "../components/state-views";
import { ThemeProvider } from "../components/theme-provider";
import { clearStoredCurrency } from "../hooks/use-currency";
import { queryClient } from "../lib/api-client";
import { authClient, useAuthSetupPending } from "../lib/auth-client";
import { SIGNED_OUT_EVENT } from "../lib/http";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { safeLocal, safeSession } from "../lib/safe-storage";
import { dismissToast } from "../lib/toast";

/** The private page a signed-out visitor asked for, opened once they sign in in this tab. */
const RETURN_TO_KEY = "splinzu.returnTo";

export const Route = createRootRoute({ component: RootLayout });

function RootLayout() {
  const { data: session, error, isPending: sessionPending, refetch } = authClient.useSession();
  const authSetupPending = useAuthSetupPending();
  const navigate = useNavigate();
  const { pathname, href } = useLocation();
  const wasSignedIn = useRef(false);
  const isPublic =
    ["/auth", "/forgot-password", "/reset-password", "/sign-in-code"].includes(pathname) ||
    pathname.startsWith("/shared/");
  // A failed check (offline, server error) doesn't mean signed out; only an empty session or a 401 does.
  const checkFailed = !session && !isPublic && !!error && error.status !== 401;
  useEffect(() => {
    const recheck = () => void refetch();
    window.addEventListener(SIGNED_OUT_EVENT, recheck);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, recheck);
  }, [refetch]);
  useEffect(() => {
    if (sessionPending || checkFailed) return;
    if (session) wasSignedIn.current = true;
    if (!session && !isPublic) {
      if (wasSignedIn.current) {
        // The next person to sign in on this device must not see this account's data.
        queryClient.clear();
        dismissToast();
        clearStoredCurrency();
      }
      // Not after signing out: the next person here must not land on this one's page.
      // "//host" would leave the app, so only plain paths are kept.
      if (!wasSignedIn.current && pathname !== "/" && /^\/(?![/\\])/.test(href))
        safeSession.set(RETURN_TO_KEY, href);
      void navigate({ to: "/auth", replace: true });
    } else if (
      session &&
      (pathname === "/auth" || pathname === "/sign-in-code") &&
      !authSetupPending
    )
      void navigate({ to: "/", replace: true });
    else if (session && pathname === "/") {
      // Every way of signing in ends here, the Google redirect included.
      const returnTo = safeSession.get(RETURN_TO_KEY);
      safeSession.remove(RETURN_TO_KEY);
      // An opened friend invite goes first; AppShell takes the user to it.
      if (returnTo && !safeLocal.get(PENDING_INVITE_KEY))
        void navigate({ href: returnTo, replace: true });
    }
  }, [authSetupPending, checkFailed, href, isPublic, navigate, pathname, session, sessionPending]);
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
