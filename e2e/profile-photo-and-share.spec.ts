import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG: the browser decodes it, resizes it and saves it as a JPEG avatar.
const PHOTO = {
  name: "me.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
};

async function logIn(page: Page) {
  await page.goto("/auth");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL ?? "demo@splitly.local");
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD ?? "SplitlyDemo123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** The profile photo on the Profile page (decorative, so found by its URL: stored or inline). */
const avatar = (page: Page) =>
  page.getByRole("main").locator('img[src*="/splinzu/avatars/"], img[src^="data:image/"]');

const expectAvatarLoaded = (page: Page) =>
  expect
    .poll(() => avatar(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);

test("a profile photo can be added, survives a reload, and can be deleted", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page);
  await page.goto("/profile");
  await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();
  // Start from no photo, in case an earlier run stopped halfway.
  const leftover = page.getByRole("button", { name: "Delete photo" });
  if (await leftover.isVisible()) {
    await leftover.click();
    await expect(avatar(page)).toHaveCount(0);
  }

  await page.getByLabel("Edit photo").setInputFiles(PHOTO);
  await expectAvatarLoaded(page);
  await expect(page.getByRole("button", { name: "Delete photo" })).toBeVisible();

  await page.reload();
  await expectAvatarLoaded(page);

  await page.getByRole("button", { name: "Delete photo" }).click();
  await expect(avatar(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete photo" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Edit photo")).toBeAttached();
  await expect(avatar(page)).toHaveCount(0);
});

test.describe("profile Share", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("shows a QR code whose link opens Add friend with the @handle", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    await logIn(page);
    // From the API: the @handle field is blank for a moment after the page appears.
    const handle: string = (await (await page.request.get("/api/profile")).json()).handle ?? "";
    await page.goto("/profile");
    // The seeded demo user is @aarav; an E2E_EMAIL account may have no handle, and this
    // test doesn't claim one on someone's real account.
    test.skip(!handle, "this account has no @handle to share");
    const atHandle = handle.startsWith("@") ? handle : `@${handle}`;
    const link = `${new URL(baseURL!).origin}/friends?add=${encodeURIComponent(atHandle)}`;

    await page.getByRole("button", { name: "Share", exact: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { name: atHandle })).toBeVisible();
    await expect(sheet.getByRole("img", { name: `QR code for ${link}` })).toBeVisible();
    await expect(sheet.locator("code")).toHaveText(link);

    await sheet.getByRole("button", { name: "Copy link" }).click();
    await expect(sheet.getByRole("button", { name: "Link copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

    // What a friend's phone does after scanning: Add friend opens with the handle looked up.
    // Scanned by yourself, the lookup says so instead of offering a request.
    await page.goto(link);
    const addFriend = page.getByRole("dialog");
    await expect(addFriend.getByRole("heading", { name: "Add a friend" })).toBeVisible();
    await expect(addFriend.getByLabel("Friend's @handle or email")).toHaveValue(atHandle);
    await expect(addFriend.getByText("That's you.")).toBeVisible();
  });
});
