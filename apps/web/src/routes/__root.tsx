import { createRootRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/router-devtools";
import { useEffect } from "react";
import { AppShell } from "../components/app-shell";
import { ThemeProvider } from "../components/theme-provider";
import { authClient, useAuthSetupPending } from "../lib/auth-client";

export const Route = createRootRoute({ component: RootLayout });

function RootLayout() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const authSetupPending = useAuthSetupPending();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isPublic =
    ["/auth", "/forgot-password", "/reset-password", "/sign-in-code"].includes(pathname) ||
    pathname.startsWith("/shared/");
  useEffect(() => {
    if (sessionPending) return;
    if (!session && !isPublic) void navigate({ to: "/auth", replace: true });
    else if (session && (pathname === "/auth" || pathname === "/sign-in-code") && !authSetupPending)
      void navigate({ to: "/", replace: true });
  }, [authSetupPending, isPublic, navigate, pathname, session, sessionPending]);
  if (sessionPending)
    return (
      <ThemeProvider>
        <div className="grid min-h-dvh place-items-center" aria-label="Loading application">
          <div className="h-8 w-8 animate-pulse rounded-full bg-primary/30" />
        </div>
      </ThemeProvider>
    );
  return (
    <ThemeProvider>
      {isPublic ? <Outlet /> : <AppShell />}
      {import.meta.env.DEV && <TanStackRouterDevtools />}
    </ThemeProvider>
  );
}
