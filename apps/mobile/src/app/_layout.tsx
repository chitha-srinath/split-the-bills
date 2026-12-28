// One path per weight: the package root would put every weight in the APK.
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { PlusJakartaSans_800ExtraBold } from "@expo-google-fonts/plus-jakarta-sans/800ExtraBold";
import { RedHatMono_500Medium } from "@expo-google-fonts/red-hat-mono/500Medium";
import { RedHatMono_600SemiBold } from "@expo-google-fonts/red-hat-mono/600SemiBold";
import { Rubik_400Regular } from "@expo-google-fonts/rubik/400Regular";
import { Rubik_500Medium } from "@expo-google-fonts/rubik/500Medium";
import { Rubik_600SemiBold } from "@expo-google-fonts/rubik/600SemiBold";
import { focusManager, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { ErrorState, Loading, Toasts } from "../components/states";
import { Screen } from "../components/ui";
import { clearStoredCurrency, setDefaultCurrency } from "../hooks/use-currency";
import { profileQueryOptions, queryClient } from "../lib/api";
import { authClient, authSetup } from "../lib/auth-client";
import { setSignedOutHandler } from "../lib/http";
import { useColors, useIsDark } from "../theme";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, failed] = useFonts({
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    RedHatMono_500Medium,
    RedHatMono_600SemiBold,
    Rubik_400Regular,
    Rubik_500Medium,
    Rubik_600SemiBold,
  });
  const ready = loaded || failed !== null;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  );
}

function App() {
  const c = useColors();
  const dark = useIsDark();
  const { data: session, error, isPending, refetch } = authClient.useSession();
  const settingUp = authSetup.use();
  const profile = useQuery(profileQueryOptions(session?.user.id));
  const wasSignedIn = useRef(false);
  // Only the first check blocks the app: a later one must not wipe a half-filled form.
  const [checked, setChecked] = useState(false);
  // A failed check (offline, server error) doesn't mean signed out; only an empty session or a 401 does.
  const checkFailed = !session && !isPending && !!error && error.status !== 401;

  useEffect(() => void SystemUI.setBackgroundColorAsync(c.background), [c.background]);
  useEffect(() => {
    const recheck = () => void refetch();
    setSignedOutHandler(recheck);
    // In the background nothing polls; coming back refreshes what is on screen.
    const listener = AppState.addEventListener("change", (state) => {
      focusManager.setFocused(state === "active");
      if (state === "active") recheck();
    });
    return () => listener.remove();
  }, [refetch]);
  useEffect(() => {
    if (isPending) return;
    if (!checkFailed) setChecked(true);
    if (session) wasSignedIn.current = true;
    else if (!checkFailed && wasSignedIn.current) {
      // The next person to sign in on this phone must not see this account's data.
      wasSignedIn.current = false;
      queryClient.clear();
      clearStoredCurrency();
    }
  }, [checkFailed, isPending, session]);
  const defaultCurrency = profile.data?.defaultCurrency;
  useEffect(() => {
    if (!settingUp && defaultCurrency) setDefaultCurrency(defaultCurrency);
  }, [defaultCurrency, settingUp]);

  const signedIn = Boolean(session) && !settingUp;
  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      {!checked && !session ? (
        <Screen top>
          {checkFailed ? (
            <ErrorState title="Could not reach Splinzu" onRetry={() => void refetch()} />
          ) : (
            <Loading label="Opening Splinzu…" />
          )}
        </Screen>
      ) : (
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
        >
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="groups/index" />
            <Stack.Screen name="groups/new" />
            <Stack.Screen name="groups/[groupId]" />
            <Stack.Screen name="split" />
            <Stack.Screen name="notifications" />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="auth" />
            <Stack.Screen name="sign-in-code" />
            <Stack.Screen name="forgot-password" />
          </Stack.Protected>
        </Stack>
      )}
      <Toasts />
    </>
  );
}
