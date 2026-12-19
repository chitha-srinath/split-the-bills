import { expect, test, type Page } from "@playwright/test";

// WebAuthn refuses IP addresses as the relying party, so a local run uses "localhost" (the
// API derives its passkey RP ID from CLIENT_ORIGINS, whose first entry is localhost).
const appOrigin = (baseURL: string) => new URL(baseURL.replace("127.0.0.1", "localhost")).origin;

/** Stands in for Face ID: a platform authenticator that always passes user verification. */
async function addVirtualFaceId(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Removes every passkey on the account, so runs don't pile them up. */
async function removePasskeys(page: Page, origin: string) {
  // An empty list and a still-loading one look the same, so wait for the list to arrive.
  const listed = page.waitForResponse((r) => r.url().includes("/passkey/list-user-passkeys"));
  await page.goto(`${origin}/profile`);
  await listed;
  const section = page.getByRole("region", { name: "Face ID & passkeys" });
  await expect(section.getByRole("button", { name: /Set up Face ID/ })).toBeVisible();
  const remove = section.getByRole("button", { name: /^Remove / });
  while ((await remove.count()) > 0) {
    const before = await remove.count();
    await remove.first().click();
    await expect(remove).toHaveCount(before - 1);
  }
}

test("Face ID set up on Profile logs the user in without a password", async ({
  page,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== "chromium", "virtual authenticators need Chromium's DevTools protocol");
  test.setTimeout(120_000);
  const origin = appOrigin(baseURL!);
  await addVirtualFaceId(page);

  await page.goto(`${origin}/auth`);
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL ?? "demo@splitly.local");
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD ?? "SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await removePasskeys(page, origin);

  // Set up Face ID; the new passkey is listed.
  const section = page.getByRole("region", { name: "Face ID & passkeys" });
  await section.getByRole("button", { name: /Set up Face ID/ }).click();
  await expect(section.getByRole("button", { name: /^Remove / })).toHaveCount(1);
  await expect(section).toContainText(/Added /);

  // Sign out, then log back in with Face ID only.
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.goto(`${origin}/auth`);
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Log in with (Face ID|Passkey)$/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/Net balance/i)).toBeVisible();

  await removePasskeys(page, origin);
});

test("Face ID login says so when the device has no passkey for Tabby", async ({
  page,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== "chromium", "virtual authenticators need Chromium's DevTools protocol");
  const origin = appOrigin(baseURL!);
  await addVirtualFaceId(page); // an authenticator with no credentials on it

  await page.goto(`${origin}/auth`);
  await page.getByRole("button", { name: /^Log in with (Face ID|Passkey)$/ }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/auth/);
});
