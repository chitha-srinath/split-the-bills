import { useRouter } from "expo-router";
import { ArrowRight, MailOpen } from "lucide-react-native";
import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { AuthCard } from "../components/auth-card";
import { Button, ErrorText, Field, Label, Row, T, TextLink } from "../components/ui";
import { authClient, isEmail, offlineAuthError } from "../lib/auth-client";
import { readStored, removeStored, writeStored } from "../lib/storage";
import { useColors } from "../theme";

const RESEND_SECONDS = 60;
const CODE_LENGTH = 6;
// The server's codes last 10 minutes at most; an older entry has nothing left to enter.
const KEEP_MS = 10 * 60_000;
// Android may close the app while the user reads the email; this brings the code step back.
const SENT_KEY = "sent-code";

const CODE_ERRORS: Record<string, string> = {
  INVALID_OTP: "That code didn't work. Check it, or send a new one.",
  OTP_EXPIRED: "That code has expired. Send a new one.",
  TOO_MANY_ATTEMPTS: "Too many wrong tries. Send a new code.",
};

function readSent() {
  const sent = readStored<{ email: string; at: number }>(SENT_KEY);
  return sent && Date.now() - sent.at < KEEP_MS ? sent : null;
}

/** Six boxes drawn under one invisible field, so pasting and the keyboard's code suggestion work. */
function CodeInput({
  value,
  onChange,
  onSubmit,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  onSubmit: () => void;
  disabled: boolean;
}) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const next = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <View style={{ gap: 4, opacity: disabled ? 0.5 : 1 }}>
      <Label>6-digit verification code</Label>
      <View>
        <Row gap={4}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <View
              key={i}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              style={{
                flex: 1,
                height: 48,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: focused && i === next ? 2 : 1,
                borderColor: focused && i === next ? c.primary : c.input,
                backgroundColor: c.containerLow,
              }}
            >
              <T font="mono" size={16} allowFontScaling={false}>
                {value[i] ?? ""}
              </T>
            </View>
          ))}
        </Row>
        <TextInput
          accessibilityLabel="6-digit verification code"
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, "").slice(0, CODE_LENGTH))}
          onSubmitEditing={onSubmit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!disabled}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          caretHidden
          selectionColor="transparent"
          style={{ position: "absolute", inset: 0, color: "transparent" }}
        />
      </View>
    </View>
  );
}

export default function SignInCodePage() {
  const c = useColors();
  const router = useRouter();
  const [sent, setSent] = useState(readSent);
  const [email, setEmail] = useState(sent?.email ?? "");
  const [code, setCode] = useState("");
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const wait = sent ? Math.ceil(RESEND_SECONDS - (now - sent.at) / 1000) : 0;
  const waiting = wait > 0;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function sendCode() {
    const address = email.trim();
    if (!isEmail(address)) return setError("Enter a valid email.");
    setPending(true);
    setError("");
    const result = await authClient.emailOtp
      .sendVerificationOtp({ email: address, type: "sign-in" })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error) return setError(result.error.message ?? "Couldn't send the code.");
    const next = { email: address, at: Date.now() };
    setNow(next.at);
    setSent(next);
    writeStored(SENT_KEY, next);
  }

  async function verify() {
    if (!sent || pending) return;
    if (code.length !== CODE_LENGTH) return setError("Enter the 6-digit code.");
    setPending(true);
    setError("");
    const result = await authClient.signIn
      .emailOtp({ email: sent.email, otp: code })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error)
      return setError(
        CODE_ERRORS[result.error.code ?? ""] ?? result.error.message ?? "That code didn't work.",
      );
    // The app root opens the home screen once the session arrives.
    removeStored(SENT_KEY);
  }

  return (
    <AuthCard
      icon={MailOpen}
      title="Sign in with Email OTP"
      description={
        // Unconfirmed and unknown emails get no code, and the page can't say which it was.
        sent ? (
          <>
            If <T weight="500">{sent.email}</T> has a confirmed account, we sent it a 6-digit code.
          </>
        ) : (
          "We'll email you a 6-digit code. No password needed."
        )
      }
      footer={
        <>
          {sent ? (
            <TextLink
              color="primary"
              label={
                waiting
                  ? `Resend code (${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")})`
                  : "Resend code"
              }
              disabled={waiting || pending}
              onPress={() => void sendCode()}
            />
          ) : (
            <View />
          )}
          <TextLink label="Use password" onPress={() => router.dismissTo("/auth")} />
        </>
      }
    >
      <Row style={{ alignItems: "flex-end" }}>
        <Field
          style={{ flex: 1 }}
          inputStyle={{ minHeight: 38, paddingVertical: 8, paddingHorizontal: 12 }}
          hitSlop={3}
          label="Email address"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          small
          kind="text"
          label="Send code"
          disabled={waiting}
          busy={pending && !code}
          onPress={() => void sendCode()}
          style={{ marginBottom: 3, backgroundColor: c.container }}
        />
      </Row>
      <CodeInput value={code} onChange={setCode} onSubmit={() => void verify()} disabled={!sent} />
      <ErrorText>{error}</ErrorText>
      <Button
        kind="primary"
        iconAfter
        icon={ArrowRight}
        label="Verify & sign in"
        disabled={!sent}
        busy={pending}
        onPress={() => void verify()}
      />
    </AuthCard>
  );
}
