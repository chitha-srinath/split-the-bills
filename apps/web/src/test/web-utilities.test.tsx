import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import jsQR from "jsqr";
import { describe, expect, it, vi } from "vitest";
import { AmountText } from "../components/amount-text";
import { CategoryDonut } from "../components/category-donut";
import { initials } from "../lib/initials";
import { splitLabel } from "../components/bill-row";
import { balanceSentence } from "../routes/groups.$groupId";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { QrCodeSvg } from "../lib/qr";
import { generateQrMatrix } from "../lib/qr-matrix";
import { fetchCalls } from "./fetch-call";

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
      expect(result.current.selfAliases).toEqual(["you", "ada lovelace", "@ada"]),
    );
    expect(result.current.isSelf("@ADA")).toBe(true);
    expect(result.current.creatorName).toBe("Ada Lovelace");
    expect((await fetchCalls(fetchMock))[0]?.url).toContain("/api/profile");
    fetchMock.mockRestore();
  });

  it("renders amount text with tabular monospace classes", () => {
    render(<AmountText className="text-lg">¥7,200</AmountText>);
    expect(screen.getByText("¥7,200")).toHaveClass("tabular-nums", "font-mono", "text-lg");
  });

  it("exposes all category donut segments accessibly", () => {
    render(<CategoryDonut dining={40} transit={30} staysOther={30} />);
    const chart = screen.getByRole("img", { name: "Category spending breakdown" });
    expect(within(chart).getAllByText(/Dining & Boba: 40\.0%/).length).toBeGreaterThan(0);
    expect(within(chart).getAllByText(/Transit & Rail: 30\.0%/).length).toBeGreaterThan(0);
    expect(within(chart).getAllByText(/Stays, bills & other: 30\.0%/).length).toBeGreaterThan(0);
    // Theme tokens are full oklch() colors; wrapping them in hsl() is invalid CSS and hides the ring.
    const strokes = [...chart.querySelectorAll("circle[stroke-dasharray]")].map((c) =>
      c.getAttribute("stroke"),
    );
    expect(strokes).toEqual(["var(--primary)", "var(--success)", "var(--color-chart-3)"]);
  });

  it.each([
    [1, 1, 1],
    [90, 90, 144],
    [7, 7, 86],
    [0, 0, 5],
  ])("shows donut percentages that add up to 100 for %d, %d, %d", (dining, transit, staysOther) => {
    render(<CategoryDonut {...{ dining, transit, staysOther }} />);
    const shown = screen.getAllByText(/^\d+%$/).map((el) => parseInt(el.textContent!, 10));
    expect(shown).toHaveLength(3);
    expect(shown.reduce((sum, value) => sum + value)).toBe(100);
  });

  it("generates a QR code a scanner decodes back to the share link", () => {
    const link = "https://splitly.example/shared/Abc123_-xyzXYZ0987654321abcdef";
    const matrix = generateQrMatrix(link);
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);

    // Paint each module as a 4x4 block of RGBA pixels and decode it like a camera would.
    const scale = 4;
    const width = matrix.length * scale;
    const pixels = new Uint8ClampedArray(width * width * 4);
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const shade = matrix[Math.floor(y / scale)][Math.floor(x / scale)] ? 0 : 255;
        pixels.set([shade, shade, shade, 255], (y * width + x) * 4);
      }
    }
    expect(jsQR(pixels, width, width)?.data).toBe(link);

    const { container } = render(<QrCodeSvg value="bill-123" size={125} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 125 125");
    expect(svg).toHaveAttribute("aria-label", "QR code for bill-123");
    expect(svg?.querySelectorAll("rect").length).toBeGreaterThan(1);
  });

  it("words the group balance from the simplified transfers", () => {
    const isSelf = (name: string) => name === "Aarav";
    const owedBy = [
      { from: "Zoya", to: "Aarav" },
      { from: "Kenji", to: "Aarav" },
    ];
    expect(balanceSentence(10, owedBy.slice(0, 1), isSelf)).toBe("Zoya owes you");
    expect(balanceSentence(10, owedBy, isSelf)).toBe("Zoya & Kenji owe you");
    expect(balanceSentence(-5, [{ from: "Aarav", to: "Rohan" }], isSelf)).toBe("You owe Rohan");
    expect(balanceSentence(0, [], isSelf)).toBe("Everyone is settled");
    expect(balanceSentence(0, [{ from: "Zoya", to: "Kenji" }], isSelf, true)).toBe(
      "Your balance is even, but not settled",
    );
    const selfAlias = (name: string) => name === "Maya Chen" || name === "@maya";
    expect(
      balanceSentence(
        10,
        [
          { from: "@maya", to: "Maya Chen" },
          { from: "Zoya", to: "Maya Chen" },
        ],
        selfAlias,
      ),
    ).toBe("Zoya owes you");
    expect(splitLabel({ splitMode: "equal", participants: ["A", "B", "C", "D"] })).toBe(
      "Split 4 ways",
    );
    expect(splitLabel({ participants: ["A", "B"] })).toBe("Split 2 ways");
    expect(splitLabel({ splitMode: "percentage", participants: [] })).toBe("By percent");
    expect(splitLabel({ splitMode: "exact", participants: [] })).toBe("Exact amounts");
    expect(initials("  maya  lin ")).toBe("ML");
  });
});
