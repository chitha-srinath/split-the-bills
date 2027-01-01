import { useRouter } from "expo-router";
import { ArrowRight, CircleUserRound, Eye, EyeOff, MailDot } from "lucide-react-native";
import { useRef, useState } from "react";
import { Image, Pressable, View, type TextInputInstance } from "react-native";
import { Brand, ThemeButton } from "../components/header";
import {
  Button,
  Card,
  ErrorText,
  Field,
  Input,
  Label,
  Row,
  Screen,
  T,
  TextLink,
  Title,
} from "../components/ui";
import { useCurrency } from "../hooks/use-currency";
import { useUpdateProfile } from "../lib/api";
import { authClient, authSetup, isEmail, offlineAuthError } from "../lib/auth-client";
import { WEB_ORIGIN } from "../lib/config";
import { signInWithGoogle } from "../lib/google";
import { ApiError } from "../lib/http";
import { tint, useColors } from "../theme";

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
  const [badField, setBadField] = useState<string>();
  const signingUp = mode === "sign-up";
  const inputs = useRef<Record<string, TextInputInstance | null>>({});
  const inputRef = (field: string) => (input: TextInputInstance | null) => {
    inputs.current[field] = input;
  };

  const fieldError = (field: string) => (badField === field ? error : undefined);

  // Top to bottom, so the cursor lands on the first field that needs attention.
  function findProblem(): [field: string, text: string] | undefined {
    if (signingUp && handle.trim() && !isHandle(handle.trim()))
      return ["handle", "Handles use 2 to 30 letters, numbers or underscores."];
    if (accountMade) return;
    if (signingUp && !name.trim()) return ["name", "Enter your name."];
    if (!isEmail(email.trim()) && (signingUp || !isHandle(email.trim())))
      return ["email", signingUp ? "Enter a valid email." : "Enter your email or @handle."];
    if (password.length < 8) return ["password", "Password must be at least 8 characters."];
    if (signingUp && password !== confirm) return ["confirm", "The passwords don't match."];
  }

  async function submit() {
    if (pending) return;
    const problem = findProblem();
    setError(problem?.[1] ?? "");
    setBadField(problem?.[0]);
    if (problem) return inputs.current[problem[0]]?.focus();
    let made = accountMade;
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
        made = true;
      }
      // No currency question here: start with the country's currency, changeable in Profile.
      await updateProfile({ handle: handle.trim() || null, defaultCurrency: currency });
      authSetup.set(false);
    } catch (cause) {
      setAccountMade(made);
      // 409: the handle is taken.
      if (cause instanceof ApiError && cause.status === 409) {
        setBadField("handle");
        inputs.current.handle?.focus();
      }
      setError(cause instanceof Error ? cause.message : "Authentication failed");
    } finally {
      setPending(false);
    }
  }

  async function google() {
    setPending(true);
    setError("");
    setBadField(undefined);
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
        <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
          <Title>{signingUp ? "Create account" : "Log in"}</Title>
          <T color="mutedForeground">
            {accountMade
              ? "Your account is created. Choose your @handle to finish."
              : signingUp
                ? "Claim your handle and start splitting with friends."
                : "Welcome back to your squad."}
          </T>
        </View>
        {signingUp && (
          <Field
            ref={inputRef("handle")}
            label="Claim your @handle"
            error={fieldError("handle")}
            placeholder="@yourname"
            value={handle}
            onChangeText={setHandle}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={31}
          />
        )}
        {signingUp && !accountMade && (
          <Field
            ref={inputRef("name")}
            label="Name"
            error={fieldError("name")}
            value={name}
            onChangeText={setName}
            maxLength={100}
            autoComplete="name"
          />
        )}
        {!accountMade && (
          <>
            <Field
              ref={inputRef("email")}
              label={signingUp ? "Email" : "Email or @handle"}
              error={fieldError("email")}
              placeholder={signingUp ? "alex@campus.edu" : undefined}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete={signingUp ? "email" : "username"}
            />
            <View style={{ gap: 4 }}>
              <Row between>
                <Label>Password</Label>
                {!signingUp && (
                  <TextLink
                    label="Forgot password?"
                    color="primary"
                    disabled={pending}
                    onPress={() => router.push("/forgot-password")}
                  />
                )}
              </Row>
              <View>
                <Input
                  ref={inputRef("password")}
                  accessibilityLabel="Password"
                  placeholder={signingUp ? "At least 8 characters" : undefined}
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
              <ErrorText>{fieldError("password")}</ErrorText>
            </View>
            {signingUp && (
              <Field
                ref={inputRef("confirm")}
                label="Confirm password"
                error={fieldError("confirm")}
                placeholder="Re-enter your password"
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
        <ErrorText>{!badField && error}</ErrorText>
        <Button
          kind="primary"
          iconAfter
          icon={signingUp ? ArrowRight : undefined}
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
                kind="card"
                icon={MailDot}
                iconSize={18}
                label="Sign in with Email OTP"
                style={{ backgroundColor: c.containerLow, minHeight: 36, marginTop: 4 }}
                disabled={pending}
                onPress={() => router.push("/sign-in-code")}
              />
            )}
            <Button
              small
              icon={CircleUserRound}
              iconSize={18}
              label="Continue with Google"
              style={{ minHeight: 34, marginTop: 4 }}
              disabled={pending}
              onPress={() => void google()}
            />
            <Row
              gap={0}
              wrap
              style={{
                justifyContent: "center",
                borderTopWidth: 1,
                borderTopColor: tint(c.border, 0.4),
                marginTop: 4,
                marginBottom: -12,
              }}
            >
              <T color="mutedForeground">
                {signingUp ? "Already have an account?" : "New to Splinzu?"}
              </T>
              <Button
                kind="text"
                label={signingUp ? "Log in" : "Create account"}
                style={{ paddingHorizontal: 4 }}
                disabled={pending}
                onPress={() => {
                  setMode(signingUp ? "sign-in" : "sign-up");
                  setError("");
                  setBadField(undefined);
                }}
              />
            </Row>
          </>
        )}
      </Card>
    </Screen>
  );
}
