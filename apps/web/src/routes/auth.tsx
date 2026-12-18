import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { useUpdateProfile } from "../lib/api-client";
import { authClient, beginAuthSetup, endAuthSetup } from "../lib/auth-client";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import authHero from "../assets/auth-stickers.jpg";
import {
  Apple,
  ArrowRight,
  CircleUserRound,
  Eye,
  EyeOff,
  Fingerprint,
  MailCheck,
  Moon,
  ReceiptText,
  Sun,
} from "lucide-react";
import { useThemeStore } from "../stores/theme-store";
import { passkeysSupported } from "../components/passkeys";

export const Route = createFileRoute("/auth")({
  // reset-password sends people back here with ?reset=done.
  validateSearch: (search: Record<string, unknown>): { reset?: "done" } =>
    search.reset === "done" ? { reset: "done" } : {},
  component: AuthPage,
});
export function AuthPageExport() {
  return <AuthPage />;
}

function AuthPage() {
  const navigate = useNavigate();
  const { reset } = Route.useSearch();
  const { theme, setTheme } = useThemeStore();
  const { currency, setCurrency, supportedCurrencies } = useCurrency();
  const { mutateAsync: updateProfile } = useUpdateProfile();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [pending, setPending] = useState(false);
  const [pendingProfileRetry, setPendingProfileRetry] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => endAuthSetup(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    const handle = String(data.get("handle") ?? "").trim() || null;
    const rawCurrency = String(data.get("currency") ?? currency).toUpperCase();
    const selectedCurrency = isSupportedCurrency(rawCurrency) ? rawCurrency : currency;
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const isHandle = (value: string) => /^@?[a-zA-Z0-9_]{2,30}$/.test(value);
    const validHandle = !handle || isHandle(handle);
    // Log in takes an email or an @handle; the API looks the handle up.
    const validLogin = mode === "sign-in" ? validEmail || isHandle(email) : validEmail;
    if (!validLogin || password.length < 8 || (mode === "sign-up" && (!name || !validHandle))) {
      setError(
        password.length < 8
          ? "Password must be at least 8 characters."
          : "Complete all required fields.",
      );
      return;
    }
    setPending(true);
    setError("");
    let signUpSucceeded = pendingProfileRetry;
    try {
      if (mode === "sign-in") {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.message ?? "Log in failed");
        await navigate({ to: "/" });
        return;
      }
      beginAuthSetup();
      if (!pendingProfileRetry) {
        // The verification email links back here; without it better-auth sends users to the API's "/".
        const result = await authClient.signUp.email({
          name,
          email,
          password,
          callbackURL: `${window.location.origin}/profile`,
        });
        if (result.error) {
          endAuthSetup();
          throw new Error(result.error.message ?? "Sign up failed");
        }
        signUpSucceeded = true;
        setPendingProfileRetry(true);
      }
      setCurrency(selectedCurrency);
      await updateProfile({ handle, defaultCurrency: selectedCurrency });
      // Stays true on failure on purpose: the retry must skip creating the account again.
      // oxlint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally
      setPendingProfileRetry(false);
      endAuthSetup();
      await navigate({ to: "/" });
    } catch (cause) {
      if (mode === "sign-up" && !signUpSucceeded) endAuthSetup();
      setError(cause instanceof Error ? cause.message : "Authentication failed");
    } finally {
      setPending(false);
    }
  }

  async function faceId() {
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) throw new Error(result.error.message ?? "Face ID sign-in failed");
      await navigate({ to: "/" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Face ID sign-in failed");
    } finally {
      setPending(false);
    }
  }

  async function google() {
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: `${window.location.origin}/`,
      });
      if (result.error) throw new Error(result.error.message ?? "Google sign in failed");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign in failed");
    } finally {
      setPending(false);
    }
  }

  const fieldClass =
    "mt-1 min-h-11 w-full rounded-2xl border-0 bg-surface-container-low px-4 text-sm font-normal text-foreground focus:ring-2 focus:ring-primary";
  const labelClass = "block text-xs font-medium text-muted-foreground";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col p-4 sm:p-6 lg:max-w-5xl lg:px-6 lg:py-4">
      <header className="mb-6 flex items-center justify-between lg:mb-3">
        <div className="flex items-center gap-2">
          <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground lg:size-9">
            <ReceiptText aria-hidden="true" size={20} />
          </span>
          <span className="font-display text-xl font-bold">Tabby</span>
          <span className="rounded-full bg-surface-container px-3 py-1 text-xs font-medium text-muted-foreground max-md:hidden">
            PWA Web App
          </span>
        </div>
        <button
          type="button"
          aria-label="Toggle appearance"
          aria-pressed={theme === "dark"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          className="grid size-11 place-items-center rounded-full border border-border/40 bg-surface-container shadow-card-rest"
        >
          {theme === "dark" ? (
            <Sun aria-hidden="true" size={18} />
          ) : (
            <Moon aria-hidden="true" size={18} />
          )}
        </button>
      </header>
      <div className="grid gap-6 md:my-auto lg:grid-cols-12 lg:gap-4">
        <section className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border/40 bg-surface-container-low shadow-card-rest lg:col-span-7">
          <div className="relative">
            <img
              src={authHero}
              alt="Travel tickets, a ramen bowl and currency coins"
              className="h-40 w-full object-cover sm:h-52 md:h-64 lg:h-56"
            />
            <div className="absolute inset-0 flex items-end bg-black/30 p-4 md:p-6 lg:p-4">
              <span className="rounded-full bg-primary-container px-4 py-2 text-xs font-semibold text-on-primary-container md:text-sm lg:px-3 lg:py-1 lg:text-xs">
                {supportedCurrencies.length} currencies · Zero math
              </span>
            </div>
          </div>
          <div className="space-y-2 p-4 md:p-6 lg:p-4">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-balance lg:text-[32px] lg:leading-9">
              Split bills, not friendships.
            </h1>
            <p className="text-sm text-muted-foreground">
              <span className="md:hidden">Add groups, log bill items, and settle in one tap.</span>
              <span className="max-md:hidden lg:hidden">
                Scan receipts, track group trips, and settle in one tap.
              </span>
              <span className="max-lg:hidden">
                Built for Gen Z squads—add groups, split bills equally or by % and amount, and
                settle up in one tap across mobile, tablet, and web.
              </span>
            </p>
          </div>
        </section>
        <section className="flex items-center rounded-3xl border border-border/45 bg-card p-5 shadow-card-elevated md:p-6 lg:col-span-5 lg:p-4">
          <div className="w-full space-y-4 lg:space-y-3">
            <div
              className="grid grid-cols-2 gap-1 rounded-full border border-border/40 bg-surface-container p-1"
              role="tablist"
            >
              {(["sign-up", "sign-in"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  disabled={pending}
                  onClick={() => {
                    if (pending) return;
                    setMode(value);
                    setError("");
                  }}
                  className={`min-h-10 rounded-full text-xs font-semibold ${mode === value ? "bg-primary text-primary-foreground shadow-card-rest" : ""}`}
                >
                  {value === "sign-up" ? "Create account" : "Log in"}
                </button>
              ))}
            </div>
            <form className="space-y-4 lg:space-y-3" noValidate onSubmit={submit}>
              {mode === "sign-up" && (
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelClass}>
                    Name
                    <input name="name" className={fieldClass} />
                  </label>
                  <label className={labelClass}>
                    Claim your @handle
                    <input name="handle" placeholder="Optional" className={fieldClass} />
                  </label>
                </div>
              )}
              <label className={labelClass}>
                {mode === "sign-in" ? "Email or @handle" : "Email"}
                <input
                  name="email"
                  type={mode === "sign-in" ? "text" : "email"}
                  autoComplete={mode === "sign-in" ? "username" : "email"}
                  autoCapitalize="none"
                  className={fieldClass}
                />
              </label>
              <div className={labelClass}>
                <span className="flex items-center justify-between">
                  <label htmlFor="auth-password">
                    {mode === "sign-in" ? "Passcode" : "Password"}
                  </label>
                  {mode === "sign-in" && (
                    <Link to="/forgot-password" className="font-semibold text-primary">
                      Forgot password?
                    </Link>
                  )}
                </span>
                <span className="relative mt-1 block">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    minLength={8}
                    className={`${fieldClass} mt-0 pr-12`}
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-2xl text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" size={18} />
                    ) : (
                      <Eye aria-hidden="true" size={18} />
                    )}
                  </button>
                </span>
              </div>
              {mode === "sign-up" && (
                <fieldset>
                  <legend className={labelClass}>Home currency</legend>
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {supportedCurrencies.map((item) => (
                      <label key={item.code} className="relative">
                        <input
                          type="radio"
                          name="currency"
                          value={item.code}
                          defaultChecked={item.code === currency}
                          aria-label={`${item.code} · ${item.name}`}
                          className="peer sr-only"
                        />
                        <span className="grid min-h-9 cursor-pointer place-items-center rounded-full bg-surface-container text-xs font-semibold peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
                          {item.code}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {reset && !error && (
                <p role="status" className="text-sm font-semibold text-success">
                  Password updated. Log in with your new password.
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm font-semibold text-destructive">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={pending}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground shadow-card-rest"
              >
                {pending
                  ? "Please wait…"
                  : mode === "sign-up"
                    ? pendingProfileRetry
                      ? "Retry profile setup"
                      : "Start splitting"
                    : "Log in"}
                {!pending && <ArrowRight aria-hidden="true" size={18} />}
              </button>
            </form>
            {mode === "sign-in" && passkeysSupported() && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void faceId()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-border/40 bg-surface-container-low text-xs font-semibold"
              >
                <Fingerprint aria-hidden="true" size={16} />
                Log in with Face ID
              </button>
            )}
            <Link
              to="/sign-in-code"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-border/40 bg-surface-container-low text-xs font-semibold"
            >
              <MailCheck aria-hidden="true" size={16} />
              Sign in with Email OTP
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled
                aria-label="Apple sign-in · Coming soon"
                title="Coming soon"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-surface-container text-xs font-semibold opacity-60"
              >
                <Apple aria-hidden="true" size={16} />
                Apple
              </button>
              <button
                type="button"
                disabled={pending}
                aria-label="Continue with Google"
                onClick={() => void google()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-surface-container text-xs font-semibold"
              >
                <CircleUserRound aria-hidden="true" size={16} />
                Google
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
