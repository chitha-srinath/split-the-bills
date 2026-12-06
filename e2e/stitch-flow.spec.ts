import { expect, test } from "@playwright/test";

test("demo user can log in, create a split, and view analytics", async ({ page }) => {
  await page.goto("/auth");
  await page.getByLabel("Email").fill("demo@splitly.local");
  await page.locator('input[name="password"]').fill("SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/Net balance/i)).toBeVisible();

  await page.goto("/split");
  await expect(page).toHaveURL(/\/split$/);
  await page.getByLabel("Description").fill(`Playwright dinner ${Date.now()}`);
  await page.getByLabel("Amount").fill("48");
  await page.getByLabel("Category").selectOption("dining");
  await page.getByRole("button", { name: "Save split", exact: true }).click();

  await expect(page.getByRole("status")).toHaveText(/split saved/i);

  await page.goto("/stats");
  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByText(/Spend Dashboard & Analytics/i)).toBeVisible();
  await expect(page.getByText(/Total split/i)).toBeVisible();
});
