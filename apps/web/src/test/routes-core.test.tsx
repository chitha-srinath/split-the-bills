import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(src, file), "utf8");

describe("ST-010 Stitch core routes", () => {
  it("coordinates signup profile setup and uses a local hero", () => {
    const auth = read("routes/auth.tsx");
    const hero = read("assets/auth-hero.svg");
    expect(auth).toContain("beginAuthSetup()");
    expect(auth).toContain("updateProfile({");
    expect(auth).toContain("pendingProfileRetry");
    expect(auth).toContain("Create account");
    // Stitch dropped the disabled Apple placeholder for one full-width Google button.
    expect(auth).toContain("Continue with Google");
    expect(auth).not.toContain("Apple");
    expect(hero).not.toMatch(/(?:href|src)=["']https?:|<script|data:image/i);
  });

  it("uses session-aware query factories for the dashboard", () => {
    const dashboard = read("routes/index.tsx");
    expect(dashboard).toContain("billsQueryOptions(session?.user?.id)");
    expect(dashboard).toContain("groupsQueryOptions(session?.user?.id, currency)");
    expect(dashboard).toContain("profileQueryOptions(session?.user?.id)");
    expect(dashboard).toContain("computeNetBalanceSummary");
    expect(dashboard).not.toContain('to="/scan"');
    // Stitch swapped the desktop "Add bill item" shortcut for Add group + Add friend.
    expect(dashboard).toContain('to="/groups/new"');
    expect(dashboard).toContain("<AddFriendSheet");
    expect(dashboard).toContain('to="/groups"');
    expect(dashboard).toContain("Recent groups");
  });

  it("puts the notification bell in each page header, not the side rail", () => {
    for (const route of ["index", "friends", "stats", "profile", "groups.index", "groups.$groupId"])
      expect(read(`routes/${route}.tsx`)).toContain("<PageBell />");
    expect(read("components/app-shell.tsx")).not.toContain(
      'variant={region === "desktop" ? "dropdown" : "link"}',
    );
  });

  it("lists every group with search, balance filters and sort", () => {
    const groups = read("routes/groups.index.tsx");
    expect(groups).toContain('createFileRoute("/groups/")');
    expect(groups).toContain("groupsQueryOptions(session?.user?.id, currency)");
    expect(groups).toContain('to="/groups/new"');
    for (const label of ["Owed to you", "You owe", "Settled", "Highest balance", "Most bill items"])
      expect(groups).toContain(label);
  });

  it("consumes the canonical GroupDetail contract", () => {
    const group = read("routes/groups.$groupId.tsx");
    expect(group).toContain('createFileRoute("/groups/$groupId")');
    expect(group).toContain("groupQueryOptions(session?.user?.id, groupId, currency)");
    expect(group).toContain("detail.group");
    expect(group).toContain("detail.bills");
    expect(group).toContain("detail.group.transfers");
    expect(group).toContain("Owed to you");
    expect(group).toContain("You owe");
  });
});
