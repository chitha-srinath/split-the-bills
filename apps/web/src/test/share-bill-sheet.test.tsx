import { shareLinkForToken } from "@bill-splitter/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { fetchCalls, toFetchCall } from "./fetch-call";

const BILL = { id: "bill-1", title: "Ichiran dinner", shareToken: null as string | null };
const TOKEN = "tok_abcdefghijklmnop";
const LINK = `${window.location.origin}/shared/${TOKEN}`;

function renderSheet(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function shareCalls(fetchSpy: { mock: { calls: Parameters<typeof fetch>[] } }) {
  return (await fetchCalls(fetchSpy))
    .filter(({ url }) => url.endsWith("/api/bills/bill-1/share"))
    .map(({ body }) => JSON.parse(String(body)));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ShareBillSheet", () => {
  it("builds full links and returns null without a token", () => {
    expect(shareLinkForToken("abc", "https://splitly.app")).toBe("https://splitly.app/shared/abc");
    expect(shareLinkForToken(" a b ", "https://splitly.app")).toBe(
      "https://splitly.app/shared/a%20b",
    );
    expect(shareLinkForToken(null, "https://splitly.app")).toBeNull();
    expect(shareLinkForToken("  ", "https://splitly.app")).toBeNull();
  });

  it("shows an existing link without creating a new one, and copies it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderSheet(<ShareBillSheet bill={{ ...BILL, shareToken: TOKEN }} />);

    await user.click(screen.getByRole("button", { name: "Share bill" }));

    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Ichiran dinner" })).toBeInTheDocument();
    expect(
      within(sheet).getByText(
        "Anyone with the link can see who owes what. They can't change anything.",
      ),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole("img", { name: `QR code for ${LINK}` })).toBeInTheDocument();
    expect(within(sheet).getByText(LINK)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.click(within(sheet).getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(within(sheet).getByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });

  it("creates a link only when asked, then stops sharing", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { body } = await toFetchCall(input, init);
      return jsonResponse({ ...BILL, shareToken: JSON.parse(String(body)).enabled ? TOKEN : null });
    });
    renderSheet(<ShareBillSheet bill={BILL} />);

    await user.click(screen.getByRole("button", { name: "Share bill" }));
    const sheet = await screen.findByRole("dialog");
    expect(await shareCalls(fetchSpy)).toEqual([]);

    await user.click(within(sheet).getByRole("button", { name: "Create link" }));
    expect(await within(sheet).findByText(LINK)).toBeInTheDocument();
    expect(await shareCalls(fetchSpy)).toEqual([{ enabled: true }]);

    await user.click(within(sheet).getByRole("button", { name: "Stop sharing" }));
    expect(await within(sheet).findByText("Sharing stopped.")).toBeInTheDocument();
    expect(within(sheet).queryByText(LINK)).not.toBeInTheDocument();
    expect(within(sheet).queryByRole("img", { name: /qr code/i })).not.toBeInTheDocument();
    expect(await shareCalls(fetchSpy)).toEqual([{ enabled: true }, { enabled: false }]);
  });

  it("warns when sharing could not be stopped, until a retry works", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ error: "Server error" }, 500))
      .mockResolvedValueOnce(jsonResponse(BILL));
    renderSheet(<ShareBillSheet bill={{ ...BILL, shareToken: TOKEN }} />);

    await user.click(screen.getByRole("button", { name: "Share bill" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Stop sharing" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Couldn't stop sharing. The link may still work, so please try again.",
    );
    expect(within(sheet).getByText(LINK)).toBeInTheDocument();

    await user.click(within(sheet).getByRole("button", { name: "Stop sharing" }));
    expect(await within(sheet).findByText("Sharing stopped.")).toBeInTheDocument();
    expect(within(sheet).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps a running stop request when the sheet is closed and reopened", async () => {
    const user = userEvent.setup();
    let reply!: (response: Response) => void;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockReturnValueOnce(new Promise((resolve) => (reply = resolve)))
      .mockResolvedValue(jsonResponse(BILL));
    renderSheet(<ShareBillSheet bill={{ ...BILL, shareToken: TOKEN }} />);

    await user.click(screen.getByRole("button", { name: "Share bill" }));
    await user.click(await screen.findByRole("button", { name: "Stop sharing" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Share bill" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("button", { name: "Stop sharing" })).toBeDisabled();

    reply(jsonResponse(BILL));
    expect(await within(sheet).findByText("Sharing stopped.")).toBeInTheDocument();
    expect(within(sheet).queryByText(LINK)).not.toBeInTheDocument();
    expect(await shareCalls(fetchSpy)).toEqual([{ enabled: false }]);
  });

  it("explains a failed link and lets the user try again", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ error: "Bill not found" }, 404))
      .mockResolvedValueOnce(jsonResponse({ ...BILL, shareToken: TOKEN }));
    renderSheet(<ShareBillSheet bill={BILL} />);

    await user.click(screen.getByRole("button", { name: "Share bill" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Create link" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Couldn't create a link: Bill not found",
    );

    await user.click(within(sheet).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(sheet).getByText(LINK)).toBeInTheDocument());
    expect(await shareCalls(fetchSpy)).toHaveLength(2);
  });
});
