import { APP_NAME } from "@bill-splitter/core";
import { InitialsAvatar } from "./initials-avatar";
import { ModeToggle } from "./mode-toggle";
import { NotificationBell } from "./notification-bell";
import { ChartColumn, LayoutGrid, User, Users } from "lucide-react";
import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useCurrency } from "../hooks/use-currency";
import { authClient, useAuthSetupPending } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { safeLocal } from "../lib/safe-storage";
import { ConnectionToasts, Toasts } from "./state-views";

const destinations = [
  { label: "Groups", wideLabel: "Groups & Bills", to: "/", icon: LayoutGrid },
  { label: "Stats", wideLabel: "Spend Stats", to: "/stats", icon: ChartColumn },
  { label: "Friends", wideLabel: "Friends", to: "/friends", icon: Users },
  { label: "Profile", wideLabel: "Profile & Settings", to: "/profile", icon: User },
] as const;

function BrandMark({ showName }: { showName: boolean }) {
  return (
    <Link to="/" aria-label={APP_NAME} className="flex items-center gap-2">
      <img src="/icons/logo.svg" alt="" className="size-10 lg:size-9" />
      {showName && (
        <span className="font-display text-xl font-bold text-foreground">{APP_NAME}</span>
      )}
    </Link>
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
      {destinations.map(({ label, wideLabel, to, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          aria-current={isActive(to) ? "page" : undefined}
          className={`flex items-center justify-center gap-1 rounded-full font-semibold focus-visible:outline-2 ${region === "desktop" ? "min-h-10 justify-start gap-2 px-3 py-2 text-sm" : "min-h-11 flex-col px-2 py-1 text-[11px]"} ${
            !isActive(to)
              ? "text-muted-foreground hover:bg-surface-container"
              : region === "desktop"
                ? "bg-primary text-primary-foreground"
                : "text-primary"
          }`}
        >
          <Icon
            aria-hidden="true"
            className={region === "desktop" ? "size-[18px]" : "size-5"}
            // The phone and tablet bars have no pill behind the current page, so its icon is filled.
            {...(region !== "desktop" &&
              isActive(to) &&
              (Icon === ChartColumn ? { strokeWidth: 3 } : { fill: "currentColor" }))}
          />
          <span>{region === "desktop" ? wideLabel : label}</span>
        </Link>
      ))}
      {region !== "mobile" && (
        <div
          className={`mt-auto flex items-center gap-2 ${region === "desktop" ? "flex-wrap justify-between border-t border-surface-container-high pt-3" : "flex-col"}`}
        >
          {region === "desktop" && (
            <Link to="/profile" className="flex min-w-0 items-center gap-2">
              <InitialsAvatar
                name={who.replace(/^@/, "")}
                photo={profile.data?.avatar ?? session?.user?.image}
                className="size-8 text-xs"
              />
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
  // Stitch shows phone Notifications full-screen: its own back button, no app header (whose bell would link to itself) or dock.
  const fullScreen = useLocation().pathname === "/notifications";
  useEffect(() => {
    // Friends asks before claiming, so opening a link alone never connects anyone.
    if (session?.user?.id && safeLocal.get(PENDING_INVITE_KEY)) void navigate({ to: "/friends" });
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
        <header
          className={`flex min-h-16 shrink-0 items-center justify-end gap-2 px-4 md:hidden ${fullScreen ? "max-md:hidden" : ""}`}
        >
          <div className="mr-auto">
            <BrandMark showName />
          </div>
          <NotificationBell variant="link" />
          <ModeToggle />
          <Link to="/profile" aria-label="Profile">
            <InitialsAvatar
              name={(profile.data?.handle ?? session?.user?.name ?? APP_NAME).replace(/^@/, "")}
              photo={profile.data?.avatar ?? session?.user?.image}
              className="size-11 text-sm"
            />
          </Link>
        </header>
        {/* Each page renders its own <main>; nesting two would duplicate the landmark. */}
        {/* relative: keeps absolutely positioned sr-only elements from stretching the document. */}
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-20 md:pb-0">
          <div className="mx-auto w-full max-w-7xl p-4 md:p-6 lg:px-6 lg:py-4">
            <Outlet />
          </div>
        </div>
      </div>
      {!fullScreen && <Navigation region="mobile" />}
      <ConnectionToasts />
      <Toasts />
    </div>
  );
}
