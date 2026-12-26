import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, CircleCheck, Circle, KeyRound, RectangleEllipsis } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  AuthCard,
  authFieldClass,
  authLabelClass,
  authSubmitClass,
  authSuccessBannerClass,
  offlineAuthError,
} from "../components/auth-card";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/reset-password")({
  // better-auth redirects here with ?token=… from the email, or ?error=INVALID_TOKEN.
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: ResetPasswordPage,
});

const passwordChecks = (password: string) => ({
  length: password.length >= 8,
  numberAndSymbol: /\d/.test(password) && /[^A-Za-z0-9]/.test(password),
});

function ResetPasswordPage() {
  const { token, error: linkError } = Route.useSearch();
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const checks = passwordChecks(password);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const confirm = String(new FormData(event.currentTarget).get("confirm") ?? "");
    if (!checks.length || !checks.numberAndSymbol)
      return setError("Use 8+ characters with a number and a symbol.");
    if (confirm !== password) return setError("The passwords don't match.");
    setPending(true);
    setError("");
    const result = await authClient
      .resetPassword({ newPassword: password, token: token! })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    // The link ran out, or another one was used, while this page was open.
    if (result.error?.code === "INVALID_TOKEN") return setExpired(true);
    if (result.error) return setError(result.error.message ?? "Couldn't update the password.");
    setDone(true);
  }

  if (!token || linkError || expired)
    return (
      <AuthCard
        icon={KeyRound}
        title="Link expired"
        description="This reset link is invalid or was already used. Ask for a new one."
      >
        <Link to="/forgot-password" className={authSubmitClass}>
          Send a new link
        </Link>
      </AuthCard>
    );

  return (
    <AuthCard
      icon={RectangleEllipsis}
      title="Set new password"
      description="Choose a strong password for your Splinzu account."
      back={{ to: "/forgot-password", label: "Back" }}
    >
      {done ? (
        <p role="status" className={authSuccessBannerClass}>
          Password updated!
          <Link
            to="/auth"
            search={{ reset: "done" }}
            className="inline-flex min-h-9 items-center rounded-full bg-success px-3 text-success-foreground"
          >
            Log in
          </Link>
        </p>
      ) : (
        <form className="space-y-3" noValidate onSubmit={submit}>
          <label className={authLabelClass}>
            New password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={authFieldClass}
            />
          </label>
          <label className={authLabelClass}>
            Confirm password
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              className={authFieldClass}
            />
          </label>
          {/* Phones spell the rules out in a column; tablet and web use the short labels in one row. */}
          <ul className="flex flex-col gap-1 rounded-2xl bg-surface-container-low p-3 text-xs font-medium md:flex-row md:items-center md:gap-4">
            <Requirement met={checks.length} short="8+ characters">
              At least 8 characters
            </Requirement>
            <Requirement met={checks.numberAndSymbol} short="Number & symbol">
              Includes a number &amp; symbol
            </Requirement>
          </ul>
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
          <button type="submit" disabled={pending} className={authSubmitClass}>
            {pending ? "Updating…" : "Update password"}
            {!pending && <Check aria-hidden="true" size={18} />}
          </button>
        </form>
      )}
    </AuthCard>
  );
}

function Requirement({ met, short, children }: { met: boolean; short: string; children: string }) {
  const Icon = met ? CircleCheck : Circle;
  return (
    <li className={`flex items-center gap-1.5 ${met ? "text-success" : "text-muted-foreground"}`}>
      <Icon aria-hidden="true" size={16} />
      <span className="md:hidden">{children}</span>
      <span className="max-md:hidden">{short}</span>
      <span className="sr-only">{met ? "(met)" : "(not met)"}</span>
    </li>
  );
}
