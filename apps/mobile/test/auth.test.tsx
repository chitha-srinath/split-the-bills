// @vitest-environment jsdom
// Logging in and signing up on the phone: the real screens and login client, with a fake server.
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => new Map<string, unknown>());
const server = vi.hoisted(() => ({
  fetch: async (_url: string | URL, _init?: RequestInit): Promise<Response> => Response.error(),
}));
// The login client keeps the fetch it finds when it loads, so the fake one must be there first.
vi.hoisted(() => {
  globalThis.fetch = (url, init) => server.fetch(url as string | URL, init);
});

vi.mock("react-native", async () => (await import("./web-ui")).reactNative);
vi.mock("../src/components/ui", async () => (await import("./web-ui")).ui);
vi.mock("../src/theme", () => ({ tint: () => "", useColors: () => ({}) }));
vi.mock("lucide-react-native", async () => {
  const { NoIcon: Icon } = await import("./web-ui");
  return {
    ArrowRight: Icon,
    CircleUserRound: Icon,
    Eye: Icon,
    EyeOff: Icon,
    MailDot: Icon,
    MailOpen: Icon,
  };
});
// Metro loads the picture; Node can't.
vi.mock("../assets/auth-stickers.webp", () => ({ default: 1 }));
vi.mock("expo-file-system", () => ({ File: class {} }));
vi.mock("expo-router", () => ({ useRouter: () => ({}) }));
vi.mock("../src/lib/storage", () => ({
  readStored: (key: string) => stored.get(key) ?? null,
  writeStored: (key: string, value: unknown) => stored.set(key, value),
  removeStored: (key: string) => stored.delete(key),
}));
vi.mock("../src/lib/image", () => ({ photoDataUrl: async () => "" }));
vi.mock("../src/lib/google", () => ({ signInWithGoogle: async () => "" }));
vi.mock("../src/hooks/use-currency", () => ({ useCurrency: () => ({ currency: "INR" }) }));
vi.mock("../src/components/header", () => ({ Brand: () => null, ThemeButton: () => null }));
vi.mock("../src/components/auth-card", () => ({
  AuthCard: (props: { description: ReactNode; footer: ReactNode; children: ReactNode }) => (
    <div>
      {props.description}
      {props.children}
      {props.footer}
    </div>
  ),
}));

import AuthPage from "../src/app/auth";
import SignInCodePage from "../src/app/sign-in-code";
import { queryClient } from "../src/lib/api";
import { authSetup } from "../src/lib/auth-client";

let sent: { path: string; body: Record<string, unknown> }[];
/** Answers each request in turn: [status, error], or null for a lost connection. */
let replies: ([status: number, error?: object] | null)[];

beforeEach(() => {
  sent = [];
  replies = [];
  stored.clear();
  authSetup.set(false);
  server.fetch = async (url, init) => {
    if ((init?.method ?? "GET") === "GET") return Response.json(null);
    sent.push({
      path: new URL(url).pathname,
      body: JSON.parse(String(init!.body)) as Record<string, unknown>,
    });
    const reply = replies.length ? replies.shift()! : ([200] as [number]);
    if (reply === null) throw new TypeError("Network request failed");
    return Response.json(reply[1] ?? {}, { status: reply[0] });
  };
});
afterEach(cleanup);

const open = (page: ReactNode) =>
  render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fillSignUp = () => {
  press("Create account");
  type("Claim your @handle", "@maya");
  type("Name", " Maya ");
  type("Email", "maya@example.com");
  type("Password", "long-password");
  type("Confirm password", "long-password");
};

it("logs in with an email or @handle", async () => {
  open(<AuthPage />);
  type("Email or @handle", " @maya ");
  type("Password", "long-password");
  press("Log in");
  await screen.findByRole("button", { name: "Log in" });
  expect(sent).toMatchObject([
    { path: "/api/auth/sign-in/email", body: { email: "@maya", password: "long-password" } },
  ]);
});

