/**
 * ST-008 — share.test.tsx
 * Tests for the /share/$token route.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: (_path: string) => (routeConfig: { component: unknown }) => ({
      ...routeConfig,
    }),
    useParams: () => ({ token: "test-token-abc123" }),
    Link: ({
      children,
      ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
      to?: string;
      children?: React.ReactNode;
    }) => <a {...props}>{children}</a>,
  };
});

async function renderSharePage() {
  const mod = await import("../../routes/share.$token");
  const ShareComp = (mod.Route as unknown as { component: React.ComponentType }).component;
  render(<ShareComp />);
}

const mockBill = {
  id: "abc123",
  title: "Dinner at Nobu",
  totalAmount: 300,
  currency: "USD",
  paidBy: "Alice",
  splitMode: "equal",
  splits: [
    { participant: "Alice", amount: 100, settled: false },
    { participant: "Bob", amount: 100, settled: true },
    { participant: "Charlie", amount: 100, settled: false },
  ],
  participants: ["Alice", "Bob", "Charlie"],
  splitAmount: 100,
  group: "NYC Squad",
  createdAt: "2026-11-27T00:00:00Z",
};

describe("SharePage", () => {
  it("renders Skeleton loading state while fetching", async () => {
    // Never resolves
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));

    await renderSharePage();

    // Should show some loading indicator
    const loadingEl =
      document.querySelector("[data-slot='skeleton']") ||
      document.querySelector(".animate-pulse") ||
      screen.queryByText(/loading/i);
    expect(loadingEl).toBeTruthy();
  });

  it("renders public bill details upon 200 response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => mockBill,
    } as Response);

    await renderSharePage();

    await waitFor(() => {
      expect(screen.getByText("Dinner at Nobu")).toBeTruthy();
    });

    // Alice appears multiple times (paidBy + splits), just check at least one
    expect(screen.queryAllByText("Alice").length).toBeGreaterThan(0);
    // Should show settled/unsettled badges
    expect(screen.queryAllByText(/settled/i).length).toBeGreaterThan(0);
    // Should show NYC Squad group
    expect(screen.queryByText(/NYC Squad/i)).toBeTruthy();
  });

  it("renders Empty component upon 404 response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: "Not found" }),
    } as Response);

    await renderSharePage();

    await waitFor(() => {
      // Should show a not-found / revoked message
      const notFound =
        screen.queryByText(/not found/i) ||
        screen.queryByText(/revoked/i) ||
        screen.queryByText(/invalid/i) ||
        screen.queryByText(/expired/i);
      expect(notFound).toBeTruthy();
    });
  });
});
