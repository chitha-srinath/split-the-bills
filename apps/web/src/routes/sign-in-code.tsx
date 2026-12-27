import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, MailDot } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import {
  AuthCard,
  authFieldClass,
  authLabelClass,
  authSubmitClass,
  offlineAuthError,
} from "../components/auth-card";
import { authClient } from "../lib/auth-client";
import { safeSession } from "../lib/safe-storage";

export const Route = createFileRoute("/sign-in-code")({ component: SignInCodePage });

const RESEND_SECONDS = 60;
const CODE_LENGTH = 6;
// Phones may drop the tab while the user reads the email; this brings the code step back on reload.
const SENT_CODE_KEY = "splinzu.sentCode";

const CODE_ERRORS: Record<string, string> = {
  INVALID_OTP: "That code didn't work. Check it, or send a new one.",
  OTP_EXPIRED: "That code has expired. Send a new one.",
  TOO_MANY_ATTEMPTS: "Too many wrong tries. Send a new code.",
};

function readSentCode(): { email: string; sentAt: number } {
  return JSON.parse(safeSession.get(SENT_CODE_KEY) ?? '{"email":"","sentAt":0}');
}

function SignInCodePage() {
  const navigate = useNavigate();
  const [saved] = useState(readSentCode);
  const [email, setEmail] = useState(saved.email);
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState(saved.email);
  const [wait, setWait] = useState(() =>
    Math.max(0, Math.ceil(RESEND_SECONDS - (Date.now() - saved.sentAt) / 1000)),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function sendCode() {
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setError("Enter a valid email.");
    setPending(true);
    setError("");
    const result = await authClient.emailOtp
      .sendVerificationOtp({ email: address, type: "sign-in" })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error) return setError(result.error.message ?? "Couldn't send the code.");
    setSentTo(address);
    setWait(RESEND_SECONDS);
    safeSession.set(SENT_CODE_KEY, JSON.stringify({ email: address, sentAt: Date.now() }));
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentTo) return;
    if (code.length !== CODE_LENGTH) return setError("Enter the 6-digit code.");
    setPending(true);
    setError("");
    const result = await authClient.signIn
      .emailOtp({ email: sentTo, otp: code })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error)
      return setError(
        CODE_ERRORS[result.error.code ?? ""] ?? result.error.message ?? "That code didn't work.",
      );
    safeSession.remove(SENT_CODE_KEY);
    await navigate({ to: "/" });
  }

  return (
    <AuthCard
      icon={MailDot}
      title="Sign in with Email OTP"
      description={
        sentTo ? (
          <>
            {/* Unconfirmed and unknown emails get no code, and the page can't say which it was. */}
            If <strong className="font-medium break-words text-foreground">{sentTo}</strong> has a
            confirmed account, we sent it a 6-digit code.
          </>
        ) : (
          "We'll email you a 6-digit code. No password needed."
        )
      }
      footer={
        <>
          <button
            type="button"
            disabled={!sentTo || wait > 0 || pending}
            onClick={() => void sendCode()}
            className="text-primary disabled:text-muted-foreground"
          >
            {wait > 0
              ? `Resend code (${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")})`
              : sentTo
                ? "Resend code"
                : ""}
          </button>
          <Link to="/auth" className="text-muted-foreground">
            Use password
          </Link>
        </>
      }
    >
      <form className="space-y-4" noValidate onSubmit={verify}>
        <div className={authLabelClass}>
          <label htmlFor="otp-email">Email address</label>
          <div className="mt-1 flex gap-2">
            <input
              id="otp-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={`${authFieldClass} mt-0`}
            />
            <button
              type="button"
              disabled={pending || wait > 0}
              onClick={() => void sendCode()}
              className="min-h-11 shrink-0 rounded-full bg-surface-container px-4 text-xs font-semibold text-primary disabled:opacity-60"
            >
              Send code
            </button>
          </div>
        </div>
        <div className={authLabelClass}>
          <label htmlFor="otp-code">6-digit verification code</label>
          <div className="relative mt-1">
            <input
              id="otp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              disabled={!sentTo}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))
              }
              className="peer absolute inset-0 z-10 w-full opacity-0 disabled:cursor-not-allowed"
            />
            <div
              aria-hidden="true"
              className="grid grid-cols-6 gap-1 peer-disabled:opacity-50 md:gap-2 lg:gap-1 [&>span]:peer-focus-visible:ring-2"
            >
              {Array.from({ length: CODE_LENGTH }, (_, index) => (
                <span
                  key={index}
                  className={`grid h-12 place-items-center rounded-2xl border bg-surface-container-low font-mono text-sm font-medium text-foreground md:h-14 lg:h-12 ring-primary ${index === Math.min(code.length, CODE_LENGTH - 1) ? "border-primary" : "border-input"}`}
                >
                  {code[index] ?? ""}
                </span>
              ))}
            </div>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {error}
          </p>
        )}
        {/* "Send code" lives beside the email field, as in Stitch; this only verifies. */}
        <button type="submit" disabled={pending || !sentTo} className={authSubmitClass}>
          {pending ? "Please wait…" : "Verify & sign in"}
          {!pending && <ArrowRight aria-hidden="true" size={18} />}
        </button>
      </form>
    </AuthCard>
  );
}
