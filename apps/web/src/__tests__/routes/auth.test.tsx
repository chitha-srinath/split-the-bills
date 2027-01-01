/**
 * ST-008 — auth.test.tsx
 * Tests for the /auth route: validation, Google OAuth fallback, touch sizing.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Mock authClient so we don't need a real server
// ---------------------------------------------------------------------------
const mockSignInEmail = vi.fn();
const mockSignUpEmail = vi.fn();
const mockSignInSocial = vi.fn();
const mockUseSession = vi.fn().mockReturnValue({ data: null, isPending: false });
const mockEndAuthSetup = vi.fn();
const mockNavigate = vi.fn();
const mockUseSearch = vi.fn().mockReturnValue({});

vi.mock("../../lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: mockSignInEmail,
      social: mockSignInSocial,
    },
    signUp: {
      email: mockSignUpEmail,
    },
    useSession: mockUseSession,
  },
  beginAuthSetup: vi.fn(),
  endAuthSetup: mockEndAuthSetup,
  useAuthSetupPending: vi.fn().mockReturnValue(false),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: (_path: string) => (routeConfig: { component: unknown }) => ({
      ...routeConfig,
      useSearch: () => mockUseSearch(),
    }),
    useNavigate: () => mockNavigate,
    Link: ({
      children,
      ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
      to?: string;
      children?: React.ReactNode;
    }) => <a {...props}>{children}</a>,
  };
});

async function renderAuthPage() {
  const mod = await import("../../routes/auth");
  const AuthComp = (mod.Route as unknown as { component: React.ComponentType }).component;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthComp />
    </QueryClientProvider>,
  );
}

describe("AuthPage — client-side validation", () => {
  beforeEach(() => {
    mockSignInEmail.mockResolvedValue({ data: {}, error: null });
    mockSignUpEmail.mockResolvedValue({ data: {}, error: null });
    mockSignInSocial.mockResolvedValue({ data: {}, error: null });
  });

  it("shows email validation error when email is empty on submit", async () => {
    const user = userEvent.setup();
    await renderAuthPage();

    // Click the submit button (type=submit, not the Google or switch button)
    const allButtons = screen.getAllByRole("button");
    const submitBtn = allButtons.find((b) => (b as HTMLButtonElement).type === "submit");
    expect(submitBtn).toBeTruthy();
    await user.click(submitBtn!);

    // Field errors should appear (empty email/password)
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter your email or @handle.");
    const email = screen.getByLabelText("Email or @handle");
    expect(email).toHaveFocus();
    expect(email).toBeInvalid();
    expect(email.closest("div")).toContainElement(screen.getByRole("alert"));
    expect(screen.getByLabelText("Password")).toBeValid();
  });

  it("shows password length error when password is < 8 chars on sign-up", async () => {
    const user = userEvent.setup();
    await renderAuthPage();

    await user.click(screen.getByRole("button", { name: "Create account" }));

    // Fill name and email, but short password
    await user.type(screen.getByRole("textbox", { name: /name/i }), "Alex Rivera");
    await user.type(screen.getByRole("textbox", { name: /email/i }), "alex@example.com");

    const passwordInput = screen.getByLabelText(/^password$/i);
    await user.type(passwordInput, "short");

    const submitBtn = screen.getByRole("button", { name: /start splitting/i });
    await user.click(submitBtn);

    // Should show a client-side error
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Password must be at least 8 characters.",
    );
  });

  it("asks only for the profile once the account exists", async () => {
    const reply = (status: number, body: object) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    let answer: (response: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch")
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(reply(200, { userId: "u", handle: "@zoe2", defaultCurrency: "USD" }));
    mockSignUpEmail.mockClear();
    mockNavigate.mockClear();
    const user = userEvent.setup();
    await renderAuthPage();
    await user.click(screen.getByRole("button", { name: "Create account" }));
    const handle = screen.getByLabelText("Claim your @handle");
    await user.type(handle, "z!");
    await user.click(screen.getByRole("button", { name: "Start splitting" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Handles use 2 to 30 letters");

    await user.clear(handle);
    await user.type(handle, "zoe");
    await user.type(screen.getByLabelText("Name"), "Zoe");
    await user.type(screen.getByLabelText("Email"), "zoe@example.com");
    await user.type(screen.getByLabelText("Password"), "long-enough");
    await user.type(screen.getByLabelText("Confirm password"), "long-enoug");
    await user.click(screen.getByRole("button", { name: "Start splitting" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The passwords don't match.");
    expect(mockSignUpEmail).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Confirm password"), "h");
    await user.click(screen.getByRole("button", { name: "Start splitting" }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    // Nothing has failed yet, so the form stays as it was.
    expect(screen.queryByText(/Your account is created/)).toBeNull();
    answer(reply(409, { error: "That handle is taken" }));
    expect(await screen.findByText("That handle is taken")).toBeInTheDocument();
    expect(screen.getByText(/Your account is created/)).toBeInTheDocument();
    expect(screen.getByLabelText("Claim your @handle")).toHaveFocus();
    expect(screen.getByLabelText("Claim your @handle")).toBeInvalid();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Log in" })).toBeNull();
    // A new email or password typed now would be ignored, so neither is offered.
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.queryByLabelText("Confirm password")).toBeNull();

    await user.type(screen.getByLabelText("Claim your @handle"), "2");
    await user.click(screen.getByRole("button", { name: "Retry profile setup" }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: "/" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mockSignUpEmail).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ body: expect.stringContaining("zoe2") }),
    );
  });

  it("switches between the Log in and Create account cards", async () => {
    const user = userEvent.setup();
    await renderAuthPage();
    expect(screen.getByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(screen.getByText("Sign in with Email OTP")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
    expect(screen.queryByText("Sign in with Email OTP")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(screen.getByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(screen.getByText("Sign in with Email OTP")).toBeInTheDocument();
  });

  it("says so when the server can't be reached", async () => {
    mockSignInEmail.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    await renderAuthPage();
    await user.type(screen.getByLabelText("Email or @handle"), "zoe");
    await user.type(screen.getByLabelText("Password"), "long-enough{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reach Splinzu");
  });

  it("renders all primary interactive controls with min-h-11 touch targets", async () => {
    await renderAuthPage();
    // Check Google button
    const googleBtn = screen.getByRole("button", { name: /continue with google/i });
    expect(googleBtn.className).toContain("min-h-11");

    // Check email/password inputs have min-h-11
    const emailInput = screen.getByRole("textbox", { name: /email/i });
    expect(emailInput.className).toContain("min-h-11");

    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(passwordInput.className).toContain("min-h-11");

    // Check submit button (type=submit)
    const submitBtn = screen
      .getAllByRole("button")
      .find((b) => (b as HTMLButtonElement).type === "submit");
    expect(submitBtn?.className).toMatch(/min-h-(11|12)/);
  });
});

describe("AuthPage — Google OAuth fallback", () => {
  it("brings a failed Google sign-in back here and says what to do", async () => {
    mockUseSearch.mockReturnValue({ error: "account_not_linked" });
    mockSignInSocial.mockResolvedValue({ data: {}, error: null });
    await renderAuthPage();
    mockUseSearch.mockReturnValue({});

    expect(screen.getByRole("alert")).toHaveTextContent(/confirm your email in Profile/);
    await userEvent.click(screen.getByRole("button", { name: /continue with google/i }));
    expect(mockSignInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ errorCallbackURL: `${window.location.origin}/auth` }),
    );
  });

  it("resets pending state and shows role=alert banner when Google OAuth fails", async () => {
    mockSignInSocial.mockResolvedValue({
      data: null,
      error: { message: "OAuth not configured" },
    });

    const user = userEvent.setup();
    await renderAuthPage();

    const googleBtn = screen.getByRole("button", { name: /continue with google/i });
    await user.click(googleBtn);

    // Wait for both: the alert to appear AND the button to be re-enabled
    await waitFor(() => {
      const alert = screen.queryByRole("alert");
      expect(alert).toBeTruthy();
    });

    await waitFor(() => {
      expect(googleBtn).not.toBeDisabled();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("OAuth not configured");
  });

  it("shows role=alert when Google OAuth throws (network error)", async () => {
    mockSignInSocial.mockRejectedValue(new Error("Network failure"));

    const user = userEvent.setup();
    await renderAuthPage();

    const googleBtn = screen.getByRole("button", { name: /continue with google/i });
    await user.click(googleBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Couldn't reach Splinzu");
    });

    await waitFor(() => {
      expect(googleBtn).not.toBeDisabled();
    });
  });
});
