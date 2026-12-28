import {
  describeUserAgent,
  profileInitials,
  updateProfileSchema,
  type ProfileResponse,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Camera, Laptop, LogOut, Smartphone, Tablet, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Switch, View } from "react-native";
import { ShareProfileButton } from "../../components/share";
import { ErrorState, Loading } from "../../components/states";
import {
  Avatar,
  Button,
  Card,
  Chips,
  confirm,
  ErrorText,
  Field,
  Pill,
  Row,
  Screen,
  Section,
  Select,
  StatusText,
  T,
  TextLink,
  Title,
} from "../../components/ui";
import { clearStoredCurrency, currencyOptions, setCurrency } from "../../hooks/use-currency";
import { profileQueryOptions, useUpdateProfile } from "../../lib/api";
import { authClient, offlineAuthError } from "../../lib/auth-client";
import { WEB_ORIGIN } from "../../lib/config";
import { draftPrefix } from "../../lib/draft";
import { reportUnauthorized } from "../../lib/http";
import { pickAvatar } from "../../lib/image";
import { removeStored, storedKeys } from "../../lib/storage";
import { setTheme, THEME_OPTIONS, themeStore, useColors } from "../../theme";

export default function ProfilePage() {
  const { data: session } = authClient.useSession();
  const query = useQuery(profileQueryOptions(session?.user.id));
  if (!session || query.isPending)
    return (
      <Screen>
        <Loading shape="rows" label="Loading profile…" />
      </Screen>
    );
  if (!query.data)
    return (
      <Screen>
        <ErrorState
          title="Could not load your profile"
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
        <SignOutButton userId={session.user.id} />
      </Screen>
    );
  const { user } = session;
  return (
    <Screen gap={24} onRefresh={() => query.refetch()}>
      <Title size={24}>Profile</Title>
      <IdentityCard
        profile={query.data}
        photo={query.data.avatar ?? user.image}
        unverifiedEmail={user.emailVerified ? undefined : user.email}
      />
      <ActiveSessions currentToken={session.session.token} />
      <Section title="Preferences" gap={12}>
        <Preferences profile={query.data} />
        <ProfileForm profile={query.data} />
      </Section>
      <SignOutButton userId={user.id} />
      <T size={12} center color="mutedForeground">
        Splinzu {Constants.expoConfig?.version}
      </T>
    </Screen>
  );
}

function IdentityCard({
  profile,
  photo,
  unverifiedEmail,
}: {
  profile: ProfileResponse;
  photo?: string | null;
  unverifiedEmail?: string;
}) {
  const c = useColors();
  const update = useUpdateProfile();
  const [pickError, setPickError] = useState("");
  async function editPhoto() {
    setPickError("");
    update.reset();
    try {
      const photoUri = await pickAvatar();
      if (photoUri) update.mutate({ photoUri });
    } catch (cause) {
      setPickError(cause instanceof Error ? cause.message : "That image couldn't be used.");
    }
  }
  return (
    <Card tone="card" style={{ padding: 24 }}>
      <Row gap={12}>
        <Avatar
          name={profile.name ?? "Splinzu"}
          text={profileInitials(profile)}
          photo={photo}
          size={64}
        />
        <View style={{ flex: 1 }}>
          <T font="display" weight="600" size={16} numberOfLines={1}>
            {profile.name ?? profile.handle ?? "Splinzu member"}
          </T>
          {profile.handle && (
            <T color="mutedForeground" numberOfLines={1}>
              {profile.handle}
            </T>
          )}
          <T color="mutedForeground" numberOfLines={1}>
            {profile.email ?? "Email unavailable"}
          </T>
        </View>
        {profile.handle && <ShareProfileButton handle={profile.handle} />}
      </Row>
      {!profile.handle && (
        <T size={12} color="mutedForeground">
          Claim an @handle below to share it.
        </T>
      )}
      {unverifiedEmail && <VerifyEmail email={unverifiedEmail} />}
      <Row style={{ borderTopWidth: 1, borderTopColor: c.containerHigh, paddingTop: 8 }}>
        <Button
          grow
          tiny
          icon={Camera}
          label={update.isPending ? "Saving…" : "Edit photo"}
          disabled={update.isPending}
          onPress={() => void editPhoto()}
        />
        {profile.avatar && (
          <Button
            grow
            tiny
            kind="danger"
            icon={Trash2}
            label="Delete photo"
            disabled={update.isPending}
            onPress={() => {
              setPickError("");
              update.mutate({ avatar: null });
            }}
          />
        )}
      </Row>
      <ErrorText>{pickError || update.error?.message}</ErrorText>
      <T size={12} color="mutedForeground">
        People in your groups and anyone who looks up your @handle can see your photo.
      </T>
    </Card>
  );
}

