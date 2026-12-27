import { expect, test } from "@playwright/test";

test("demo user can log in, split a group bill, share it, and view analytics", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000); // several full page loads against the Vite dev server
  // Without E2E_EMAIL this runs as the seeded demo user and checks its seeded group.
  const seeded = !process.env.E2E_EMAIL;
  await page.goto("/auth");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL ?? "demo@splitly.local");
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD ?? "SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/Net balance/i)).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);

  const displayCurrency = await page.getByLabel("Display currency").first().inputValue();
  await page.goto("/split");
  await expect(page.getByLabel("Currency", { exact: true })).toHaveValue(displayCurrency);

  const title = `Playwright dinner ${Date.now()}`;
  await page.getByLabel("Description").fill(title);
  await page.getByLabel("Amount").fill("48");
  if (seeded) {
    await page.getByLabel("Squad selector").selectOption("Weekend crew");
    // The seeded group lists the demo user by their handle; only one self entry may appear.
    const payers = await page
      .getByRole("group", { name: "Paid by" })
      .getByRole("button")
      .allTextContents();
    expect(payers.filter((name) => ["@aarav", "Aarav Sharma"].includes(name))).toHaveLength(1);
  }
  await page.getByLabel("Category").selectOption("dining");
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bill added" })).toBeVisible();

  await page.getByRole("button", { name: "Share bill" }).click();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = (await page.locator("code").filter({ hasText: "/shared/" }).textContent()) ?? "";
  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText(title)).toBeVisible();
  await guest.close();
  await page.keyboard.press("Escape");

  await page.goto("/stats");
  await expect(page.getByText(/Spend Dashboard & Analytics/i)).toBeVisible();
  await expect(page.getByText(/Total split/i)).toBeVisible();
});
