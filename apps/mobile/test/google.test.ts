// Google sign-in on the phone: what the user is told for each way it can end.
import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  installed: true,
  pick: vi.fn<() => Promise<unknown>>(),
  social: vi.fn<(input: unknown) => Promise<{ error: unknown }>>(),
}));

vi.mock("react-native", () => ({
  TurboModuleRegistry: { get: () => (fake.installed ? {} : null) },
}));
vi.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: () => {},
    hasPlayServices: async () => true,
    signOut: async () => null,
    signIn: fake.pick,
  },
  isErrorWithCode: (error: object) => "code" in error,
  isSuccessResponse: (response: { type: string }) => response.type === "success",
  statusCodes: {
    SIGN_IN_CANCELLED: "cancelled",
    PLAY_SERVICES_NOT_AVAILABLE: "no-play",
  },
}));
vi.mock("../src/lib/config", () => ({ GOOGLE_WEB_CLIENT_ID: "client" }));
vi.mock("../src/lib/auth-client", () => ({
  authClient: { signIn: { social: fake.social } },
  offlineAuthError: () => ({ error: { code: "OFFLINE", message: "You're offline." } }),
}));

import { signInWithGoogle } from "../src/lib/google";

const failed = (code: string, message = "") => Object.assign(new Error(message), { code });

beforeEach(() => {
  fake.installed = true;
  fake.pick.mockReset().mockResolvedValue({ type: "success", data: { idToken: "token-1" } });
  fake.social.mockReset().mockResolvedValue({ error: null });
});

it("signs in with the token Google gave", async () => {
  expect(await signInWithGoogle()).toBe("");
  expect(fake.social).toHaveBeenCalledWith({ provider: "google", idToken: { token: "token-1" } });
});

it("says nothing when the user closes the picker, and doesn't sign in", async () => {
  fake.pick.mockResolvedValueOnce({ type: "cancelled", data: null });
  expect(await signInWithGoogle()).toBe("");
  fake.pick.mockRejectedValueOnce(failed("cancelled"));
  expect(await signInWithGoogle()).toBe("");
  expect(fake.social).not.toHaveBeenCalled();
});

it("explains why Google itself refused", async () => {
  fake.pick.mockRejectedValueOnce(failed("no-play"));
  expect(await signInWithGoogle()).toMatch(/Google Play services/);
  fake.pick.mockRejectedValueOnce(failed("10", "DEVELOPER_ERROR"));
  expect(await signInWithGoogle()).toMatch(/isn't set up/);
  fake.pick.mockResolvedValueOnce({ type: "success", data: { idToken: null } });
  expect(await signInWithGoogle()).toMatch(/didn't work/);
  fake.installed = false;
  expect(await signInWithGoogle()).toMatch(/not in Expo Go/);
  expect(fake.social).not.toHaveBeenCalled();
});

it("explains why Splinzu refused", async () => {
  fake.social.mockResolvedValueOnce({ error: { code: "ACCOUNT_NOT_LINKED", message: "x" } });
  expect(await signInWithGoogle()).toMatch(/already has a password/);
  fake.social.mockRejectedValueOnce(new TypeError("Network request failed"));
  expect(await signInWithGoogle()).toBe("You're offline.");
});
