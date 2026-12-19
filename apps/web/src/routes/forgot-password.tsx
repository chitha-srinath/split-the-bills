import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, RotateCcwKey, Send } from "lucide-react";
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

export const Route = createFileRoute("/forgot-password")({ component: ForgotPasswordPage });

function ForgotPasswordPage() {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email.");
    setPending(true);
    setError("");
    const result = await authClient
      .requestPasswordReset({ email, redirectTo: `${window.location.origin}/reset-password` })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error) return setError(result.error.message ?? "Couldn't send the link.");
    setSentTo(email);
  }

  return (
    <AuthCard
      icon={RotateCcwKey}
      title="Forgot password?"
      description="Enter the email tied to your Splinzu account and we'll send a reset link."
      footer={
        <>
          <Link to="/sign-in-code" className="text-primary">
            Sign in with Email OTP
          </Link>
          <Link to="/auth" className="text-muted-foreground">
            Back to login
          </Link>
        </>
      }
    >
      <form className="space-y-3" noValidate onSubmit={submit}>
        <label className={authLabelClass}>
          Email address
          <input name="email" type="email" autoComplete="email" className={authFieldClass} />
        </label>
        {error && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className={authSubmitClass}>
          {pending ? "Sending…" : sentTo ? "Send again" : "Send reset link"}
          {!pending && <Send aria-hidden="true" size={18} />}
        </button>
      </form>
      {/* Same message whether or not the account exists, so this page can't probe for emails. */}
      {sentTo && (
        <p role="status" className={`${authSuccessBannerClass} justify-start`}>
          <MailCheck aria-hidden="true" size={18} className="shrink-0" />
          If {sentTo} has an account, a reset link is on its way. Check your inbox.
        </p>
      )}
    </AuthCard>
  );
}
