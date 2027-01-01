import type { Bill } from "@bill-splitter/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { Route } from "../routes/index";
import { toRequest } from "./fetch-call";

vi.mock("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-me", name: "Maya" } }, isPending: false }),
  },
  useAuthSetupPending: () => false,
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (config: object) => config,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => vi.fn(),
}));

it("draws the first 20 open bills, and the rest when asked", async () => {
  const bills = Array.from({ length: 23 }, (_, n) => ({
    id: `b${n}`,
    title: `Bill ${n}`,
    totalAmount: 100 + n,
    currency: "USD",
    paidBy: "Maya",
    participants: ["Maya", "Ravi"],
    splitMode: "equal",
    splits: [{ participant: "Ravi", amount: 100 + n, settled: false }],
    createdBy: "u-me",
    createdAt: "2026-12-01T00:00:00.000Z",
  })) as unknown as Bill[];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(toRequest(input, init).url).pathname;
    if (path === "/api/bills") return Response.json({ bills });
    if (path === "/api/groups") return Response.json([]);
    return Response.json({ handle: null, defaultCurrency: "USD" });
  });
  const Page = (Route as unknown as { component: ComponentType }).component;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
  const settle = { name: /^Settle Bill/ };
  expect(await screen.findAllByRole("button", settle)).toHaveLength(20);
  await userEvent.click(screen.getByRole("button", { name: "Show all 23" }));
  expect(screen.getAllByRole("button", settle)).toHaveLength(23);
  expect(screen.queryByRole("button", { name: /^Show all \d/ })).toBeNull();
});
