import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, LogOut, Moon, Sun, Wallet } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  SUPPORTED_CURRENCIES,
  updateProfileSchema,
  type ProfileResponse,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { initials } from "../components/initials-avatar";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import { profileQueryOptions, useUpdateProfile } from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { useThemeStore } from "../stores/theme-store";

export const Route = createFileRoute("/profile")({ component: ProfilePage });

export function profileInitials(
  identity: Pick<ProfileResponse, "name" | "email" | "handle">,
): string {
  if (identity.name?.trim()) return initials(identity.name);
  const cleanHandle = identity.handle?.trim().replace(/^@+/, "");
  return (identity.email?.trim()[0] ?? cleanHandle?.[0] ?? "S").toUpperCase();
}

export function ProfilePage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const query = useQuery({ ...profileQueryOptions(session?.user?.id) });
  const updateProfile = useUpdateProfile();
  const { setCurrency, hydrateDefaultCurrency } = useCurrency();
  const { theme, setTheme } = useThemeStore();

  const [handle, setHandle] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrencyCode>("USD");
  const [autoSplitTaxTip, setAutoSplitTaxTip] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!query.data) return;
    setHandle(query.data.handle ?? "");
    setDefaultCurrency(query.data.defaultCurrency);
    setAutoSplitTaxTip(query.data.autoSplitTaxTip);
    setEmailNotifications(query.data.emailNotifications ?? true);
    hydrateDefaultCurrency(query.data.defaultCurrency);
  }, [query.data, hydrateDefaultCurrency]);

  if (sessionPending) {
    return (
      <main aria-busy="true" aria-label="Loading profile" className="mx-auto max-w-3xl p-6">
        Loading profile…
      </main>
    );
  }

  if (!session?.user?.id) {
    return (
      <main role="status" className="mx-auto max-w-3xl rounded-3xl border bg-card p-6 text-center">
        <h1 className="text-2xl font-black">User Profile &amp; Settings</h1>
        <p className="mt-2 text-muted-foreground">Sign in to manage your Tabby profile.</p>
      </main>
    );
  }

  if (query.isPending) {
    return (
      <main aria-busy="true" aria-label="Loading profile" className="mx-auto max-w-3xl p-6">
        Loading profile…
      </main>
    );
  }

  if (query.isError || !query.data) {
    return (
      <main
        role="alert"
        className="mx-auto max-w-3xl rounded-3xl bg-destructive/10 p-6 text-destructive"
      >
        We couldn’t load your profile.
      </main>
    );
  }

  const profile: ProfileResponse = query.data;

  function save(event: FormEvent) {
    event.preventDefault();
    setSavedMessage(null);
    setErrorMessage(null);

    const payload = {
      // The API adds the "@"; an empty field clears the handle.
      handle: handle.trim() || null,
      defaultCurrency,
      autoSplitTaxTip,
    };

    const parsed = updateProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(
        "Handle must be 2–30 letters, numbers, or underscores (optionally starting with @).",
      );
      return;
    }

    updateProfile.mutate(parsed.data, {
      onSuccess: (updated) => {
        const nextCurrency =
          updated?.defaultCurrency ?? parsed.data.defaultCurrency ?? defaultCurrency;
        setCurrency(nextCurrency);
        setSavedMessage("Profile saved");
      },
      onError: (error) => {
        setErrorMessage(error instanceof Error ? error.message : "Could not save profile");
      },
    });
  }

  const fieldClass =
    "min-h-11 rounded-2xl border border-border/45 bg-surface-container-low px-4 font-normal";

  return (
    <main className="mx-auto max-w-5xl space-y-6 lg:space-y-4">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-4xl lg:text-2xl">
          <span className="md:hidden">Profile</span>
          <span className="max-md:hidden">Profile &amp; Settings</span>
        </h1>
        <p className="mt-1 hidden text-sm text-muted-foreground lg:block">
          Manage your @handle, payout rails, and appearance
        </p>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr] lg:grid-rows-[auto_1fr] lg:gap-4">
        <section className="flex items-center gap-4 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated lg:gap-3 lg:p-4">
          <span
            aria-hidden="true"
            className="grid size-16 shrink-0 place-items-center rounded-full bg-primary/15 font-display text-xl font-semibold text-primary lg:size-12"
          >
            {profileInitials(profile)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-bold">
              {profile.name ?? profile.handle ?? "Tabby member"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {[profile.handle, profile.defaultCurrency].filter(Boolean).join(" · ")}
            </p>
            <p className="truncate text-sm text-muted-foreground">
              {profile.email ?? "Email unavailable"}
            </p>
            {session.user.emailVerified === false && session.user.email && (
              <VerifyEmail email={session.user.email} />
            )}
          </div>
        </section>
        <div className="space-y-6 lg:col-start-2 lg:row-span-2 lg:space-y-4">
          <section className="grid grid-cols-2 gap-3 lg:gap-2" aria-label="Payout rails">
            <h2 className="col-span-2 font-display text-base font-semibold">Payout rails</h2>

            {(
              [
                { name: "Apple Pay", Icon: CreditCard },
                { name: "Wise", Icon: Wallet },
              ] as const
            ).map(({ name, Icon }) => (
              <button
                key={name}
                type="button"
                disabled
                aria-disabled="true"
                className="flex min-h-14 flex-wrap items-center justify-between gap-1 rounded-3xl border border-border/40 bg-surface-container-low px-4 py-3 text-left shadow-card-rest lg:min-h-12 lg:p-3"
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Icon className="size-4" aria-hidden="true" />
                  {name}
                </span>
                <span className="text-xs font-medium text-muted-foreground">Coming soon</span>
              </button>
            ))}
          </section>
          <section className="grid gap-3 lg:gap-2" aria-label="Preferences">
            <h2 className="font-display text-base font-semibold">Preferences</h2>
            <div className="grid gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-6 shadow-card-rest lg:gap-3 lg:p-4">
              <button
                type="button"
                aria-pressed={theme === "dark"}
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="flex min-h-11 items-center justify-between gap-3 text-left"
              >
                <span>
                  <span className="block font-display font-semibold">
                    Dark appearance <span className="sr-only">theme</span>
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    Switch between light and dark theme
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-semibold capitalize text-primary-foreground">
                  {theme === "dark" ? (
                    <Moon className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Sun className="size-3.5" aria-hidden="true" />
                  )}
                  {theme}
                </span>
              </button>
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span>
                  <span className="block font-display font-semibold">Auto-split tax &amp; tip</span>
                  <span className="block text-sm text-muted-foreground">
                    Proportional on itemized bills
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={autoSplitTaxTip}
                  disabled={updateProfile.isPending}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setAutoSplitTaxTip(next);
                    setErrorMessage(null);
                    updateProfile.mutate(
                      { autoSplitTaxTip: next },
                      {
                        onError: (error) => {
                          setAutoSplitTaxTip(!next);
                          setErrorMessage(
                            error instanceof Error ? error.message : "Could not save setting",
                          );
                        },
                      },
                    );
                  }}
                />
                <span
                  aria-hidden="true"
                  className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-muted-foreground peer-checked:bg-success/15 peer-checked:text-success peer-focus-visible:outline-2 peer-focus-visible:outline-ring"
                >
                  {autoSplitTaxTip ? "On" : "Off"}
                </span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span>
                  <span className="block font-display font-semibold">Email notifications</span>
                  <span className="block text-sm text-muted-foreground">
                    Friend requests and groups you're added to
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={emailNotifications}
                  disabled={updateProfile.isPending}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setEmailNotifications(next);
                    setErrorMessage(null);
                    updateProfile.mutate(
                      { emailNotifications: next },
                      {
                        onError: (error) => {
                          setEmailNotifications(!next);
                          setErrorMessage(
                            error instanceof Error ? error.message : "Could not save setting",
                          );
                        },
                      },
                    );
                  }}
                />
                <span
                  aria-hidden="true"
                  className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-muted-foreground peer-checked:bg-success/15 peer-checked:text-success peer-focus-visible:outline-2 peer-focus-visible:outline-ring"
                >
                  {emailNotifications ? "On" : "Off"}
                </span>
              </label>
            </div>

            <form
              onSubmit={save}
              className="grid gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-6 shadow-card-rest md:grid-cols-2 lg:gap-3 lg:p-4"
            >
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                <span>@handle</span>
                <input
                  name="handle"
                  value={handle}
                  onChange={(event) => setHandle(event.target.value)}
                  placeholder="@alex"
                  className={`${fieldClass} text-base text-foreground`}
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                <span>Default currency</span>
                <select
                  name="defaultCurrency"
                  value={defaultCurrency}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (isSupportedCurrency(value)) {
                      setDefaultCurrency(value);
                    }
                  }}
                  className={`${fieldClass} text-base text-foreground`}
                >
                  {Object.values(SUPPORTED_CURRENCIES).map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="submit"
                disabled={updateProfile.isPending}
                className="min-h-11 w-fit rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest disabled:opacity-60"
              >
                {updateProfile.isPending ? "Saving…" : "Save profile"}
              </button>

              {errorMessage && (
                <p role="alert" className="text-sm font-semibold text-destructive md:col-span-2">
                  {errorMessage}
                </p>
              )}
              {savedMessage && (
                <p role="status" className="text-sm font-semibold text-primary md:col-span-2">
                  {savedMessage}
                </p>
              )}
            </form>
          </section>
        </div>
        <button
          type="button"
          onClick={() => void authClient.signOut()}
          className="order-last inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-destructive/15 px-5 text-sm font-semibold text-destructive lg:col-start-1 lg:row-start-2"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </main>
  );
}

/** Password sign-ups start unverified, and inviting friends by email needs a verified address. */
function VerifyEmail({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  if (state === "sent")
    return (
      <p role="status" className="text-sm text-success">
        Check your inbox for the link.
      </p>
    );
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">Email not verified. </span>
      <button
        type="button"
        disabled={state === "sending"}
        onClick={async () => {
          setState("sending");
          const result = await authClient
            .sendVerificationEmail({ email, callbackURL: `${window.location.origin}/profile` })
            .catch(() => ({ error: true }));
          setState(result.error ? "failed" : "sent");
        }}
        className="font-semibold text-primary underline disabled:opacity-50"
      >
        Send verification link
      </button>
      {state === "failed" && (
        <span role="alert" className="block text-destructive">
          Could not send the link. Try again.
        </span>
      )}
    </p>
  );
}
