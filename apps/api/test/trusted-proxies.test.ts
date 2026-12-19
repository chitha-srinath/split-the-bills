import { betterAuth } from "better-auth/minimal";
import { expect, it } from "vitest";
import { TRUSTED_PROXIES } from "../src/trusted-proxies.js";

it("rate-limits each visitor separately behind Render's proxies, whatever address they claim", async () => {
  const auth = betterAuth({
    baseURL: "https://app.example",
    secret: "a-test-secret-of-at-least-32-characters",
    advanced: { ipAddress: { trustedProxies: TRUSTED_PROXIES } },
    rateLimit: { enabled: true },
  });
  const signIn = async (forwardedFor: string) =>
    (
      await auth.handler(
        new Request("https://app.example/api/auth/sign-in/probe", {
          headers: { "x-forwarded-for": forwardedFor },
        }),
      )
    ).status;
  const proxies = "172.64.0.9, 10.1.2.3, 2606:4700::1, 10.4.5.6";

  for (let i = 0; i < 3; i++) expect(await signIn(`203.0.113.7, ${proxies}`)).not.toBe(429);
  expect(await signIn(`203.0.113.7, ${proxies}`)).toBe(429);
  // A made-up first address doesn't get the same visitor a fresh limit.
  expect(await signIn(`198.51.100.1, 203.0.113.7, ${proxies}`)).toBe(429);
  // Nor does sending through a Cloudflare Worker or WARP, which can fake the addresses before it.
  for (const sender of ["2a06:98c0:3600::103", "104.28.0.1"]) {
    for (let i = 0; i < 3; i++) await signIn(`198.51.100.${i}, ${sender}, ${proxies}`);
    expect(await signIn(`198.51.100.9, ${sender}, ${proxies}`)).toBe(429);
  }
  // Someone else is not locked out.
  expect(await signIn(`203.0.113.8, ${proxies}`)).not.toBe(429);
});
