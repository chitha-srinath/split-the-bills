import { expect, test } from "@playwright/test";

const SIZES = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "web", width: 1440, height: 900 },
];

test("the Friends empty state offers one Add friend button that opens the sheet", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Only the list is faked, so the account's real friends stay untouched.
  await page.route("**/api/friends", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { friends: [], incoming: [], outgoing: [], invited: [] } })
      : route.abort(),
  );
  await page.goto("/auth");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL ?? "demo@splitly.local");
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD ?? "SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await page.goto("/friends");
      await expect(
        page.getByRole("heading", { name: "Add friends to split bills with them" }),
      ).toBeVisible();

      const addFriend = page.getByRole("button", { name: "Add friend", exact: true });
      await expect(addFriend).toHaveCount(1);
      await addFriend.click();
      const sheet = page.getByRole("dialog");
      await expect(sheet.getByRole("heading", { name: "Add a friend" })).toBeVisible();
      await expect(sheet.getByLabel("Friend's @handle or email")).toBeInViewport();

      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toHaveCount(0);
    });
  }
});
