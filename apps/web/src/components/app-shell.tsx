import { useEffect } from "react";
import { Link, Outlet } from "@tanstack/react-router";
import { useCurrency } from "../hooks/use-currency";
import { authClient, useAuthSetupPending } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";

const mobileDestinations = [
  { label: "Home", to: "/", icon: "home" },
  { label: "Trips", to: "/groups/$groupId", icon: "flight_takeoff" },
  { label: "Scan", to: "/scan", icon: "document_scanner" },
  { label: "Split", to: "/split", icon: "add_circle" },
] as const;

const wideDestinations = [
  { label: "Groups", to: "/", icon: "groups" },
  { label: "Stats", to: "/stats", icon: "query_stats" },
  { label: "Scan", to: "/scan", icon: "document_scanner" },
  { label: "Profile", to: "/profile", icon: "account_circle" },
] as const;

function Navigation({ region }: { region: "mobile" | "tablet" | "desktop" }) {
  return (
    <nav
      aria-label={`${region} navigation`}
      className={
        region === "mobile"
          ? "fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t bg-background/95 p-2 backdrop-blur md:hidden"
          : region === "tablet"
            ? "hidden w-20 shrink-0 flex-col items-center gap-4 border-r bg-background p-3 md:flex lg:hidden"
            : "hidden w-64 shrink-0 flex-col gap-6 border-r bg-background p-6 lg:flex"
      }
    >
      {(region === "mobile" ? mobileDestinations : wideDestinations).map(({ label, to, icon }) => (
        <Link
          key={to}
          to={to}
          params={to === "/groups/$groupId" ? { groupId: "demo" } : undefined}
          activeOptions={{ exact: to === "/" }}
          activeProps={{ "aria-current": "page", className: "text-primary" }}
          className="flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
            {icon}
          </span>
          <span className={region === "tablet" ? "sr-only" : undefined}>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { data: session } = authClient.useSession();
  const authSetupPending = useAuthSetupPending();
  const { currency, setCurrency, supportedCurrencies, hydrateDefaultCurrency } = useCurrency();
  const profile = useQuery(profileQueryOptions(session?.user?.id));
  useEffect(() => {
    if (!authSetupPending && profile.data?.defaultCurrency)
      hydrateDefaultCurrency(profile.data.defaultCurrency);
  }, [authSetupPending, hydrateDefaultCurrency, profile.data?.defaultCurrency]);
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Navigation region="tablet" />
      <Navigation region="desktop" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 shrink-0 items-center justify-between border-b px-4 lg:px-8">
          <Link to="/" className="font-display text-xl font-extrabold tracking-tight">
            Tabby
          </Link>
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only">Display currency</span>
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              className="min-h-11 rounded-lg border bg-background px-2"
            >
              {supportedCurrencies.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code}
                </option>
              ))}
            </select>
          </label>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-20 md:pb-0">
          <div className="mx-auto w-full max-w-7xl p-4 lg:p-8">
            <Outlet />
          </div>
        </main>
      </div>
      <Navigation region="mobile" />
    </div>
  );
}
