import { useRouter } from "expo-router";
import { ArrowRight, CircleUserRound, Eye, EyeOff, MailOpen } from "lucide-react-native";
import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import { Brand, ThemeButton } from "../components/header";
import {
  Button,
  Card,
  Chips,
  ErrorText,
  Field,
  Input,
  Label,
  Row,
  Screen,
  T,
  Title,
} from "../components/ui";
import { useCurrency } from "../hooks/use-currency";
import { useUpdateProfile } from "../lib/api";
import { authClient, authSetup, isEmail, offlineAuthError } from "../lib/auth-client";
import { WEB_ORIGIN } from "../lib/config";
import { signInWithGoogle } from "../lib/google";
import { useColors } from "../theme";

const hero = require("../../assets/auth-stickers.webp") as number;

const isHandle = (value: string) => /^@?[a-zA-Z0-9_]{2,30}$/.test(value);

export default function AuthPage() {
  const c = useColors();
  const router = useRouter();
  const { currency } = useCurrency();
  const { mutateAsync: updateProfile } = useUpdateProfile();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [pending, setPending] = useState(false);
  // The account exists but saving its profile failed, so only the profile can still change.
  const [accountMade, setAccountMade] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const signingUp = mode === "sign-up";

  function findProblem() {
    if (!accountMade) {
      if (signingUp ? !isEmail(email.trim()) : !isEmail(email.trim()) && !isHandle(email.trim()))
        return signingUp ? "Enter a valid email." : "Enter your email or @handle.";
      if (password.length < 8) return "Password must be at least 8 characters.";
      if (signingUp && !name.trim()) return "Enter your name.";
      if (signingUp && password !== confirm) return "The passwords don't match.";
    }
    if (signingUp && handle.trim() && !isHandle(handle.trim()))
      return "Handles use 2 to 30 letters, numbers or underscores.";
    return "";
  }

  async function submit() {
    const problem = findProblem();
    setError(problem);
    if (problem || pending) return;
    setPending(true);
    try {
      if (!signingUp) {
        // The API also takes an @handle here and looks it up.
        const result = await authClient.signIn
          .email({ email: email.trim(), password })
          .catch(offlineAuthError);
        if (result.error) setError(result.error.message ?? "Log in failed");
        return;
      }
      // Keeps this form open: the new session would otherwise open the app before the handle is saved.
      authSetup.set(true);
      if (!accountMade) {
        const result = await authClient.signUp
          .email({
            name: name.trim(),
            email: email.trim(),
            password,
            // The link in the confirmation email opens the website.
            callbackURL: `${WEB_ORIGIN}/profile`,
          })
          .catch(offlineAuthError);
        if (result.error) {
          authSetup.set(false);
          setError(result.error.message ?? "Sign up failed");
          return;
        }
        setAccountMade(true);
      }
      // No currency question here: start with the country's currency, changeable in Profile.
      await updateProfile({ handle: handle.trim() || null, defaultCurrency: currency });
      authSetup.set(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed");
    } finally {
      setPending(false);
    }
  }

  async function google() {
    setPending(true);
    setError("");
    try {
      setError(await signInWithGoogle());
    } finally {
      setPending(false);
    }
  }

  return (
    <Screen top gap={24}>
      <Row between>
        <Brand />
        <ThemeButton />
      </Row>
      <Card style={{ padding: 0, gap: 0 }}>
        <View
          style={{
            height: 176,
            overflow: "hidden",
            borderTopLeftRadius: 23,
            borderTopRightRadius: 23,
          }}
        >
          <Image
            source={hero}
            resizeMode="cover"
            accessibilityLabel="Travel tickets, a ramen bowl and currency coins"
            style={{ width: "100%", height: "100%" }}
          />
          <View
            style={{
              position: "absolute",
              inset: 0,
              padding: 16,
              alignItems: "flex-start",
              justifyContent: "flex-end",
              backgroundColor: "#322b4259",
            }}
          >
            <View
              style={{
                borderRadius: 999,
                paddingHorizontal: 12,
                paddingVertical: 4,
                backgroundColor: c.primaryContainer,
              }}
            >
              <T size={12} weight="500" style={{ color: "#ffffff" }}>
                Location-based · Zero math
              </T>
            </View>
          </View>
        </View>
        <View style={{ gap: 4, padding: 16 }}>
          <Title size={24}>Good times. Even splits.</Title>
          <T color="mutedForeground">Add groups, log bill items, and settle in one tap.</T>
        </View>
      </Card>
      <Card tone="card" style={{ padding: 24 }}>
        {!accountMade && (
          <Chips
            even
            label="Create account or log in"
            value={mode}
            options={[
              { value: "sign-up", label: "Create account" },
              { value: "sign-in", label: "Log in" },
            ]}
            onChange={(next) => {
              if (pending) return;
              setMode(next);
              setError("");
            }}
          />
        )}
        {accountMade && <T>Your account is created. Choose your @handle to finish.</T>}
        {signingUp && !accountMade && (
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            maxLength={100}
            autoComplete="name"
          />
        )}
        {signingUp && (
          <Field
            label="Claim your @handle"
            placeholder="@yourname"
            value={handle}
            onChangeText={setHandle}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={31}
          />
        )}
        {!accountMade && (
          <>
            <Field
              label={signingUp ? "Email" : "Email or @handle"}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete={signingUp ? "email" : "username"}
            />
            <View style={{ gap: 4 }}>
              <Label>Password</Label>
              <View>
                <Input
                  accessibilityLabel="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete={signingUp ? "new-password" : "current-password"}
                  onSubmitEditing={() => {
                    if (!signingUp) void submit();
                  }}
                  style={{ paddingRight: 52 }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                  onPress={() => setShowPassword((shown) => !shown)}
                  style={{
                    position: "absolute",
                    right: 0,
                    top: 0,
                    bottom: 0,
                    width: 48,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {showPassword ? (
                    <EyeOff size={20} color={c.foreground} />
                  ) : (
                    <Eye size={20} color={c.foreground} />
                  )}
                </Pressable>
              </View>
            </View>
            {signingUp && (
              <Field
                label="Confirm password"
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                onSubmitEditing={() => void submit()}
              />
            )}
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <Button
          kind="primary"
          iconAfter
          icon={ArrowRight}
          busy={pending}
          label={
            pending
              ? "Please wait…"
              : !signingUp
                ? "Log in"
                : accountMade
                  ? "Retry profile setup"
                  : "Start splitting"
          }
          onPress={() => void submit()}
        />
        {!accountMade && (
          <>
            {!signingUp && (
              <Button
                small
                kind="text"
                label="Forgot password?"
                onPress={() => router.push("/forgot-password")}
              />
            )}
            <Button
              small
              kind="card"
              icon={MailOpen}
              label="Sign in with Email OTP"
              style={{ backgroundColor: c.containerLow, minHeight: 36, marginTop: 4 }}
              disabled={pending}
              onPress={() => router.push("/sign-in-code")}
            />
            <Button
              small
              icon={CircleUserRound}
              label="Continue with Google"
              style={{ minHeight: 34, marginTop: 4 }}
              disabled={pending}
              onPress={() => void google()}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}
