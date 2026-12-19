import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(src, file), "utf8");

describe("Stitch auth screens (1, 1a, 1b, 1c)", () => {
  it("lays the login page out stacked on phones, side by side on tablet, and as a narrow stack on web", () => {
    const auth = read("routes/auth.tsx");
    expect(auth).toContain("max-w-md flex-col gap-6 p-4 md:max-w-3xl md:p-6 lg:max-w-5xl");
    expect(auth).toContain("md:grid-cols-2 lg:mx-auto lg:w-full lg:max-w-3xl lg:grid-cols-1");
    expect(auth).toContain("h-44 w-full object-cover md:h-64 lg:h-56");
    // The "PWA Web App" pill is a web-only detail.
    expect(auth).toMatch(/max-lg:hidden">\s*PWA Web App/);
    // Sign up keeps every field the API needs; the handle comes first like the design.
    expect(auth.indexOf("Claim your @handle")).toBeLessThan(auth.indexOf("Name\n"));
    for (const field of [
      'name="name"',
      'name="handle"',
      'name="email"',
      'name="password"',
      'name="currency"',
    ])
      expect(auth).toContain(field);
    expect(auth).toContain("Sign in with Email OTP");
    expect(auth).toContain("Forgot password?");
  });

  it("gives the forgot, reset, and code screens a back pill on phone and tablet and the logo on web", () => {
    const card = read("components/auth-card.tsx");
    expect(card).toContain('back = { to: "/auth", label: "Back to login" }');
    expect(card).toMatch(/lg:hidden"[\s\S]*<span className="md:hidden">Back<\/span>/);
    expect(card).toContain('className="flex items-center gap-2 max-lg:hidden"');
    expect(card).toContain("md:max-w-lg lg:max-w-md");
    expect(read("routes/reset-password.tsx")).toContain(
      'back={{ to: "/forgot-password", label: "Back" }}',
    );
  });

  it("confirms a sent reset link in a banner without revealing whether the account exists", () => {
    const forgot = read("routes/forgot-password.tsx");
    expect(forgot).toContain("authSuccessBannerClass");
    expect(forgot).toContain("If {sentTo} has an account, a reset link is on its way.");
    expect(forgot).toContain("requestPasswordReset");
  });

  it("lists the password rules in full on phones and short in one row from tablet up", () => {
    const reset = read("routes/reset-password.tsx");
    expect(reset).toContain("At least 8 characters");
    expect(reset).toContain('short="8+ characters"');
    expect(reset).toContain("Includes a number &amp; symbol");
    expect(reset).toContain('short="Number & symbol"');
    expect(reset).toContain("md:flex-row");
    // Success swaps the form for the green "Password updated!" strip with a Log in pill.
    expect(reset).toMatch(
      /Password updated!\s*<Link\s+to="\/auth"\s+search=\{\{ reset: "done" \}\}/,
    );
    expect(reset).toContain("Link expired");
  });

  it("sizes the code boxes per breakpoint and keeps the resend timer", () => {
    const code = read("routes/sign-in-code.tsx");
    expect(code).toContain("gap-1 peer-disabled:opacity-50 md:gap-2 lg:gap-1");
    expect(code).toContain("md:h-14 lg:h-12");
    expect(code).toContain("Resend code (");
    expect(code).toContain("Use password");
  });
});
