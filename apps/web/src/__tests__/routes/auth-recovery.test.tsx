import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  resetPassword: vi.fn(),
  requestReset: vi.fn(),
  sendOtp: vi.fn(),
  signInOtp: vi.fn(),
  search: {} as Record<string, unknown>,
}));

vi.mock("../../lib/auth-client", () => ({
  authClient: {
    resetPassword: mocks.resetPassword,
    requestPasswordReset: mocks.requestReset,
    emailOtp: { sendVerificationOtp: mocks.sendOtp },
    signIn: { emailOtp: mocks.signInOtp },
  },
}));

vi.mock("../../components/mode-toggle", () => ({ ModeToggle: () => null }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (config: object) => ({ ...config, useSearch: () => mocks.search }),
  useNavigate: () => mocks.navigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const page = async (path: string) =>
  ((await import(path)) as { Route: { component: ComponentType } }).Route.component;

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

it("asks for a reset link without revealing whether the account exists", async () => {
  mocks.requestReset.mockResolvedValue({ error: null });
  const ForgotPassword = await page("../../routes/forgot-password");
  render(<ForgotPassword />);
  await userEvent.type(screen.getByLabelText("Email address"), "maya@example.com{Enter}");
  expect(await screen.findByText(/If maya@example.com has an account/)).toBeInTheDocument();
  expect(mocks.requestReset).toHaveBeenCalledWith(
    expect.objectContaining({ email: "maya@example.com" }),
  );
});

describe("reset password", () => {
  it("asks for a new link when the token is missing", async () => {
    mocks.search = {};
    const Page = await page("../../routes/reset-password");
    render(<Page />);
    expect(screen.getByRole("link", { name: "Send a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("offers a new link when this one runs out while typing", async () => {
    mocks.search = { token: "tok" };
    mocks.resetPassword.mockResolvedValue({
      error: { code: "INVALID_TOKEN", message: "Invalid token" },
    });
    const user = userEvent.setup();
    const Page = await page("../../routes/reset-password");
    render(<Page />);
    await user.type(screen.getByLabelText("New password"), "Splitly#2026");
    await user.type(screen.getByLabelText("Confirm password"), "Splitly#2026");
    await user.click(screen.getByRole("button", { name: /update password/i }));
    expect(await screen.findByRole("link", { name: "Send a new link" })).toBeInTheDocument();
  });

  it("checks strength and the confirmation before resetting with the token", async () => {
    mocks.search = { token: "tok" };
    mocks.resetPassword.mockResolvedValue({ error: null });
    const user = userEvent.setup();
    const Page = await page("../../routes/reset-password");
    render(<Page />);
    const submit = screen.getByRole("button", { name: /update password/i });

    await user.type(screen.getByLabelText("New password"), "short");
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent("8+ characters");

    await user.clear(screen.getByLabelText("New password"));
    await user.type(screen.getByLabelText("New password"), "Splitly#2026");
    // Phones and tablets get different labels for each rule, so check the whole rule row.
    expect(screen.getByText("Number & symbol").closest("li")).toHaveTextContent("(met)");
    await user.type(screen.getByLabelText("Confirm password"), "Splitly#2025");
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent("don't match");
    expect(mocks.resetPassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Confirm password"));
    await user.type(screen.getByLabelText("Confirm password"), "Splitly#2026");
    await user.click(submit);
    expect(mocks.resetPassword).toHaveBeenCalledWith({ newPassword: "Splitly#2026", token: "tok" });
    // Stitch 1b shows success as a green strip in the same card, not a new heading.
    expect(await screen.findByRole("status")).toHaveTextContent("Password updated!");
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/auth");
  });
});

describe("sign in with an email code", () => {
  it("sends a code, starts the resend timer, then verifies the typed digits", async () => {
    mocks.sendOtp.mockResolvedValue({ error: null });
    mocks.signInOtp.mockResolvedValue({ error: null });
    const user = userEvent.setup();
    const Page = await page("../../routes/sign-in-code");
    render(<Page />);

    await user.type(screen.getByLabelText("Email address"), "alex@campus.edu");
    await user.click(screen.getAllByRole("button", { name: "Send code" })[0]!);
    expect(mocks.sendOtp).toHaveBeenCalledWith({ email: "alex@campus.edu", type: "sign-in" });
    expect(await screen.findByRole("button", { name: "Resend code (1:00)" })).toBeDisabled();

    // Non-digits are dropped, and only six digits are kept.
    await user.type(screen.getByLabelText("6-digit verification code"), "48a29155");
    expect(screen.getByLabelText("6-digit verification code")).toHaveValue("482915");
    await user.click(screen.getByRole("button", { name: /verify & sign in/i }));
    expect(mocks.signInOtp).toHaveBeenCalledWith({ email: "alex@campus.edu", otp: "482915" });
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/" });
  });

  it("remembers the email and resend timer after a reload, until signed in", async () => {
    mocks.sendOtp.mockResolvedValue({ error: null });
    mocks.signInOtp.mockResolvedValue({ error: null });
    const user = userEvent.setup();
    const Page = await page("../../routes/sign-in-code");
    const first = render(<Page />);
    await user.type(screen.getByLabelText("Email address"), "alex@campus.edu");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByRole("button", { name: /^Resend code \(/ });
    first.unmount();

    const reloaded = render(<Page />);
    expect(screen.getByLabelText("Email address")).toHaveValue("alex@campus.edu");
    expect(screen.getByRole("button", { name: /^Resend code \(/ })).toBeDisabled();
    await user.type(screen.getByLabelText("6-digit verification code"), "482915");
    await user.click(screen.getByRole("button", { name: /verify & sign in/i }));
    expect(mocks.signInOtp).toHaveBeenCalledWith({ email: "alex@campus.edu", otp: "482915" });
    reloaded.unmount();

    render(<Page />);
    expect(screen.getByLabelText("Email address")).toHaveValue("");
  });
});

it("explains a refused code in plain words", async () => {
  mocks.sendOtp.mockResolvedValue({ error: null });
  mocks.signInOtp.mockResolvedValue({ error: { code: "INVALID_OTP", message: "Invalid OTP" } });
  const user = userEvent.setup();
  const Page = await page("../../routes/sign-in-code");
  render(<Page />);
  await user.type(screen.getByLabelText("Email address"), "alex@campus.edu");
  await user.click(screen.getByRole("button", { name: "Send code" }));
  expect(await screen.findByText(/has a confirmed account, we sent it/)).toBeInTheDocument();
  await user.type(screen.getByLabelText("6-digit verification code"), "111111");
  await user.click(screen.getByRole("button", { name: /verify & sign in/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That code didn't work.");
});

describe("when the server can't be reached", () => {
  it("shows a connection error and re-enables the button", async () => {
    mocks.sendOtp.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    const Page = await page("../../routes/sign-in-code");
    render(<Page />);

    await user.type(screen.getByLabelText("Email address"), "alex@campus.edu");
    const send = screen.getAllByRole("button", { name: "Send code" })[0]!;
    await user.click(send);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reach Splinzu");
    expect(send).toBeEnabled();
  });
});
