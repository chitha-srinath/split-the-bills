import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, CircleCheck, Circle, KeyRound } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  AuthCard,
  authFieldClass,
  authLabelClass,
  authSubmitClass,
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
    if (result.error) return setError(result.error.message ?? "Couldn't update the password.");
    setDone(true);
  }

  if (done)
    return (
      <AuthCard
        icon={CircleCheck}
        title="Password updated!"
        description="You're signed out everywhere else. Log in with your new password."
      >
        <Link to="/auth" search={{ reset: "done" }} className={authSubmitClass}>
          Log in
        </Link>
      </AuthCard>
    );

  if (!token || linkError)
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
      icon={KeyRound}
      title="Set new password"
      description="Choose a strong password for your Tabby account."
    >
      <form className="space-y-4" noValidate onSubmit={submit}>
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
        <ul className="flex flex-wrap gap-4 rounded-2xl bg-surface-container-low px-4 py-3 text-xs font-semibold">
          <Requirement met={checks.length}>8+ characters</Requirement>
          <Requirement met={checks.numberAndSymbol}>Number &amp; symbol</Requirement>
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
    </AuthCard>
  );
}

function Requirement({ met, children }: { met: boolean; children: string }) {
  const Icon = met ? CircleCheck : Circle;
  return (
    <li className={`flex items-center gap-1.5 ${met ? "text-success" : "text-muted-foreground"}`}>
      <Icon aria-hidden="true" size={16} />
      {children}
      <span className="sr-only">{met ? "(met)" : "(not met)"}</span>
    </li>
  );
}
