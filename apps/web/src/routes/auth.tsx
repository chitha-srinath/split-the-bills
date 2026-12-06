import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { useUpdateProfile } from "../lib/api-client";
import { authClient, beginAuthSetup, endAuthSetup } from "../lib/auth-client";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import authHero from "../assets/auth-hero.svg";

export const Route = createFileRoute("/auth")({ component: AuthPage });
export function AuthPageExport() {
  return <AuthPage />;
}

function AuthPage() {
  const navigate = useNavigate();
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
    <main className="grid min-h-dvh overflow-hidden bg-background md:grid-cols-2 md:rounded-3xl">
      <section className="flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md space-y-6">
          <div>
            <p className="font-bold text-primary">Tabby</p>
            <h1 className="text-3xl font-black">Split life, not friendships.</h1>
          </div>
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
          <form className="space-y-4" noValidate onSubmit={submit}>
            {mode === "sign-up" && (
              <>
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
              </>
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
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                minLength={8}
                className="mt-1 min-h-11 w-full rounded-xl border-0 bg-surface-container px-3"
              />
              <button
                type="button"
                className="mt-1 min-h-11 min-w-11 rounded-full border px-3"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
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
      <section className="hidden items-center justify-center bg-primary-container p-8 md:flex lg:p-12">
        <img src={authHero} alt="Friends sharing an expense" className="max-h-[34rem] w-full" />
      </section>
    </main>
  );
}
