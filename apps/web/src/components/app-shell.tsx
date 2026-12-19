import { APP_NAME } from "@bill-splitter/core";
import { InitialsAvatar } from "./initials-avatar";
import { ModeToggle } from "./mode-toggle";
import { NotificationBell } from "./notification-bell";
import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useCurrency } from "../hooks/use-currency";
import { authClient, useAuthSetupPending } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { ConnectionToasts, Toasts } from "./state-views";

const destinations = [
  { label: "Groups", wideLabel: "Groups & Bills", to: "/", icon: "grid_view" },
  { label: "Stats", wideLabel: "Spend Stats", to: "/stats", icon: "bar_chart" },
  { label: "Scan", wideLabel: "Itemized split", to: "/scan", icon: "document_scanner" },
  { label: "Friends", wideLabel: "Friends", to: "/friends", icon: "group" },
  { label: "Profile", wideLabel: "Profile & Settings", to: "/profile", icon: "person" },
] as const;

function BrandMark({ showName }: { showName: boolean }) {
  return (
    <Link to="/" aria-label={APP_NAME} className="flex items-center gap-2">
      <span
        className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground lg:size-9"
        aria-hidden="true"
      >
        <span className="material-symbols-outlined text-[20px] lg:text-[18px]">receipt_long</span>
      </span>
      {showName && (
        <span className="font-display text-xl font-bold text-foreground">{APP_NAME}</span>
      )}
    </Link>
  );
}

function CurrencyPill({
  className = "",
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const { currency, setCurrency, supportedCurrencies } = useCurrency();
  return (
    <label
      className={`flex min-h-11 items-center gap-1 rounded-full bg-surface-container px-3 text-xs font-semibold ${className}`}
    >
      {!compact && (
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          currency_exchange
        </span>
      )}
      <span className="sr-only">Display currency</span>
      <select
        aria-label="Display currency"
        value={currency}
        onChange={(event) => setCurrency(event.target.value)}
        className="min-h-11 min-w-0 bg-transparent font-semibold outline-none"
      >
        {supportedCurrencies.map((item) => (
          <option key={item.code} value={item.code}>
            {item.code}
          </option>
        ))}
      </select>
    </label>
  );
}

function Navigation({ region }: { region: "mobile" | "tablet" | "desktop" }) {
  const { data: session } = authClient.useSession();
  const profile = useQuery(profileQueryOptions(session?.user?.id));
  const who = profile.data?.handle ?? session?.user?.name ?? APP_NAME;
  const { pathname } = useLocation();
  // Group ledgers, the create-group flow and adding a bill live under the Groups destination.
  const isActive = (to: string) =>
    to === "/"
      ? pathname === "/" || pathname.startsWith("/groups") || pathname.startsWith("/split")
      : pathname.startsWith(to);
  return (
    <nav
      aria-label={`${region} navigation`}
      className={
        region === "mobile"
          ? "fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-surface-container-high bg-card p-2 pb-[max(.5rem,env(safe-area-inset-bottom))] shadow-dock md:hidden"
          : region === "tablet"
            ? "hidden w-20 shrink-0 flex-col items-center gap-2 border-r border-surface-container-high bg-surface-container-low p-2 pt-6 md:flex lg:hidden"
            : "hidden w-56 shrink-0 flex-col gap-1 border-r border-surface-container-high bg-surface-container-low p-4 lg:flex"
      }
    >
      {region !== "mobile" && (
        <div className={region === "desktop" ? "mb-4" : "mb-5"}>
          <BrandMark showName={region === "desktop"} />
        </div>
      )}
      {/* The phone dock keeps the Stitch four tabs; Scan stays a link on the home screen. */}
      {destinations
        .filter(({ to }) => region !== "mobile" || to !== "/scan")
        .map(({ label, wideLabel, to, icon }) => (
          <Link
            key={to}
            to={to}
            aria-current={isActive(to) ? "page" : undefined}
            className={`flex items-center justify-center gap-1 rounded-full font-semibold focus-visible:outline-2 ${region === "desktop" ? "min-h-10 justify-start gap-2 px-3 py-2 text-sm" : "min-h-11 flex-col px-2 py-1 text-[11px]"} ${
              !isActive(to)
                ? "text-muted-foreground hover:bg-surface-container"
                : region === "desktop"
                  ? "bg-primary text-primary-foreground"
                  : "text-primary [&_.material-symbols-outlined]:[font-variation-settings:'FILL'_1]"
            }`}
          >
            <span
              className={`material-symbols-outlined ${region === "desktop" ? "text-[18px]" : "text-[20px]"}`}
              aria-hidden="true"
            >
              {icon}
            </span>
            <span>{region === "desktop" ? wideLabel : label}</span>
          </Link>
        ))}
      {region !== "mobile" && (
        <div
          className={`mt-auto flex items-center gap-2 ${region === "desktop" ? "flex-wrap justify-between border-t border-surface-container-high pt-3" : "flex-col"}`}
        >
          <CurrencyPill
            compact={region === "tablet"}
            className={region === "tablet" ? "px-2" : "w-full"}
          />
          {region === "desktop" && (
            <Link to="/profile" className="flex min-w-0 items-center gap-2">
              <InitialsAvatar name={who.replace(/^@/, "")} className="size-8 text-xs" />
              <span className="truncate text-xs font-medium">{who}</span>
            </Link>
          )}
          {/* The bell sits in each page header (PageBell) on tablet and desktop. */}
          <ModeToggle />
        </div>
      )}
    </nav>
  );
}

export function AppShell() {
  const { data: session } = authClient.useSession();
  const authSetupPending = useAuthSetupPending();
  const { hydrateDefaultCurrency } = useCurrency();
  const profile = useQuery(profileQueryOptions(session?.user?.id));
  const navigate = useNavigate();
  useEffect(() => {
    // Friends asks before claiming, so opening a link alone never connects anyone.
    if (session?.user?.id && localStorage.getItem(PENDING_INVITE_KEY))
      void navigate({ to: "/friends" });
  }, [session?.user?.id, navigate]);
  useEffect(() => {
    if (!authSetupPending && profile.data?.defaultCurrency)
      hydrateDefaultCurrency(profile.data.defaultCurrency);
  }, [authSetupPending, hydrateDefaultCurrency, profile.data?.defaultCurrency]);
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Navigation region="tablet" />
      <Navigation region="desktop" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 shrink-0 items-center justify-end gap-2 px-4 md:hidden">
          <div className="mr-auto">
            <BrandMark showName />
          </div>
          <CurrencyPill />
          <NotificationBell variant="link" />
          <ModeToggle />
          <Link to="/profile" aria-label="Profile">
            {profile.data?.avatar ? (
              <img src={profile.data.avatar} alt="" className="size-11 rounded-full object-cover" />
            ) : (
              <InitialsAvatar
                name={(profile.data?.handle ?? session?.user?.name ?? APP_NAME).replace(/^@/, "")}
                className="size-11 text-sm"
              />
            )}
          </Link>
        </header>
        {/* Each page renders its own <main>; nesting two would duplicate the landmark. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-20 md:pb-0">
          <div className="mx-auto w-full max-w-7xl p-4 md:p-6 lg:px-6 lg:py-4">
            <Outlet />
          </div>
        </div>
      </div>
      <Navigation region="mobile" />
      <ConnectionToasts />
      <Toasts />
    </div>
  );
}
