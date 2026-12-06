import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AmountText } from "../components/amount-text";
import { CategoryDonut } from "../components/category-donut";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { generateQrMatrix, QrCodeSvg } from "../lib/qr";
import { parseReceiptPreset, parseUploadedReceipt } from "../lib/receipt-parser";

const { useSessionMock } = vi.hoisted(() => ({ useSessionMock: vi.fn() }));

vi.mock("../lib/auth-client", () => ({
  authClient: { useSession: useSessionMock },
}));

describe("web shared utilities", () => {
  it("resolves self aliases and creator label from session/profile", async () => {
    useSessionMock.mockReturnValue({ data: { user: { id: "u1", name: "Ada Lovelace" } } });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ handle: "ada" }), { status: 200 }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSelfAliases(), { wrapper });
    await waitFor(() =>
      expect(result.current.selfAliases).toEqual(["you", "ada lovelace", "ada", "@ada"]),
    );
    expect(result.current.isSelf("@ADA")).toBe(true);
    expect(result.current.creatorName).toBe("Ada Lovelace");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/profile"),
      expect.anything(),
    );
    fetchMock.mockRestore();
  });

  it("renders amount text with tabular monospace classes", () => {
    render(<AmountText className="text-lg">¥7,200</AmountText>);
    expect(screen.getByText("¥7,200")).toHaveClass("tabular-nums", "font-mono", "text-lg");
  });

  it("exposes all category donut segments accessibly", () => {
    render(<CategoryDonut dining={40} transit={30} staysOther={30} />);
    const chart = screen.getByRole("img", { name: "Category spending breakdown" });
    expect(within(chart).getAllByText(/Dining: 40\.0%/).length).toBeGreaterThan(0);
    expect(within(chart).getAllByText(/Transit: 30\.0%/).length).toBeGreaterThan(0);
    expect(within(chart).getAllByText(/Stays\/Other: 30\.0%/).length).toBeGreaterThan(0);
  });

  it("parses deterministic receipt presets and uploads", () => {
    const preset = parseReceiptPreset("ichiran-shibuya");
    expect(preset).toMatchObject({ merchant: "Ichiran Shibuya", currency: "JPY", total: 7200 });
    expect(preset.items).toHaveLength(4);
    expect(parseReceiptPreset("ichiran-shibuya")).not.toBe(preset);

    const uploaded = parseUploadedReceipt(new File(["x".repeat(7200)], "Ichiran.txt"));
    expect(uploaded).toMatchObject({ merchant: "Ichiran", subtotal: 72, total: 88.56 });
    expect(uploaded.items.map(({ name }) => name)).toEqual(["Item 1", "Item 2"]);
    expect(parseUploadedReceipt(new File(["x".repeat(7200)], "Ichiran.txt"))).toEqual(uploaded);
  });

  it("generates deterministic inline QR SVG without network access", () => {
    const first = generateQrMatrix("bill-123");
    expect(first).toEqual(generateQrMatrix("bill-123"));
    expect(first).toHaveLength(25);
    expect(first.every((row) => row.length === 25)).toBe(true);

    const { container } = render(<QrCodeSvg value="bill-123" size={125} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 125 125");
    expect(svg).toHaveAttribute("aria-label", "QR code for bill-123");
    expect(svg?.querySelectorAll("rect").length).toBeGreaterThan(1);
  });
});