/** Password sign-ups start unverified, and inviting friends by email needs a verified address. */
function VerifyEmail({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  if (state === "sent") return <StatusText>Check your inbox for the link.</StatusText>;
  async function send() {
    setState("sending");
    setError("");
    const result = await authClient
      // The link opens the website; coming back to the app refreshes this card.
      .sendVerificationEmail({ email, callbackURL: `${WEB_ORIGIN}/profile` })
      .catch(offlineAuthError);
    setState(result.error ? "idle" : "sent");
    if (result.error) setError("Could not send the link. Try again.");
  }
  return (
    <View style={{ gap: 6 }}>
      <T color="mutedForeground">Email not verified.</T>
      <Button
        small
        label="Send verification link"
        busy={state === "sending"}
        onPress={() => void send()}
      />
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

const deviceIcon = (userAgent?: string | null) =>
  /iPad|Tablet/.test(userAgent ?? "")
    ? Tablet
    : /iPhone|Android.*Mobile|Mobile Safari/.test(userAgent ?? "")
      ? Smartphone
      : Laptop;

function failWith(error: { message?: string; status?: number }, fallback: string): never {
  reportUnauthorized(error.status);
  throw new Error(error.message ?? fallback);
}

/** Every signed-in device, with sign-out per device or for all others. */
function ActiveSessions({ currentToken }: { currentToken: string }) {
  const c = useColors();
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const result = await authClient.listSessions().catch(offlineAuthError);
      if (result.error) return failWith(result.error, "Couldn't load sessions");
      return result.data;
    },
  });
  const revoke = useMutation({
    mutationFn: async (token: string | null) => {
      const result = await (
        token ? authClient.revokeSession({ token }) : authClient.revokeOtherSessions()
      ).catch(offlineAuthError);
      if (result.error) failWith(result.error, "Couldn't sign out");
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const list = [...(sessions.data ?? [])].sort(
    (a, b) =>
      Number(b.token === currentToken) - Number(a.token === currentToken) ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  return (
    <Section
      title="Active sessions"
      gap={12}
      action={
        list.length > 1 && (
          <TextLink
            color="destructive"
            label="Sign out others"
            accessibilityLabel="Sign out all other devices"
            disabled={revoke.isPending}
            onPress={() => revoke.mutate(null)}
          />
        )
      }
    >
      <Card>
        {sessions.isPending && <T color="mutedForeground">Loading…</T>}
        <ErrorText>{sessions.error?.message}</ErrorText>
        {list.map((item, i) => {
          const current = item.token === currentToken;
          const Icon = deviceIcon(item.userAgent);
          const device = describeUserAgent(item.userAgent);
          return (
            <Row
              key={item.id}
              style={i > 0 && { borderTopWidth: 1, borderTopColor: c.containerHigh, paddingTop: 8 }}
            >
              <Icon size={20} color={current ? c.primary : c.mutedForeground} />
              <View style={{ flex: 1 }}>
                <T weight="600">{device}</T>
                <T color="mutedForeground">
                  {current
                    ? "Active now"
                    : `Last active ${new Date(item.updatedAt).toLocaleDateString()}`}
                </T>
              </View>
              {current ? (
                <Pill label="Current" />
              ) : (
                <Button
                  tiny
                  kind="danger"
                  label="Sign out"
                  accessibilityLabel={`Sign out ${device}`}
                  style={{ paddingHorizontal: 8 }}
                  disabled={revoke.isPending}
                  onPress={() => revoke.mutate(item.token)}
                />
              )}
            </Row>
          );
        })}
        <ErrorText>{revoke.error?.message}</ErrorText>
      </Card>
    </Section>
  );
}

function Preferences({ profile }: { profile: ProfileResponse }) {
  const c = useColors();
  const theme = themeStore.use();
  const update = useUpdateProfile();
  // Shows the new choice while it saves; a failed save falls back to what the server has.
  const emails =
    (update.isPending ? update.variables.emailNotifications : profile.emailNotifications) ?? true;
  return (
    <Card>
      <T font="display" weight="600" size={16}>
        Appearance
      </T>
      <Chips even label="Appearance" value={theme} options={THEME_OPTIONS} onChange={setTheme} />
      <Row between>
        <View style={{ flex: 1 }}>
          <T font="display" weight="600" size={16}>
            Email notifications
          </T>
          <T color="mutedForeground">Friend requests, groups, and bills</T>
        </View>
        <Switch
          accessibilityLabel="Email notifications"
          value={emails}
          disabled={update.isPending}
          onValueChange={(emailNotifications) => update.mutate({ emailNotifications })}
          trackColor={{ true: c.primary, false: c.input }}
          thumbColor="#ffffff"
        />
      </Row>
      <ErrorText>{update.error?.message}</ErrorText>
    </Card>
  );
}

function ProfileForm({ profile }: { profile: ProfileResponse }) {
  const update = useUpdateProfile();
  // null until edited, so a refresh never wipes what is being typed.
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<SupportedCurrencyCode | null>(null);
  const [problem, setProblem] = useState("");
  const handle = typed ?? profile.handle ?? "";
  const defaultCurrency = picked ?? profile.defaultCurrency;
  const edited = () => {
    setProblem("");
    update.reset();
  };
  function save() {
    edited();
    if (profile.handle && !handle.trim())
      return setProblem("Your @handle can't be empty. Friends find you by it.");
    const parsed = updateProfileSchema.safeParse({
      // The API adds the "@".
      handle: handle.trim() || null,
      defaultCurrency,
    });
    if (!parsed.success)
      return setProblem(
        "Handle must be 2–30 letters, numbers, or underscores (optionally starting with @).",
      );
    update.mutate(parsed.data, {
      onSuccess: (updated) => {
        setCurrency(updated.defaultCurrency);
        setTyped(null);
        setPicked(null);
      },
    });
  }
  return (
    <Card>
      <Field
        label="@handle"
        placeholder="@alex"
        value={handle}
        onChangeText={(text) => {
          edited();
          setTyped(text);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={31}
      />
      <Row>
        <Select
          label="Default currency"
          value={defaultCurrency}
          options={currencyOptions}
          onChange={(code) => {
            edited();
            setPicked(code);
          }}
        />
      </Row>
      <Button
        kind="primary"
        label={update.isPending ? "Saving…" : "Save profile"}
        busy={update.isPending}
        onPress={save}
      />
      <ErrorText>{problem || update.error?.message}</ErrorText>
      <StatusText>{update.isSuccess && "Profile saved"}</StatusText>
    </Card>
  );
}

function SignOutButton({ userId }: { userId: string }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  async function signOut() {
    const drafts = storedKeys(draftPrefix(userId));
    if (
      drafts.length > 0 &&
      !(await confirm(
        "Sign out?",
        "You have an unsaved bill on this phone. Signing out deletes it.",
        "Sign out",
        true,
      ))
    )
      return;
    setFailure("");
    setBusy(true);
    const { error } = await authClient
      .signOut()
      .catch(offlineAuthError)
      .finally(() => setBusy(false));
    if (error) return setFailure(`You're still signed in. ${error.message ?? "Try again."}`);
    drafts.forEach(removeStored);
    // The app root clears this too, but only once its session check gets through.
    client.clear();
    clearStoredCurrency();
  }
  return (
    <>
      <Button
        kind="danger"
        icon={LogOut}
        label="Sign out"
        busy={busy}
        onPress={() => void signOut()}
      />
      <ErrorText>{failure}</ErrorText>
    </>
  );
}
