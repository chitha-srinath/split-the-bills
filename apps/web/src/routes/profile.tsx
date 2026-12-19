import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, LogOut, User, Wallet } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  SUPPORTED_CURRENCIES,
  updateProfileSchema,
  type ProfileResponse,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { ActiveSessions } from "../components/active-sessions";
import { Passkeys } from "../components/passkeys";
import { PageBell } from "../components/notification-bell";
import { ProfileAvatar, ProfilePhotoControls } from "../components/profile-photo";
import { ProfileShareSheet } from "../components/profile-share-sheet";
import { initials } from "../lib/initials";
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

  // Seed the form once: later refetches (e.g. after the auto-split toggle saves) must not wipe unsaved edits.
  const seeded = useRef(false);
  useEffect(() => {
    if (!query.data || seeded.current) return;
    seeded.current = true;
    setHandle(query.data.handle ?? "");
    setDefaultCurrency(query.data.defaultCurrency);
    setAutoSplitTaxTip(query.data.autoSplitTaxTip);
    setEmailNotifications(query.data.emailNotifications ?? true);
    hydrateDefaultCurrency(query.data.defaultCurrency);
  }, [query.data, hydrateDefaultCurrency]);

  if (sessionPending) {
    return <ProfileLoading />;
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
    return <ProfileLoading />;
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
        if (updated) setHandle(updated.handle ?? "");
        setSavedMessage("Profile saved");
      },
      onError: (error) => {
        setErrorMessage(error instanceof Error ? error.message : "Could not save profile");
      },
    });
  }

  function saveSetting(
    change: { autoSplitTaxTip: boolean } | { emailNotifications: boolean },
    revert: () => void,
  ) {
    setErrorMessage(null);
    setSavedMessage(null);
    updateProfile.mutate(change, {
      onError: (error) => {
        revert();
        setErrorMessage(error instanceof Error ? error.message : "Could not save setting");
      },
    });
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 lg:space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground md:hidden"
          >
            <User className="size-5" />
          </span>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight md:text-2xl">
              <span className="md:hidden">Profile</span>
              <span className="max-md:hidden">Profile &amp; Settings</span>
            </h1>
            <p className="hidden text-sm text-muted-foreground lg:block">
              Manage your @handle, sessions, and appearance
            </p>
          </div>
        </div>
        <PageBell />
      </header>
      <div className="grid items-start gap-6 md:gap-4">
        <IdentityCard
          profile={profile}
          unverifiedEmail={
            session.user.emailVerified === false ? (session.user.email ?? undefined) : undefined
          }
          signOut={<SignOutButton className="max-lg:hidden lg:order-2 lg:min-h-10 lg:text-xs" />}
        />
        <div className="space-y-6 md:space-y-4">
          <ActiveSessions currentToken={session.session.token} />
          <Passkeys />
          <PayoutRails />
          <section className="grid gap-3 lg:gap-2" aria-label="Preferences">
            <h2 className="font-display text-base font-semibold">Preferences</h2>
            <div className="grid gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest lg:gap-3">
              <ThemeSwitch
                theme={theme}
                onToggle={() => setTheme(theme === "dark" ? "light" : "dark")}
              />
              <SettingToggle
                title="Auto-split tax & tip"
                description={
                  <>
                    <span className="md:hidden">Proportional on itemized bills</span>
                    <span className="max-md:hidden">Proportional on scanned receipts</span>
                  </>
                }
                checked={autoSplitTaxTip}
                disabled={updateProfile.isPending}
                onChange={(next) => {
                  setAutoSplitTaxTip(next);
                  saveSetting({ autoSplitTaxTip: next }, () => setAutoSplitTaxTip(!next));
                }}
              />
              <SettingToggle
                title="Email notifications"
                description="Friend requests, groups, bills, and reminders"
                checked={emailNotifications}
                disabled={updateProfile.isPending}
                onChange={(next) => {
                  setEmailNotifications(next);
                  saveSetting({ emailNotifications: next }, () => setEmailNotifications(!next));
                }}
              />
            </div>

            <ProfileForm
              onSubmit={save}
              handle={handle}
              onHandle={setHandle}
              defaultCurrency={defaultCurrency}
              onCurrency={setDefaultCurrency}
              saving={updateProfile.isPending}
              errorMessage={errorMessage}
              savedMessage={savedMessage}
            />
          </section>
        </div>
        <SignOutButton className="order-last w-full shadow-card-rest lg:hidden" />
      </div>
    </main>
  );
}

