import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { useUpdateProfile } from "../lib/api-client";
import { authClient, beginAuthSetup, endAuthSetup } from "../lib/auth-client";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import authHero from "../assets/auth-stickers.jpg";
import { Eye, EyeOff, Moon, ReceiptText, Sun } from "lucide-react";
import { useThemeStore } from "../stores/theme-store";

export const Route = createFileRoute("/auth")({ component: AuthPage });
export function AuthPageExport() {
  return <AuthPage />;
}

function AuthPage() {
  const navigate = useNavigate();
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
    const validHandle = !handle || /^@?[a-zA-Z0-9_]{2,30}$/.test(handle);
    if (!validEmail || password.length < 8 || (mode === "sign-up" && (!name || !validHandle))) {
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
        const result = await authClient.signUp.email({ name, email, password });
        if (result.error) {
          endAuthSetup();
          throw new Error(result.error.message ?? "Sign up failed");
        }
        signUpSucceeded = true;
        setPendingProfileRetry(true);
      }
      setCurrency(selectedCurrency);
      await updateProfile({ handle, defaultCurrency: selectedCurrency });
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
      });
      if (result.error) throw new Error(result.error.message ?? "Google sign in failed");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign in failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col p-4 sm:p-6">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2 text-2xl font-black">
          <ReceiptText aria-hidden="true" className="text-primary" />
          Splitly
        </div>
        <button
          type="button"
          aria-label="Toggle appearance"
          aria-pressed={theme === "dark"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          className="grid size-11 place-items-center rounded-full bg-surface-container"
        >
          {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </button>
      </header>
      <div className="grid gap-5 md:my-auto md:grid-cols-2 lg:grid-cols-[7fr_5fr] lg:gap-6">
        <section className="flex min-w-0 flex-col overflow-hidden rounded-3xl bg-surface-container">
          <img
            src={authHero}
            alt="Travel tickets, a ramen bowl and currency coins"
            className="h-32 w-full object-cover sm:h-52 md:h-64 md:grow lg:h-80"
          />
          <div className="space-y-2 p-4 md:p-6">
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold">
              {supportedCurrencies.length} currencies · Zero math
            </span>
            <h1 className="text-2xl font-black tracking-tight lg:text-5xl">
              Split life, not friendships.
            </h1>
            <p className="text-muted-foreground">
              Scan receipts, track group trips, and settle in one tap.
            </p>
          </div>
        </section>
        <section className="flex items-center rounded-3xl bg-card p-5 shadow-sm md:p-6 lg:p-9">
          <div className="w-full space-y-3">
            <div className="grid grid-cols-2 rounded-full bg-surface-container p-1" role="tablist">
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
                  className={`min-h-11 rounded-full font-bold ${mode === value ? "bg-surface-container-lowest shadow-sm" : ""}`}
                >
                  {value === "sign-up" ? "Create account" : "Log in"}
                </button>
              ))}
            </div>
            <form className="space-y-3" noValidate onSubmit={submit}>
              {mode === "sign-up" && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-sm font-bold">
                    Name
                    <input
                      name="name"
                      className="mt-1 min-h-11 w-full rounded-xl border-0 bg-surface-container px-3"
                    />
                  </label>
                  <label className="block text-sm font-bold">
                    @handle (optional)
                    <input
                      name="handle"
                      className="mt-1 min-h-11 w-full rounded-xl border-0 bg-surface-container px-3"
                    />
                  </label>
                </div>
              )}
              <label className="block text-sm font-bold">
                Email
                <input
                  name="email"
                  type="email"
                  className="mt-1 min-h-11 w-full rounded-xl border-0 bg-surface-container px-3"
                />
              </label>
              <label className="block text-sm font-bold">
                Password
                <span className="relative mt-1 block">
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    minLength={8}
                    className="min-h-11 w-full rounded-xl border-0 bg-surface-container px-3 pr-12"
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-xl"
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
              </label>
              {mode === "sign-up" && (
                <label className="block text-sm font-bold">
                  Home currency
                  <select
                    name="currency"
                    defaultValue={currency}
                    className="mt-1 min-h-11 w-full rounded-xl border bg-background px-3"
                  >
                    {supportedCurrencies.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.code} · {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {error && (
                <p role="alert" className="text-sm font-semibold text-destructive">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={pending}
                className="min-h-12 w-full rounded-full bg-primary font-bold text-primary-foreground"
              >
                {pending
                  ? "Please wait…"
                  : mode === "sign-up"
                    ? pendingProfileRetry
                      ? "Retry profile setup"
                      : "Create account"
                    : "Log in"}
              </button>
            </form>
            <button
              type="button"
              disabled={pending}
              onClick={() => void google()}
              className="min-h-11 w-full rounded-full border font-bold"
            >
              Continue with Google
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled className="min-h-11 rounded-full border opacity-60">
                Apple · Coming soon
              </button>
              <button type="button" disabled className="min-h-11 rounded-full border opacity-60">
                Face ID / Passkey · Coming soon
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
