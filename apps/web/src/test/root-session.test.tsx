import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../lib/api-client";
import { SIGNED_OUT_EVENT } from "../lib/http";
import { showToast, useToastStore } from "../lib/toast";
import { Route } from "../routes/__root";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  navigate: vi.fn(),
  refetch: vi.fn(),
  pathname: "/profile",
}));

vi.mock("../lib/auth-client", () => ({
  authClient: { useSession: mocks.useSession },
  useAuthSetupPending: () => false,
}));
vi.mock("../components/app-shell", () => ({ AppShell: () => <p>App</p> }));
vi.mock("@tanstack/router-devtools", () => ({ TanStackRouterDevtools: () => null }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ pathname: mocks.pathname }),
  Outlet: () => <p>Public page</p>,
}));

const Root = Route.options.component!;
const session = (state: object) =>
  mocks.useSession.mockReturnValue({
    data: null,
    error: null,
    isPending: false,
    refetch: mocks.refetch,
    ...state,
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = "/profile";
});

describe("the session check at the root", () => {
  it.each([
    ["server error", { status: 500 }],
    ["network failure", new TypeError("Failed to fetch")],
  ])("keeps you on the page with a retry after a %s", async (_, error) => {
    session({ error });
    render(<Root />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach Splinzu");
    expect(mocks.navigate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no session", null],
    ["a 401", { status: 401 }],
  ])("sends you to log in on %s", (_, error) => {
    session({ error });
    render(<Root />);
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });

  it("keeps the app open when a later check fails but the session is known", () => {
    session({ data: { user: { id: "u1" } }, error: { status: 500 } });
    render(<Root />);
    expect(screen.getByText("App")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("re-checks on a 401, then logs in afresh with the old account's data gone", () => {
    session({ data: { user: { id: "u1" } } });
    queryClient.setQueryData(["bills", "u1"], "private");
    localStorage.setItem("splitly_currency", "EUR");
    showToast("Could not settle this bill.", undefined, "Settle failed");
    const { rerender } = render(<Root />);
    fireEvent(window, new Event(SIGNED_OUT_EVENT));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);

    session({});
    rerender(<Root />);
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
    expect(queryClient.getQueryData(["bills", "u1"])).toBeUndefined();
    expect(localStorage.getItem("splitly_currency")).toBeNull();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it("still opens public pages when the check fails", () => {
    mocks.pathname = "/shared/abc";
    session({ error: { status: 500 } });
    render(<Root />);
    expect(screen.getByText("Public page")).toBeInTheDocument();
  });

  // Returning to the tab re-checks the session, which is "pending" again while signed out.
  it.each(["/sign-in-code", "/auth", "/forgot-password", "/reset-password", "/shared/abc"])(
    "keeps %s mounted while the session is re-checked",
    (pathname) => {
      mocks.pathname = pathname;
      session({});
      const { rerender } = render(<Root />);
      const page = screen.getByText("Public page");
      session({ isPending: true });
      rerender(<Root />);
      expect(screen.getByText("Public page")).toBe(page);
    },
  );

  it("shows the loading screen on private pages until the session is known", () => {
    session({ isPending: true });
    render(<Root />);
    expect(screen.getByLabelText("Loading application")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
