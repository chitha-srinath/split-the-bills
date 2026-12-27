import { useRouter } from "expo-router";
import { RotateCcwKey, Send } from "lucide-react-native";
import { useState } from "react";
import { AuthCard } from "../components/auth-card";
import { Button, ErrorText, Field, StatusText, TextLink } from "../components/ui";
import { authClient, isEmail, offlineAuthError } from "../lib/auth-client";
import { WEB_ORIGIN } from "../lib/config";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");

  async function submit() {
    const address = email.trim();
    if (!isEmail(address)) return setError("Enter a valid email.");
    setPending(true);
    setError("");
    const result = await authClient
      // The emailed link opens the website, where the new password is chosen.
      .requestPasswordReset({ email: address, redirectTo: `${WEB_ORIGIN}/reset-password` })
      .catch(offlineAuthError)
      .finally(() => setPending(false));
    if (result.error) return setError(result.error.message ?? "Couldn't send the link.");
    setSentTo(address);
  }

  return (
    <AuthCard
      icon={RotateCcwKey}
      title="Forgot password?"
      description="Enter the email tied to your Splinzu account and we'll send a reset link."
      footer={
        <>
          <TextLink
            color="primary"
            label="Sign in with Email OTP"
            onPress={() => router.replace("/sign-in-code")}
          />
          <TextLink label="Back to login" onPress={() => router.dismissTo("/auth")} />
        </>
      }
    >
      <Field
        label="Email address"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={() => void submit()}
      />
      <ErrorText>{error}</ErrorText>
      <Button
        kind="primary"
        iconAfter
        icon={Send}
        busy={pending}
        label={pending ? "Sending…" : sentTo ? "Send again" : "Send reset link"}
        onPress={() => void submit()}
      />
      {/* Same message whether or not the account exists, so this page can't probe for emails. */}
      <StatusText>
        {sentTo &&
          `If ${sentTo} has an account, a reset link is on its way. Choose the new password on the page it opens, then log in here.`}
      </StatusText>
    </AuthCard>
  );
}
