// @vitest-environment jsdom
// Saving a bill on the phone: the real form and API code, with plain web controls and a fake server.
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => new Map<string, string>());
const recovered = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []));

vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Platform: { OS: "android" }, Pressable: View, TextInput: () => null, View };
});
vi.mock("../src/theme", () => ({
  fonts: { display: {}, mono: {} },
  tint: () => "",
  useColors: () => ({}),
}));
vi.mock("lucide-react-native", () => {
  const Icon = () => null;
  return { Trash2: Icon, UserRoundPlus: Icon, X: Icon };
});
vi.mock("expo-file-system", () => ({ File: class {} }));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({}),
  usePreventRemove: () => () => {},
  useRouter: () => ({}),
}));
vi.mock("../src/lib/storage", () => ({
  readStored: (key: string) => JSON.parse(stored.get(key) ?? "null"),
  writeStored: (key: string, value: unknown) => stored.set(key, JSON.stringify(value)),
  removeStored: (key: string) => stored.delete(key),
}));
vi.mock("../src/lib/image", () => ({
  photoDataUrl: async () => "data:image/jpeg;base64,AAAA",
  photoExists: () => true,
  recoverPhotos: () => recovered(),
}));
vi.mock("../src/lib/auth-client", () => ({ useUser: () => ({ id: "u1", name: "Maya" }) }));
vi.mock("../src/hooks/use-self-aliases", () => ({
  useSelfAliases: () => ({ creatorName: "Maya", isSelf: (name: string) => name === "Maya" }),
}));
vi.mock("../src/hooks/use-currency", () => ({
  currencyOptions: [],
  isSupportedCurrency: (code?: string) => code === "USD",
  useCurrency: () => ({ currency: "USD", format: String }),
}));
vi.mock("../src/components/header", () => ({ PageHeader: () => null }));
vi.mock("../src/components/share", () => ({ ShareBillButton: () => <p>Saved</p> }));
vi.mock("../src/components/states", () => ({ Loading: () => null }));
vi.mock("../src/components/bill-photos", () => ({
  BillPhotoPicker: (props: { onAdded: (update: (photos: string[]) => string[]) => void }) => (
    <button onClick={() => props.onAdded((photos) => [...photos, "file:///receipt.jpg"])}>
      Add photo
    </button>
  ),
}));
vi.mock("../src/components/ui", () => {
  const Box = ({ children, footer }: { children?: ReactNode; footer?: ReactNode }) => (
    <div>
      {children}
      {footer}
    </div>
  );
  const TextInput = (props: {
    label?: string;
    accessibilityLabel?: string;
    value: string;
    onChangeText: (text: string) => void;
  }) => (
    <input
      aria-label={props.label ?? props.accessibilityLabel}
      value={props.value}
      onChange={(event) => props.onChangeText(event.target.value)}
    />
  );
  return {
    ...Object.fromEntries(
      ["Amount", "Card", "ErrorText", "Label", "Row", "Screen", "StatusText", "T", "Title"].map(
        (name) => [name, Box],
      ),
    ),
    ...Object.fromEntries(
      ["Avatar", "Chips", "IconButton", "Pill", "Select"].map((n) => [n, () => null]),
    ),
    Button: (props: { label: string; disabled?: boolean; onPress: () => void }) => (
      <button disabled={props.disabled} onClick={props.onPress}>
        {props.label}
      </button>
    ),
    Field: TextInput,
    Input: TextInput,
    confirm: async () => true,
  };
});

import SplitRoute from "../src/app/split";
import { queryClient } from "../src/lib/api";

type Sent = { method: string; path: string; requestId?: string };
let sent: Sent[];
/** Answers each save in turn: a status, or 0 for a connection lost before the reply. */
let replies: number[];

beforeEach(() => {
  sent = [];
  replies = [];
  stored.clear();
  queryClient.clear();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    if (method === "GET") return Response.json([]);
    const { requestId } = JSON.parse(String(init.body)) as { requestId?: string };
    sent.push({ method, path, requestId });
    const status = replies.shift() ?? 200;
    if (status === 0) throw new TypeError("Network request failed");
    return Response.json(status < 400 ? { id: "bill-1" } : { error: "Failed" }, { status });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <SplitRoute />
    </QueryClientProvider>,
  );
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fillIn = (title: string) => {
  type("Description", title);
  type("Amount", "20");
};
const save = async (count: number) => {
  fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(sent).toHaveLength(count));
  await screen.findByRole("button", { name: "Save bill" });
};

