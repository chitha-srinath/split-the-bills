import { expect, test, type Browser, type Page } from "@playwright/test";

async function signUp(browser: Browser, name: string, stamp: string, width: number) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  const handle = `${name.toLowerCase()}_${stamp}`;
  await page.goto("/auth");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Claim your @handle").fill(`@${handle}`);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email").fill(`${handle}@example.com`);
  await page.locator('input[name="password"]').fill("Isolated-e2e-1!");
  await page.getByLabel("Confirm password").fill("Isolated-e2e-1!");
  await page.getByRole("button", { name: "Start splitting" }).click();
  await expect(page).toHaveURL(/\/$/);
  const { user } = await (await page.request.get("/api/auth/get-session")).json();
  return { page, handle: `@${handle}`, userId: user.id as string };
}

async function addBob(page: Page, handle: string) {
  await page.getByRole("button", { name: "Add friend to group" }).click();
  const sheet = page.getByRole("dialog");
  await sheet
    .getByRole("combobox")
    .first()
    .selectOption({ label: `Bob (${handle})` });
  // "bob" is already a name in the group, so it's suggested; the creator's own name never is.
  const memberName = sheet.getByRole("combobox").nth(1);
  await expect(memberName).toHaveValue("bob");
  await expect(memberName.getByRole("option")).toHaveText(["A new member", "bob", "Cy"]);
  await sheet.getByRole("button", { name: "Add to group" }).click();
  await expect(sheet).toHaveCount(0);
}

test("only a group's creator adds and removes friends, and a removed friend is told", async ({
  browser,
}) => {
  const stamp = Date.now().toString(36);
  const alice = await signUp(browser, "Alice", stamp, 1280);
  const bob = await signUp(browser, "Bob", stamp, 390);
  const bobGroup = bob.page.getByText("Goa Trip");

  await test.step("Alice makes a group with bob as a plain name, before they are friends", async () => {
    await alice.page.goto("/groups/new");
    await alice.page.getByLabel("Group name").fill("Goa Trip");
    for (const name of ["bob", "Cy"]) {
      await alice.page.getByLabel("Member name").fill(name);
      await alice.page.getByRole("button", { name: "Add", exact: true }).click();
    }
    await alice.page.getByRole("button", { name: "Create group" }).first().click();
    await expect(alice.page).toHaveURL(/\/groups\/(?!new$)[^/]+$/);
  });
  const aliceUrl = alice.page.url();

  await test.step("become friends", async () => {
    await alice.page.goto("/friends");
    await alice.page.getByRole("button", { name: "Add friend" }).first().click();
    await alice.page.getByLabel("Friend's @handle or email").fill(bob.handle);
    await alice.page.getByRole("button", { name: "Look up" }).click();
    await alice.page.getByRole("button", { name: "Send request" }).click();
    await expect(alice.page.getByText("Friend request sent to Bob.")).toBeVisible();
    await bob.page.goto("/friends");
    await bob.page.getByRole("button", { name: "Accept" }).first().click();
    await expect(bob.page.getByRole("button", { name: "Accept" })).toHaveCount(0);
  });

  await test.step("the creator adds Bob to an existing group", async () => {
    await alice.page.goto(aliceUrl);
    await addBob(alice.page, bob.handle);
  });

  await bob.page.goto("/groups");
  await bobGroup.first().click();
  await expect(bob.page.getByText("Alice manages this group")).toBeVisible();
  const bobUrl = bob.page.url();
  const members = `/api/groups/${bobUrl.split("/").pop()}/members`;

  await test.step("Bob can't add or remove people", async () => {
    await expect(bob.page.getByRole("button", { name: "Add friend to group" })).toHaveCount(0);
    const add = await bob.page.request.post(members, { data: { userId: alice.userId } });
    const remove = await bob.page.request.delete(`${members}/${alice.userId}`);
    expect([add.status(), remove.status()]).toEqual([404, 404]);
  });

  await test.step("Bob adds a bill", async () => {
    await bob.page.getByRole("link", { name: "Add bill" }).first().click();
    await bob.page.getByLabel("Description").fill("Taxi");
    await bob.page.getByLabel("Amount").fill("90");
    await bob.page.getByRole("button", { name: "Save bill", exact: true }).click();
    await expect(bob.page.getByRole("status").filter({ hasText: "Bill added" })).toBeVisible();
  });

  await test.step("removing asks first, and hands Bob's bill to the creator", async () => {
    await alice.page.goto(aliceUrl);
    await expect(alice.page.getByRole("heading", { name: "Taxi" })).toBeVisible();
    await expect(alice.page.getByRole("link", { name: "Edit Taxi" })).toHaveCount(0);
    await alice.page.getByRole("button", { name: "Add friend to group" }).click();
    const remove = alice.page.getByRole("button", { name: "Remove from group: bob" });

    alice.page.once("dialog", (dialog) => void dialog.dismiss());
    await remove.click();
    await bob.page.goto(bobUrl);
    await expect(bob.page.getByRole("heading", { name: "Taxi" })).toBeVisible();

    alice.page.once("dialog", (dialog) => void dialog.accept());
    await remove.click();
    await expect(remove).toHaveCount(0);
    await alice.page.goto(aliceUrl);
    await expect(alice.page.getByRole("link", { name: "Edit Taxi" })).toBeVisible();
  });

  await test.step("Bob loses the group and is told", async () => {
    await bob.page.goto("/notifications");
    await bob.page.getByRole("button", { name: /Alice removed you from Goa Trip/ }).click();
    await expect(bob.page).toHaveURL(/\/groups$/);
    await expect(bob.page.getByRole("heading", { name: "No groups yet" })).toBeVisible();
    await expect(bobGroup).toHaveCount(0);
  });

  await test.step("Bob can come back, and leaving by himself sends no notice", async () => {
    await addBob(alice.page, bob.handle);
    await bob.page.goto(bobUrl);
    bob.page.once("dialog", (dialog) => void dialog.accept());
    await bob.page.getByRole("button", { name: "Group options" }).click();
    await bob.page.getByRole("menuitem", { name: "Leave group" }).click();
    await expect(bob.page).toHaveURL(/\/groups$/);
    await bob.page.goto("/notifications");
    // One notice per group, the latest: adding and removing over and over can't fill his list.
    await expect(bob.page.getByText("Alice added you to Goa Trip")).toHaveCount(1);
    await expect(bob.page.getByText("Alice removed you from Goa Trip")).toHaveCount(0);
  });
});
