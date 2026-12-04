import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/router-devtools";
import { Globe, Home, Info, LogOut, ReceiptText, Sparkles, User } from "lucide-react";

import { ModeToggle } from "../components/mode-toggle";
import { ThemeProvider } from "../components/theme-provider";
import { useCurrency } from "../hooks/use-currency";
import { authClient } from "../lib/auth-client";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  const { data: session, isPending } = authClient.useSession();
  const { currency, setCurrency, supportedCurrencies } = useCurrency();

  return (
    <ThemeProvider>
      <div className="app-shell bg-background text-foreground">
        <header className="app-header sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
          <div className="mx-auto flex min-h-16 w-full max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
            <Link
              to="/"
              className="group flex items-center gap-2.5 text-foreground hover:no-underline"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-all duration-300 group-hover:-rotate-6 group-hover:scale-105">
                <ReceiptText className="size-5" />
              </span>
              <span className="text-xl font-black tracking-tight">
                Split<span className="text-primary">ly</span>
              </span>
            </Link>

            <nav className="hidden items-center gap-1 sm:flex" aria-label="Primary navigation">
              <Link
                to="/"
                className="rounded-full px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground hover:no-underline"
                activeProps={{ className: "bg-muted text-foreground font-bold shadow-xs" }}
              >
                Dashboard
              </Link>
              <Link
                to="/about"
                className="rounded-full px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground hover:no-underline"
                activeProps={{ className: "bg-muted text-foreground font-bold shadow-xs" }}
              >
                About
              </Link>
            </nav>

            <div className="ml-auto flex items-center gap-2">
              {/* Currency Selector */}
              <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-2.5 py-1 text-xs font-semibold backdrop-blur-xs transition-colors hover:border-border">
                <Globe className="size-3.5 text-muted-foreground" />
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="cursor-pointer bg-transparent font-bold text-foreground outline-hidden"
                  aria-label="Select currency"
                >
                  {supportedCurrencies.map((c) => (
                    <option
                      key={c.code}
                      value={c.code}
                      className="bg-popover text-popover-foreground"
                    >
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              {!isPending &&
                (session ? (
                  <>
                    <div className="hidden items-center gap-2 rounded-full border border-border/70 bg-card/70 py-1 pl-1 pr-3 sm:flex">
                      <span className="grid size-7 place-items-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                        {session.user.name?.charAt(0).toUpperCase() || "U"}
                      </span>
                      <span className="max-w-28 truncate text-sm font-medium">
                        {session.user.name}
                      </span>
                    </div>
                    <button
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 text-xs font-semibold transition-colors hover:bg-muted"
                      type="button"
                      onClick={() => void authClient.signOut()}
                    >
                      <LogOut className="size-3.5" />
                      <span className="hidden md:inline">Sign out</span>
                    </button>
                  </>
                ) : (
                  <Link
                    to="/auth"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:-translate-y-0.5 hover:bg-primary/90 hover:no-underline"
                  >
                    <Sparkles className="size-3.5" />
                    Sign in
                  </Link>
                ))}
              <ModeToggle />
            </div>
          </div>
        </header>

        <main className="app-main">
          <Outlet />
        </main>

        {/* Mobile Sticky Navigation Dock (<768px) */}
        <nav
          className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-border/60 bg-background/95 px-4 py-2 backdrop-blur-xl sm:hidden"
          aria-label="Mobile navigation"
        >
          <Link
            to="/"
            className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            activeProps={{ className: "text-primary font-bold" }}
          >
            <Home className="size-4" />
            <span>Split</span>
          </Link>
          <Link
            to="/about"
            className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            activeProps={{ className: "text-primary font-bold" }}
          >
            <Info className="size-4" />
            <span>About</span>
          </Link>
          <Link
            to={session ? "/" : "/auth"}
            className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            activeProps={{ className: "text-primary font-bold" }}
          >
            <User className="size-4" />
            <span>{session ? "Profile" : "Sign in"}</span>
          </Link>
        </nav>
      </div>

      <TanStackRouterDevtools />
    </ThemeProvider>
  );
}