it("saves again with the same id after a lost reply, and the next bill with a new one", async () => {
  replies = [0, 200];
  open();
  fillIn("Dinner");
  await save(1);
  expect(screen.getByText(/Couldn't reach Splinzu/)).toBeTruthy();
  await save(2);
  await screen.findByText("Saved");
  fillIn("Taxi");
  await save(3);
  const [first, second, next] = sent.map((request) => request.requestId);
  expect(first).toBeTruthy();
  expect(second).toBe(first);
  expect(next).not.toBe(first);
});

it("keeps that id when the app is closed after a lost reply", async () => {
  replies = [0, 200];
  const { unmount } = open();
  fillIn("Dinner");
  await save(1);
  unmount();
  open();
  expect(screen.getByText(/Your last save got no reply/)).toBeTruthy();
  await save(2);
  expect(sent[1]).toEqual(sent[0]);
  await waitFor(() => expect(stored.size).toBe(0));
});

/** Presses Save and leaves while it is still sending. Returns the function that lets the reply in. */
const saveAndLeave = async () => {
  let reply!: () => void;
  const answered = new Promise<void>((resolve) => (reply = resolve));
  const answer = fetch;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const response = await answer(url, init);
    if (init.method === "POST") await answered;
    return response;
  });
  const { unmount } = open();
  fillIn("Dinner");
  fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  unmount();
  expect(stored.size).toBe(1);
  return reply;
};

it("starts empty after a bill was saved while the page was closed", async () => {
  const reply = await saveAndLeave();
  reply();
  await waitFor(() => expect(stored.size).toBe(0));
  open();
  fillIn("Taxi");
  await save(2);
  expect(sent[1]!.requestId).not.toBe(sent[0]!.requestId);
});

it("keeps what was typed since when that save finishes", async () => {
  const reply = await saveAndLeave();
  open();
  expect(screen.getByText(/For a different bill, discard this one first/)).toBeTruthy();
  type("Amount", "35");
  reply();
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect([...stored.values()].map((draft) => JSON.parse(draft).amount)).toEqual(["35"]);
});

it("updates the saved bill when only its photo failed", async () => {
  replies = [200, 500];
  open();
  fillIn("Dinner");
  fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
  await save(2);
  expect(screen.getByText(/Bill saved, but a photo didn't upload/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(sent.length).toBeGreaterThan(2));
  expect(sent.map(({ method, path }) => `${method} ${path}`).slice(0, 3)).toEqual([
    "POST /api/bills",
    "POST /api/bills/bill-1/photos/upload",
    "PUT /api/bills/bill-1",
  ]);
});

it("adds the bill again when it was deleted elsewhere after its photo failed", async () => {
  replies = [200, 500, 404];
  open();
  fillIn("Dinner");
  fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
  await save(2);
  fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(sent.length).toBeGreaterThan(3));
  expect(sent.map(({ method, path }) => `${method} ${path}`).slice(2, 4)).toEqual([
    "PUT /api/bills/bill-1",
    "POST /api/bills",
  ]);
});

it("says so when a photo taken before Android closed the app can't be added", async () => {
  recovered.mockRejectedValueOnce(new Error("Could not decode image"));
  open();
  expect(await screen.findByText(/Your last photo couldn't be added/)).toBeTruthy();
});

it("gives up on a photo upload that never finishes, and keeps the saved bill", async () => {
  const realSetTimeout = setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) =>
    realSetTimeout(run, ms === 90_000 ? 0 : ms),
  );
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://storage.example"))
      return new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
      });
    if (url.endsWith("/photos/upload"))
      return Response.json({
        photoId: "p1",
        upload: { url: "https://storage.example/upload", fields: {} },
      });
    return Response.json(init.method === "POST" ? { id: "bill-1" } : []);
  });
  open();
  fillIn("Dinner");
  fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
  fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
  expect(await screen.findByText(/a photo didn't upload: Couldn't reach Splinzu/)).toBeTruthy();
});