/** Mobile and tablet put Sign out under the settings; desktop puts it in the identity card's action row. */
function SignOutButton({ className }: { className: string }) {
  return (
    <button
      type="button"
      onClick={() => void authClient.signOut()}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-destructive/15 px-5 text-sm font-semibold text-destructive ${className}`}
    >
      <LogOut className="size-4" aria-hidden="true" />
      <span>Sign out</span>
    </button>
  );
}

function ProfileLoading() {
  return (
    <main aria-busy="true" aria-label="Loading profile" className="mx-auto max-w-3xl p-6">
      Loading profile…
    </main>
  );
}

/**
 * Stitch identity card. One set of controls, laid out three ways:
 * mobile: identity + Share, then a divided Edit/Delete row; tablet: one row ending in Edit, Delete,
 * Share; desktop: identity above a four-up action grid (Edit, Delete, Share, Sign out).
 */
function IdentityCard({
  profile,
  unverifiedEmail,
  signOut,
}: {
  profile: ProfileResponse;
  unverifiedEmail?: string;
  signOut: ReactNode;
}) {
  return (
    <section className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated md:flex md:p-4 lg:grid lg:grid-cols-4 lg:gap-2">
      <div className="flex min-w-0 items-center gap-3 md:flex-1 lg:col-span-4 lg:mb-1">
        <ProfileAvatar
          avatar={profile.avatar}
          initials={profileInitials(profile)}
          className="size-16 text-xl"
        />
        <div className="min-w-0">
          <h2 className="truncate font-display text-base font-semibold md:text-xl md:font-bold">
            {profile.name ?? profile.handle ?? "Tabby member"}
          </h2>
          {profile.handle && <p className="text-sm text-muted-foreground">{profile.handle}</p>}
          <p className="truncate text-sm text-muted-foreground">
            {profile.email ?? "Email unavailable"}
          </p>
          {unverifiedEmail && <VerifyEmail email={unverifiedEmail} />}
        </div>
      </div>
      <div className="justify-self-end md:order-1 lg:order-1 lg:justify-self-stretch">
        <ProfileShareSheet handle={profile.handle} />
      </div>
      <ProfilePhotoControls
        hasPhoto={Boolean(profile.avatar)}
        className="col-span-2 flex gap-2 border-t border-border/30 pt-2 md:border-0 md:pt-0 lg:contents"
      />
      {signOut}
    </section>
  );
}

function PayoutRails() {
  return (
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
  );
}

function ThemeSwitch({ theme, onToggle }: { theme: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={theme === "dark"}
      onClick={onToggle}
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
      <span className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-medium capitalize text-primary-foreground shadow-pill md:px-4">
        {theme}
      </span>
    </button>
  );
}

function SettingToggle({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description: ReactNode;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
      <span>
        <span className="block font-display font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className="shrink-0 rounded-full bg-surface-container-high px-3 py-1 text-xs font-medium text-muted-foreground peer-checked:bg-success/15 peer-checked:text-success peer-focus-visible:outline-2 peer-focus-visible:outline-ring"
      >
        {checked ? "On" : "Off"}
      </span>
    </label>
  );
}

const fieldClass =
  "min-h-11 rounded-2xl border border-border/45 bg-surface-container-low px-4 font-normal";

function ProfileForm({
  onSubmit,
  handle,
  onHandle,
  defaultCurrency,
  onCurrency,
  saving,
  errorMessage,
  savedMessage,
}: {
  onSubmit: (event: FormEvent) => void;
  handle: string;
  onHandle: (value: string) => void;
  defaultCurrency: SupportedCurrencyCode;
  onCurrency: (code: SupportedCurrencyCode) => void;
  saving: boolean;
  errorMessage: string | null;
  savedMessage: string | null;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-6 shadow-card-rest md:grid-cols-2 lg:gap-3 lg:p-4"
    >
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
        <span>@handle</span>
        <input
          name="handle"
          value={handle}
          onChange={(event) => onHandle(event.target.value)}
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
              onCurrency(value);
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
        disabled={saving}
        className="min-h-11 w-fit rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save profile"}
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
