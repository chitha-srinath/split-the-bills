import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG: enough for the browser to decode, resize and re-encode as a receipt photo.
const RECEIPT = {
  name: "receipt.png",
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

/** True once the thumbnail's image bytes came back from the API and decoded. */
const photoLoaded = (page: Page, name: string) =>
  page
    .getByRole("img", { name, exact: true })
    .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

test("a bill keeps its receipt photo, and editing it updates the ledger", async ({ page }) => {
  test.setTimeout(120_000); // several full page loads against the Vite dev server
  const stamp = Date.now();
  await logIn(page);

  // A fresh group, so the test doesn't depend on seeded data and works for any account.
  await page.goto("/groups/new");
  await page.getByLabel("Group name").fill(`E2E photos ${stamp}`);
  await page.getByLabel("Member name").fill("Sam");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("list", { name: "Members" })).toContainText("Sam");
  await page.getByRole("button", { name: "Create group" }).first().click();
  await expect(page).toHaveURL(/\/groups\/(?!new$)[^/]+$/);
  await expect(page.getByRole("heading", { name: `E2E photos ${stamp}` })).toBeVisible();
  const ledgerUrl = page.url();

  // Add a bill with a receipt photo.
  await page.getByRole("link", { name: "Add bill" }).click();
  const title = `Receipt dinner ${stamp}`;
  await page.getByLabel("Description").fill(title);
  await page.getByLabel("Amount").fill("40");
  await page.getByLabel("Upload bill images").setInputFiles(RECEIPT);
  await expect(page.getByRole("img", { name: "New receipt photo 1" })).toBeVisible();
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bill added" })).toBeVisible();

  // The ledger row shows the stored photo, fetched from the API.
  await page.goto(ledgerUrl);
  const row = page.getByRole("article").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect.poll(() => photoLoaded(page, "Receipt photo 1")).toBe(true);

  // Edit: the form starts from the saved bill; change it and drop the photo.
  await row.getByRole("link", { name: `Edit ${title}` }).click();
  await expect(page.getByRole("heading", { name: "Edit bill" })).toBeVisible();
  await expect(page.getByLabel("Description")).toHaveValue(title);
  await expect(page.getByLabel("Amount")).toHaveValue("40");
  await expect.poll(() => photoLoaded(page, "Receipt photo 1")).toBe(true);

  const edited = `Receipt dinner (edited) ${stamp}`;
  await page.getByLabel("Description").fill(edited);
  await page.getByLabel("Amount").fill("64");
  await page.getByRole("button", { name: "Remove receipt photo 1" }).click();
  await expect(page.getByRole("img", { name: "Receipt photo 1", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bill updated" })).toBeVisible();

  // The ledger shows the new title and total, and no photo.
  await page.goto(ledgerUrl);
  const editedRow = page.getByRole("article").filter({ hasText: edited });
  await expect(editedRow).toBeVisible();
  await expect(editedRow).toContainText("64");
  await expect(
    page.getByRole("article").filter({ hasText: `Receipt dinner ${stamp}` }),
  ).toHaveCount(0);
  await expect(editedRow.getByRole("img", { name: /Receipt photo/ })).toHaveCount(0);
});
