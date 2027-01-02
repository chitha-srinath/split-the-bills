// @vitest-environment jsdom
// Signing out on a shared phone: nothing of this account may be left for the next person.
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => new Map<string, string>());
const fake = vi.hoisted(() => ({
  signOut: vi.fn<() => Promise<{ error: { message: string } | null }>>(),
  confirm: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" }, Switch: () => null }));
vi.mock("expo-constants", () => ({ default: {} }));
vi.mock("expo-file-system", () => ({ File: class {} }));
vi.mock("lucide-react-native", () => {
  const Icon = () => null;
  return {
    Camera: Icon,
    Laptop: Icon,
    LogOut: Icon,
    Smartphone: Icon,
    Tablet: Icon,
    Trash2: Icon,
  };
});
vi.mock("../src/theme", () => ({ THEME_OPTIONS: [], useColors: () => ({}) }));
vi.mock("../src/lib/image", () => ({ photoDataUrl: async () => "", pickAvatar: async () => null }));
vi.mock("../src/lib/storage", () => ({
  readStored: (key: string) => JSON.parse(stored.get(key) ?? "null"),
  writeStored: (key: string, value: unknown) => stored.set(key, JSON.stringify(value)),
  removeStored: (key: string) => stored.delete(key),
  storedKeys: (prefix: string) => [...stored.keys()].filter((key) => key.startsWith(prefix)),
}));
vi.mock("../src/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u1" }, session: {} } }),
    signOut: fake.signOut,
  },
  offlineAuthError: () => ({ error: { message: "You're offline." } }),
}));
vi.mock("../src/components/share", () => ({}));
vi.mock("../src/components/states", () => ({ ErrorState: () => null, Loading: () => null }));
vi.mock("../src/components/ui", () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: (props: { label: string; onPress: () => void }) => (
      <button onClick={props.onPress}>{props.label}</button>
    ),
    confirm: fake.confirm,
    ErrorText: Box,
    Screen: Box,
  };
});

import ProfilePage from "../src/app/(tabs)/profile";
import { setCurrency } from "../src/hooks/use-currency";
import { queryClient } from "../src/lib/api";
import { draftKey } from "../src/lib/draft";
import { showToast, toast } from "../src/lib/toast";

const bills = ["bills", "u1"];

beforeEach(() => {
  stored.clear();
  stored.set(draftKey("u1"), "{}");
  stored.set(draftKey("u2"), "{}");
  setCurrency("EUR");
  queryClient.clear();
  queryClient.setQueryData(bills, [{ id: "bill-1" }]);
  showToast("Marked as paid", { label: "Undo", onClick: () => {} });
  fake.signOut.mockReset().mockResolvedValue({ error: null });
  fake.confirm.mockReset().mockResolvedValue(true);
  // The profile can't load; signing out must still be possible.
  vi.stubGlobal("fetch", async () => Response.json({ error: "Failed" }, { status: 500 }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const signOut = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <ProfilePage />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
};

it("deletes this account's drafts, currency and loaded bills, and no one else's", async () => {
  await signOut();
  await waitFor(() => expect([...stored.keys()]).toEqual([draftKey("u2")]));
  expect(queryClient.getQueryData(bills)).toBeUndefined();
  // Its Undo would act on this account's bill.
  expect(toast.get()).toBeNull();
});

it("keeps everything when the user changes their mind", async () => {
  fake.confirm.mockResolvedValue(false);
  await signOut();
  await waitFor(() => expect(fake.confirm).toHaveBeenCalled());
  expect(fake.signOut).not.toHaveBeenCalled();
  expect(stored.has(draftKey("u1"))).toBe(true);
});

it("keeps everything when signing out failed, and says so", async () => {
  fake.signOut.mockRejectedValue(new TypeError("Network request failed"));
  await signOut();
  expect(await screen.findByText("You're still signed in. You're offline.")).toBeTruthy();
  expect(stored.has(draftKey("u1"))).toBe(true);
  expect(queryClient.getQueryData(bills)).toBeDefined();
});