it("checks the fields before sending anything", () => {
  open(<AuthPage />);
  press("Log in");
  expect(screen.getByText("Enter your email or @handle.")).toBeTruthy();
  type("Email or @handle", "maya@example.com");
  type("Password", "short");
  press("Log in");
  expect(screen.getByText("Password must be at least 8 characters.")).toBeTruthy();
  fillSignUp();
  type("Confirm password", "another-password");
  press("Start splitting");
  expect(screen.getByText("The passwords don't match.")).toBeTruthy();
  expect(sent).toEqual([]);
});

it("says why a login failed, and can try again", async () => {
  replies = [[401, { message: "Invalid email or password" }], null];
  open(<AuthPage />);
  type("Email or @handle", "maya@example.com");
  type("Password", "long-password");
  press("Log in");
  expect(await screen.findByText("Invalid email or password")).toBeTruthy();
  press("Log in");
  expect(await screen.findByText(/Couldn't reach Splinzu/)).toBeTruthy();
});

it("creates the account, then saves its handle and currency", async () => {
  open(<AuthPage />);
  fillSignUp();
  press("Start splitting");
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent).toMatchObject([
    { path: "/api/auth/sign-up/email", body: { name: "Maya", email: "maya@example.com" } },
    { path: "/api/profile", body: { handle: "@maya", defaultCurrency: "INR" } },
  ]);
  await waitFor(() => expect(authSetup.get()).toBe(false));
});

it("asks only for another handle when the first is taken", async () => {
  replies = [[200], [409, { error: "That handle is taken." }]];
  open(<AuthPage />);
  fillSignUp();
  press("Start splitting");
  expect(await screen.findByText("That handle is taken.")).toBeTruthy();
  // Still open, though the new session already exists.
  expect(authSetup.get()).toBe(true);
  expect(screen.queryByLabelText("Password")).toBeNull();
  type("Claim your @handle", "@maya2");
  press("Retry profile setup");
  await waitFor(() => expect(authSetup.get()).toBe(false));
  expect(sent.map(({ path }) => path)).toEqual([
    "/api/auth/sign-up/email",
    "/api/profile",
    "/api/profile",
  ]);
  expect(sent[2]!.body).toMatchObject({ handle: "@maya2" });
});

it("keeps the sign-up form when the account wasn't created", async () => {
  replies = [[422, { message: "User already exists" }]];
  open(<AuthPage />);
  fillSignUp();
  press("Start splitting");
  expect(await screen.findByText("User already exists")).toBeTruthy();
  expect(authSetup.get()).toBe(false);
  expect(screen.getByLabelText("Password")).toBeTruthy();
  expect(sent).toHaveLength(1);
});

it("logs in with an emailed code, also after the app was closed in between", async () => {
  replies = [[200], [400, { code: "INVALID_OTP", message: "Invalid OTP" }], [200]];
  const { unmount } = open(<SignInCodePage />);
  type("Email address", "maya@example.com");
  press("Send code");
  await waitFor(() => expect(stored.size).toBe(1));
  unmount();
  open(<SignInCodePage />);
  const code = "6-digit verification code";
  type(code, "12 34");
  press("Verify & sign in");
  expect(screen.getByText("Enter the 6-digit code.")).toBeTruthy();
  type(code, "111111");
  press("Verify & sign in");
  expect(await screen.findByText(/That code didn't work. Check it/)).toBeTruthy();
  type(code, "123456");
  press("Verify & sign in");
  await waitFor(() => expect(stored.size).toBe(0));
  expect(sent).toMatchObject([
    {
      path: "/api/auth/email-otp/send-verification-otp",
      body: { email: "maya@example.com", type: "sign-in" },
    },
    { path: "/api/auth/sign-in/email-otp", body: { email: "maya@example.com", otp: "111111" } },
    { path: "/api/auth/sign-in/email-otp", body: { email: "maya@example.com", otp: "123456" } },
  ]);
});
