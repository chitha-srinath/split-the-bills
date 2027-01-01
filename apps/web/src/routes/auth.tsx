import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { useUpdateProfile } from "../lib/api-client";
import { authClient, beginAuthSetup, endAuthSetup } from "../lib/auth-client";
import { useCurrency } from "../hooks/use-currency";
import authHero from "../assets/auth-stickers.webp";
import { ArrowRight, CircleUserRound, Eye, EyeOff, MailDot } from "lucide-react";
import { ModeToggle } from "../components/mode-toggle";

export const Route = createFileRoute("/auth")({
  // reset-password sends people back here with ?reset=done, a failed Google sign-in with ?error=code.
  validateSearch: (search: Record<string, unknown>): { reset?: "done"; error?: string } => ({
    ...(search.reset === "done" ? { reset: "done" } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  component: AuthPage,
});

function googleErrorText(code: string | undefined) {
  if (!code) return "";
  // The address was never confirmed, so it isn't safe to join it to the Google account.
  if (code === "account_not_linked")
    return "This email already has a password. Log in with it, then confirm your email in Profile to use Google.";
  if (code === "access_denied") return "Google sign-in was cancelled.";
  return "Google sign-in didn't work. Please try again.";
}

function AuthPage() {
  const navigate = useNavigate();
  const { reset, error: googleError } = Route.useSearch();
  const { currency } = useCurrency();
  const { mutateAsync: updateProfile } = useUpdateProfile();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [pending, setPending] = useState(false);
  const [pendingProfileRetry, setPendingProfileRetry] = useState(false);
  // The account exists but saving its profile failed, so only the profile can still change.
  const finishing = mode === "sign-up" && pendingProfileRetry;
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(() => googleErrorText(googleError));
  useEffect(() => () => endAuthSetup(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    const handle = String(data.get("handle") ?? "").trim() || null;
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const isHandle = (value: string) => /^@?[a-zA-Z0-9_]{2,30}$/.test(value);
    const validHandle = !handle || isHandle(handle);
    // Log in takes an email or an @handle; the API looks the handle up.
    const validLogin = mode === "sign-in" ? validEmail || isHandle(email) : validEmail;
    const problem = (() => {
      if (!finishing) {
        if (!validLogin)
          return mode === "sign-in" ? "Enter your email or @handle." : "Enter a valid email.";
        if (password.length < 8) return "Password must be at least 8 characters.";
        if (mode === "sign-up" && !name) return "Enter your name.";
        if (mode === "sign-up" && password !== data.get("confirm"))
          return "The passwords don't match.";
      }
      if (mode === "sign-up" && !validHandle)
        return "Handles use 2 to 30 letters, numbers or underscores.";
      return "";
    })();
    if (problem) return setError(problem);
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
      // No currency question here: start with the country's currency, changeable in Profile.
      await updateProfile({ handle, defaultCurrency: currency });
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

  async function google() {
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: `${window.location.origin}/`,
        errorCallbackURL: `${window.location.origin}/auth`,
      });
      if (result.error) throw new Error(result.error.message ?? "Google sign in failed");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign in failed");
    } finally {
      setPending(false);
    }
  }

  const fieldClass =
    "mt-1 min-h-11 w-full rounded-2xl border border-input bg-surface-container-low px-4 text-sm font-normal text-foreground focus:ring-2 focus:ring-primary lg:min-h-9 lg:px-3";
  const labelClass = "block text-xs font-medium text-muted-foreground";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 p-4 md:max-w-3xl md:p-6 lg:max-w-5xl lg:gap-3 lg:py-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <img src="/icons/logo.svg" alt="" className="size-10 lg:size-9" />
          <span className="font-display text-xl font-bold">Splinzu</span>
        </div>
        <ModeToggle />
      </header>
      {/* Phone: stacked. Tablet: hero beside the form. Web: a narrower stack, hero row over the form. */}
      <div className="grid gap-6 md:my-auto md:grid-cols-2 lg:mx-auto lg:w-full lg:max-w-3xl lg:grid-cols-1 lg:gap-4">
        <section className="flex min-w-0 flex-col justify-between overflow-hidden rounded-3xl border border-border/40 bg-surface-container-low shadow-card-rest">
          <div className="relative">
            <img
              src={authHero}
              alt="Travel tickets, a ramen bowl and currency coins"
              className="h-44 w-full object-cover md:h-64 lg:h-56"
            />
            <div className="absolute inset-0 flex items-end bg-black/30 p-4">
              <span className="rounded-full bg-primary-container px-3 py-1 text-xs font-medium text-on-primary-container">
                Location-based · Zero math
              </span>
            </div>
          </div>
          <div className="space-y-1 p-4 md:space-y-2 md:p-6 lg:p-4">
            <h1 className="font-display text-2xl leading-[30px] font-bold tracking-tight text-balance md:text-4xl md:leading-[42px] lg:text-[32px] lg:leading-9 lg:font-extrabold">
              Good times. Even splits.
            </h1>
            <p className="text-sm text-pretty text-muted-foreground md:text-base lg:max-w-prose lg:text-sm">
              {/* Stitch tablet says "Scan receipts…"; receipt scan was removed, so it shares the phone line. */}
              <span className="lg:hidden">Add groups, log bill items, and settle in one tap.</span>
              <span className="max-lg:hidden">
                Built for Gen Z squads—add groups, split bills equally or by % and amount, and
                settle up in one tap across mobile, tablet, and web.
              </span>
            </p>
          </div>
        </section>
        <section className="flex items-center rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated lg:p-4">
          <div className="w-full space-y-4 lg:space-y-3">
            <div className="space-y-1" aria-live="polite">
              <h2 className="font-display text-xl font-bold">
                {mode === "sign-up" ? "Create account" : "Log in"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {finishing
                  ? "Your account is created. Choose your @handle to finish."
                  : mode === "sign-up"
                    ? "Claim your handle and start splitting with friends."
                    : "Welcome back to your squad."}
              </p>
            </div>
            <form className="space-y-3 lg:space-y-2" noValidate onSubmit={submit}>
              {mode === "sign-up" && (
                <label className={labelClass}>
                  Claim your @handle
                  <input name="handle" placeholder="@yourname" className={fieldClass} />
                </label>
              )}
              {mode === "sign-up" && !finishing && (
                <label className={labelClass}>
                  Name
                  <input name="name" maxLength={100} autoComplete="name" className={fieldClass} />
                </label>
              )}
              {!finishing && (
                <>
                  <label className={labelClass}>
                    {mode === "sign-in" ? "Email or @handle" : "Email"}
                    <input
                      name="email"
                      type={mode === "sign-in" ? "text" : "email"}
                      autoComplete={mode === "sign-in" ? "username" : "email"}
                      autoCapitalize="none"
                      placeholder={mode === "sign-up" ? "alex@campus.edu" : undefined}
                      className={fieldClass}
                    />
                  </label>
                  <div className={labelClass}>
                    <span className="flex items-center justify-between">
                      <label htmlFor="auth-password">Password</label>
                      {mode === "sign-in" && (
                        <Link to="/forgot-password" className="text-primary">
                          Forgot password?
                        </Link>
                      )}
                    </span>
                    <span className="relative block">
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        minLength={8}
                        autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                        placeholder={mode === "sign-up" ? "At least 8 characters" : undefined}
                        className={`${fieldClass} pr-12`}
                      />
                      <button
                        type="button"
                        className="absolute top-1 right-0 bottom-0 grid w-11 place-items-center rounded-2xl text-foreground"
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
                    <label className={labelClass}>
                      Confirm password
                      <input
                        name="confirm"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Re-enter your password"
                        className={fieldClass}
                      />
                    </label>
                  )}
                </>
              )}
              {reset && mode === "sign-in" && !error && (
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
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-card-rest lg:mt-1 lg:min-h-9"
              >
                {pending
                  ? "Please wait…"
                  : mode === "sign-up"
                    ? pendingProfileRetry
                      ? "Retry profile setup"
                      : "Start splitting"
                    : "Log in"}
                {!pending && mode === "sign-up" && <ArrowRight aria-hidden="true" size={18} />}
              </button>
            </form>
            {mode === "sign-in" && (
              <Link
                to="/sign-in-code"
                className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-full border border-border/40 bg-surface-container-low text-xs font-medium lg:min-h-8"
              >
                <MailDot aria-hidden="true" size={18} className="lg:size-4" />
                Sign in with Email OTP
              </Link>
            )}
            {!finishing && (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void google()}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-full bg-surface-container text-xs font-medium lg:min-h-8"
                >
                  <CircleUserRound aria-hidden="true" size={18} className="lg:size-4" />
                  Continue with Google
                </button>
                <div className="flex flex-wrap items-center justify-center border-t border-border/35 text-sm max-lg:-mb-3">
                  <span className="text-muted-foreground">
                    {mode === "sign-up" ? "Already have an account?" : "New to Splinzu?"}
                  </span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setMode(mode === "sign-up" ? "sign-in" : "sign-up");
                      setError("");
                    }}
                    className="min-h-11 px-1 font-semibold text-primary hover:underline lg:min-h-9"
                  >
                    {mode === "sign-up" ? "Log in" : "Create account"}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
