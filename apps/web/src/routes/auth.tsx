import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff, Lock, Mail, ReceiptText, Sparkles, User } from "lucide-react";
import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
});

/** Exported without the route wrapper for direct test rendering. */
export function AuthPageExport() {
  return <AuthPage />;
}

function GoogleIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [error, setError] = useState("");
  const [oauthFallback, setOauthFallback] = useState(false);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    name?: string;
  }>({});

  function validateFields(data: FormData): boolean {
    const errors: typeof fieldErrors = {};
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    const name = mode === "sign-up" ? String(data.get("name") ?? "") : undefined;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "Enter a valid email address.";
    }
    if (!password || password.length < 8) {
      errors.password = "Password must be at least 8 characters.";
    }
    if (mode === "sign-up" && (!name || name.trim().length === 0)) {
      errors.name = "Enter your name.";
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setOauthFallback(false);

    const data = new FormData(event.currentTarget);
    if (!validateFields(data)) return;

    setPending(true);

    const email = String(data.get("email"));
    const password = String(data.get("password"));
    const result =
      mode === "sign-up"
        ? await authClient.signUp.email({
            name: String(data.get("name")),
            email,
            password,
          })
        : await authClient.signIn.email({ email, password });

    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Authentication failed");
      return;
    }

    await navigate({ to: "/" });
  }

  async function handleGoogleSignIn() {
    setError("");
    setOauthFallback(false);
    setPending(true);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: `${window.location.origin}/`,
      });

      if (result.error) {
        setOauthFallback(true);
        setError(
          result.error.message ??
            "Google sign-in is unavailable. Please use Email/Password sign-in.",
        );
        setPending(false);
        return;
      }
    } catch {
      setOauthFallback(true);
      setError("Google sign-in failed. Please use Email/Password sign-in instead.");
      setPending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[75vh] w-full max-w-md items-center justify-center py-8">
      <div className="bento-card bento-glow w-full p-6 sm:p-8 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25">
            <ReceiptText className="size-6" />
          </div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl text-gradient">
            {mode === "sign-in" ? "Welcome back" : "Join the squad"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "sign-in"
              ? "Sign in to manage your shared expenses."
              : "Create an account to start tracking group splits."}
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border/70 bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("sign-in");
              setError("");
              setFieldErrors({});
              setOauthFallback(false);
            }}
            className={`min-h-11 rounded-lg py-1.5 text-xs font-bold transition-all ${
              mode === "sign-in"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("sign-up");
              setError("");
              setFieldErrors({});
              setOauthFallback(false);
            }}
            className={`min-h-11 rounded-lg py-1.5 text-xs font-bold transition-all ${
              mode === "sign-up"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sign Up
          </button>
        </div>

        {/* Google OAuth Button */}
        <button
          type="button"
          disabled={pending}
          onClick={() => void handleGoogleSignIn()}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border/80 bg-card px-4 text-xs font-bold text-foreground shadow-xs transition-all hover:bg-muted disabled:opacity-50"
        >
          <GoogleIcon />
          Continue with Google
        </button>

        <div className="relative flex items-center justify-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border/70" />
          </div>
          <span className="relative bg-card px-3 text-[0.7rem] font-bold uppercase tracking-wider text-muted-foreground">
            or with email
          </span>
        </div>

        {/* Error / OAuth fallback alert */}
        {(error || oauthFallback) && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive"
          >
            {error || "Google sign-in is unavailable. Please use Email/Password sign-in."}
          </div>
        )}

        {/* Form */}
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === "sign-up" && (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground" htmlFor="auth-name">
                Your name
              </label>
              <div className="relative flex items-center">
                <User className="absolute left-3.5 size-4 text-muted-foreground pointer-events-none" />
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  placeholder="Alex Rivera"
                  aria-label="Name"
                  className="min-h-11 w-full rounded-xl border border-border/80 bg-background/80 pl-10 pr-3.5 text-sm text-foreground outline-hidden transition-colors focus:border-primary"
                />
              </div>
              {fieldErrors.name && (
                <p className="text-[0.7rem] text-destructive" data-field-error="name">
                  {fieldErrors.name}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground" htmlFor="auth-email">
              Email address
            </label>
            <div className="relative flex items-center">
              <Mail className="absolute left-3.5 size-4 text-muted-foreground pointer-events-none" />
              <input
                id="auth-email"
                name="email"
                type="email"
                placeholder="alex@example.com"
                aria-label="Email"
                className="min-h-11 w-full rounded-xl border border-border/80 bg-background/80 pl-10 pr-3.5 text-sm text-foreground outline-hidden transition-colors focus:border-primary"
              />
            </div>
            {fieldErrors.email && (
              <p className="text-[0.7rem] text-destructive" data-field-error="email">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground" htmlFor="auth-password">
              Password
            </label>
            <div className="relative flex items-center">
              <Lock className="absolute left-3.5 size-4 text-muted-foreground pointer-events-none" />
              <input
                id="auth-password"
                name="password"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                aria-label="Password"
                className="min-h-11 w-full rounded-xl border border-border/80 bg-background/80 pl-10 pr-10 text-sm text-foreground outline-hidden transition-colors focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="text-[0.7rem] text-destructive" data-field-error="password">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:bg-primary/90 hover:shadow-primary/30 disabled:opacity-50"
          >
            {pending ? (
              "Please wait…"
            ) : mode === "sign-in" ? (
              <>
                Sign In <ArrowRight className="size-4" />
              </>
            ) : (
              <>
                Create Account <Sparkles className="size-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
