import { expect, test } from "@playwright/test";

test.describe("public and protected route smoke", () => {
  test("renders auth and redirects protected routes", async ({ page }) => {
    await page.goto("/auth");
    await expect(page.getByText("Split bills, not friendships.")).toBeVisible();

    for (const route of ["/", "/stats", "/scan", "/profile", "/split"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/auth$/);
      await expect(page.getByText("Split bills, not friendships.")).toBeVisible();
    }
  });

  test("renders public shared not-found state", async ({ page }) => {
    await page.goto("/shared/demo");
    await expect(page.getByText(/shared bill was not found/i)).toBeVisible();
  });
});
