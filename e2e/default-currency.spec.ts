import { expect, test, type Page } from "@playwright/test";

async function logIn(page: Page) {
  await page.goto("/auth");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL ?? "demo@splitly.local");
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD ?? "SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function saveDefaultCurrency(page: Page, code: string) {
  await page.goto("/profile");
  await page.getByLabel("Default currency").selectOption(code);
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
}

test("a default currency changed on another device replaces the old default", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  // Two browser contexts act as two devices with separate localStorage.
  const deviceA = await (await browser.newContext()).newPage();
  const deviceB = await (await browser.newContext()).newPage();
  await logIn(deviceA);
  const displayCurrency = deviceA.getByLabel("Display currency").first();
  const original = await displayCurrency.inputValue();
  const next = original === "EUR" ? "USD" : "EUR";

  await logIn(deviceB);
  try {
    await saveDefaultCurrency(deviceB, next);
    await deviceA.reload();
    await expect(displayCurrency).toHaveValue(next);
  } finally {
    // Leave the account's default as it was, since remote runs use a real account.
    await saveDefaultCurrency(deviceB, original);
  }
});
