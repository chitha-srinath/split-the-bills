// @vitest-environment jsdom
// Settling up from the phone's home page: the real page and API code, with a fake server.
import type { Bill } from "@bill-splitter/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn<(title: string, body: string) => Promise<boolean>>());

vi.mock("react-native", async () => (await import("./web-ui")).reactNative);
vi.mock("../src/components/ui", async () => ({ ...(await import("./web-ui")).ui, confirm }));
vi.mock("../src/theme", () => ({ useColors: () => ({}) }));
vi.mock("lucide-react-native", async () => {
  const { NoIcon: Icon } = await import("./web-ui");
  return { ArrowRight: Icon, Plus: Icon, UserPlus: Icon, Users: Icon };
});
vi.mock("expo-file-system", () => ({ File: class {} }));
vi.mock("expo-router", () => ({ useRouter: () => ({}) }));
vi.mock("../src/lib/image", () => ({ photoDataUrl: async () => "" }));
vi.mock("../src/lib/auth-client", () => ({ useUser: () => ({ id: "u1", name: "Maya" }) }));
vi.mock("../src/hooks/use-self-aliases", () => ({
  useSelfAliases: () => ({ selfAliases: ["Maya"] }),
}));
vi.mock("../src/hooks/use-currency", () => ({
  currencyOptions: [],
  setCurrency: () => {},
  useCurrency: () => ({
    currency: "INR",
    format: (amount: number, code = "INR") => `${code} ${amount}`,
  }),
}));
vi.mock("../src/components/bits", () => ({ ApproxNote: () => null, GroupCard: () => null }));
vi.mock("../src/components/friends", () => ({ AddFriendButton: () => null }));
vi.mock("../src/components/states", () => ({
  EmptyState: () => null,
  ErrorState: () => null,
  Loading: () => null,
}));

import HomePage from "../src/app/(tabs)/index";
import { queryClient } from "../src/lib/api";
import { toast } from "../src/lib/toast";

let bill: Bill;
let sent: unknown[];
/** Statuses for the next settles; 0 loses the connection. */
let replies: number[];
let reads: number;

beforeEach(() => {
  bill = {
    id: "bill-1",
    title: "Dinner",
    totalAmount: 40,
    currency: "USD",
    participants: ["Maya", "Ravi"],
    paidBy: "Maya",
    splitMode: "equal",
    splits: [
      { participant: "Maya", amount: 20, settled: false },
      { participant: "Ravi", amount: 20, settled: false },
    ],
    group: null,
    shareToken: null,
    createdAt: "2026-12-01T12:00:00.000Z",
  };
  sent = [];
  replies = [];
  reads = 0;
  queryClient.clear();
  toast.set(null);
  confirm.mockReset().mockResolvedValue(true);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if ((init.method ?? "GET") === "GET") {
      if (path === "/api/bills") reads++;
      return Response.json(path === "/api/bills" ? { bills: [bill] } : []);
    }
    const body = JSON.parse(String(init.body)) as { participant: string; settled: boolean };
    sent.push({ path, ...body });
    const status = replies.shift() ?? 200;
    if (status === 0) throw new TypeError("Network request failed");
    if (status >= 400) return Response.json({ error: "This bill changed." }, { status });
    bill = {
      ...bill,
      splits: bill.splits!.map((split) =>
        split.participant === body.participant ? { ...split, settled: body.settled } : split,
      ),
    };
    return Response.json(bill);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settleButton = () => screen.findByRole("button", { name: "Settle Dinner for Ravi" });
const open = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>,
  );
  fireEvent.click(await settleButton());
};
const pressToast = (label: string) => {
  const action = toast.get()?.action;
  expect(action?.label).toBe(label);
  act(() => action!.onClick());
};
const request = (settled: boolean) => ({
  path: "/api/bills/bill-1/settle",
  participant: "Ravi",
  amount: 20,
  currency: "USD",
  paidBy: "Maya",
  settled,
});

it("marks a share as paid in the bill's own currency, and Undo reopens it", async () => {
  await open();
  expect(await screen.findByText("Nothing open. Nice work.")).toBeTruthy();
  expect(confirm.mock.calls[0]![1]).toBe(`Mark Ravi's USD 20 for "Dinner" as paid?`);
  await waitFor(() => expect(toast.get()?.message).toBe("Marked as paid"));
  pressToast("Undo");
  await settleButton();
  expect(sent).toEqual([request(true), request(false)]);
});

it("sends nothing when the question is answered with no", async () => {
  confirm.mockResolvedValue(false);
  await open();
  await act(async () => {});
  expect(confirm).toHaveBeenCalledOnce();
  expect(sent).toEqual([]);
});

it("offers to retry after a lost connection", async () => {
  replies = [0, 200];
  await open();
  await waitFor(() => expect(toast.get()).toMatchObject({ failed: true }));
  expect(toast.get()!.message).toMatch(/Could not settle this bill/);
  pressToast("Retry");
  expect(await screen.findByText("Nothing open. Nice work.")).toBeTruthy();
  expect(sent).toEqual([request(true), request(true)]);
});

it("reloads the bill, with no retry, when it was changed elsewhere", async () => {
  replies = [409];
  await open();
  await waitFor(() =>
    expect(toast.get()).toMatchObject({ message: "This bill changed.", failed: true }),
  );
  expect(toast.get()!.action).toBeUndefined();
  await waitFor(() => expect(reads).toBe(2));
});

it("shows no settle button to someone who can't change the bill", async () => {
  bill.createdBy = "someone-else";
  render(
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>,
  );
  await screen.findByText("Dinner");
  expect(screen.queryByRole("button", { name: /^Settle Dinner/ })).toBeNull();
});
