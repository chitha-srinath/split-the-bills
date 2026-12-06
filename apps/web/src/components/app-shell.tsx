import { APP_NAME } from "@bill-splitter/core";
import { ModeToggle } from "./mode-toggle";
import { useEffect } from "react";
import { Link, Outlet } from "@tanstack/react-router";
import { useCurrency } from "../hooks/use-currency";
import { authClient, useAuthSetupPending } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";

const destinations = [
  { label: "Groups", wideLabel: "Groups & Bills", to: "/", icon: "grid_view" },
  { label: "Stats", wideLabel: "Spend Stats", to: "/stats", icon: "bar_chart" },
  { label: "Split", wideLabel: "Add Bill & Split", to: "/split", icon: "add_circle" },
  { label: "Scan", wideLabel: "Scan Receipt", to: "/scan", icon: "document_scanner" },
  { label: "Profile", wideLabel: "Profile & Settings", to: "/profile", icon: "person" },
] as const;

function Navigation({ region }: { region: "mobile" | "tablet" | "desktop" }) {
  return (
    <nav
      aria-label={`${region} navigation`}
      className={
        region === "mobile"
          ? "fixed inset-x-0 bottom-0 z-40 flex justify-around rounded-t-3xl bg-card p-2 pb-[max(.5rem,env(safe-area-inset-bottom))] shadow-lg md:hidden"
          : region === "tablet"
            ? "hidden w-20 shrink-0 flex-col items-center gap-4 bg-surface-container-low p-2 pt-6 md:flex lg:hidden"
            : "hidden w-64 shrink-0 flex-col gap-2 bg-surface-container-low p-5 lg:flex"
      }
    >
      {region !== "mobile" && (
        <Link
          to="/"
          aria-label={APP_NAME}
          className="mb-6 flex items-center gap-3 text-2xl font-extrabold text-primary"
        >
          <span
            className="material-symbols-outlined rounded-2xl bg-primary p-2 text-primary-foreground"
            aria-hidden="true"
          >
            receipt_long
          </span>
          {region === "desktop" && APP_NAME}
        </Link>
      )}
      {destinations.map(({ label, wideLabel, to, icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: to === "/" }}
          activeProps={{ "aria-current": "page", className: "bg-primary/12 text-primary" }}
          className={`flex min-h-11 items-center justify-center gap-1 rounded-2xl px-3 py-2 font-semibold text-muted-foreground hover:bg-muted focus-visible:outline-2 ${region === "desktop" ? "justify-start gap-3 text-sm" : "flex-col text-[11px]"}`}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {icon}
          </span>
          <span>{region === "desktop" ? wideLabel : label}</span>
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
        <header className="flex min-h-14 shrink-0 items-center justify-end gap-2 px-4 lg:px-8">
          <Link
            to="/"
            className="mr-auto font-display text-xl font-extrabold tracking-tight text-primary md:hidden"
          >
            {APP_NAME}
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
          <ModeToggle />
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
