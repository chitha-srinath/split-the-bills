import { TurboModuleRegistry } from "react-native";
import { GOOGLE_WEB_CLIENT_ID } from "./config";
import { authClient, offlineAuthError } from "./auth-client";

/**
 * Google's own account picker. It gives an id token, which the API checks, so the session never
 * travels through a link. Returns what went wrong, or "" (signed in, or cancelled by the user).
 */
export async function signInWithGoogle(): Promise<string> {
  // Expo Go doesn't contain this native module, and loading the library without it crashes.
  if (!TurboModuleRegistry.get("RNGoogleSignin"))
    return "Google sign-in only works in the installed Splinzu app, not in Expo Go.";
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } =
    await import("@react-native-google-signin/google-signin");
  let token: string | null;
  try {
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
    await GoogleSignin.hasPlayServices();
    // Forget the last account, so the picker always shows (the website asks every time too).
    await GoogleSignin.signOut();
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return "";
    token = response.data.idToken;
  } catch (error) {
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) return "";
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE)
        return "This phone needs Google Play services for Google sign-in.";
      // DEVELOPER_ERROR: no OAuth client in Google Cloud matches this app's package and key.
      if (error.code === "10" || /DEVELOPER_ERROR/.test(error.message))
        return "Google sign-in isn't set up for this app yet. Use your password or an email code.";
    }
    return "Google sign-in didn't work. Please try again.";
  }
  if (!token) return "Google sign-in didn't work. Please try again.";
  const result = await authClient.signIn
    .social({ provider: "google", idToken: { token } })
    .catch(offlineAuthError);
  if (!result.error) return "";
  if (/not.?linked/i.test(`${result.error.code} ${result.error.message}`))
    return "This email already has a password. Log in with it, then confirm your email in Profile to use Google.";
  return result.error.message ?? "Google sign-in didn't work. Please try again.";
}
