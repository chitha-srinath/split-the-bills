import { describe, expect, it } from "vitest";
import {
  groupParticipants,
  missingGroupError,
  nameSwap,
  peopleForGroup,
  selfIdentity,
  splitPreview,
  type GroupSummary,
  type SplitMode,
} from "../src/index.js";
import { typedNumber } from "../src/split-form.js";

describe("the bill form both apps share", () => {
  const me = { isSelf: (name: string) => ["Maya", "@maya"].includes(name), creatorName: "Maya" };
  const group = (members: string[], selfName?: string) => ({ members, selfName }) as GroupSummary;

  it("lists you once and first, under the name the group knows you by", () => {
    expect(groupParticipants(group(["Rohan", "@maya", "Maya"]), me)).toEqual(["@maya", "Rohan"]);
    expect(groupParticipants(group(["Rohan"]), me)).toEqual(["Maya", "Rohan"]);
    // In someone else's group, a "Maya" there is another person.
    expect(groupParticipants(group(["Maya", "Mayu"], "Mayu"), me)).toEqual(["Mayu", "Maya"]);
  });

  const preview = (mode: SplitMode, typed: Record<string, string>, amount = "200") =>
    splitPreview({
      amount,
      currency: "USD",
      participants: ["Maya", "Rohan"],
      paidBy: "Maya",
      mode,
      exact: mode === "exact" ? typed : {},
      percent: mode === "percentage" ? typed : {},
      formatAmount: String,
    });

  it("shows typed shares as typed until they add up, then as split", () => {
    const open = preview("percentage", { Rohan: "40" });
    expect(open.formError).toContain("currently 40%");
    expect([open.shareOf("Maya"), open.shareOf("Rohan")]).toEqual([0, 80]);
    const messy = preview("percentage", { Maya: "0.1", Rohan: "0.2" });
    expect(messy.formError).toContain("currently 0.3%");
    const done = preview("exact", { Maya: "10,25", Rohan: "2,25" }, "12,50");
    expect(done.formError).toBe("");
    expect(done.splits.map((s) => s.amount)).toEqual([10.25, 2.25]);
    expect(preview("exact", { Maya: "1,234" }).formError).toContain("Maya's share");
  });

  it("knows an equal split's percentages before an amount is typed", () => {
    expect(preview("equal", {}, "").percentShareOf("Rohan")).toBe(50);
    expect(preview("equal", {}).percentShareOf("Rohan")).toBe(50);
    expect(preview("exact", {}, "").percentShareOf("Rohan")).toBe(0);
  });

  it("reads plain decimal numbers only", () => {
    expect(["12.5", "12,50", " 7 ", ".5", ""].map(typedNumber)).toEqual([12.5, 12.5, 7, 0.5, 0]);
    expect(["0x10", "1e3", "0b11", "1,234"].map(typedNumber)).toEqual([NaN, NaN, NaN, NaN]);
  });

  it("refuses a group that is gone, but lets an edit keep its own group", () => {
    const id = "s-0123456789abcdef01234567";
    const shared = { id, name: "Goa", role: "member" } as GroupSummary;
    expect(missingGroupError("", [], false)).toBe("");
    expect(missingGroupError(id, [shared], false)).toBe("");
    for (const editing of [false, true])
      expect(missingGroupError(id, [], editing)).toContain("isn't available");
    expect(missingGroupError("Flat", [], false)).toContain("isn't available");
    expect(missingGroupError("Flat", [], true)).toBe("");
  });

  it("fills in a picked group's people, and gives you your own name back outside it", () => {
    const typed = {
      participants: ["Mayu", "Rohan"],
      paidBy: "Mayu",
      exact: { Mayu: "5", Rohan: "7" },
      percent: {},
    };
    const shared = group(["Mayu", "Rohan"], "Mayu");
    expect(peopleForGroup(group(["Zoya"]), shared, typed, me)).toEqual({
      participants: ["Maya", "Zoya"],
      paidBy: "Maya",
      exact: {},
      percent: {},
    });
    expect(peopleForGroup(undefined, shared, typed, me)).toEqual({
      participants: ["Maya", "Rohan"],
      paidBy: "Maya",
      exact: { Maya: "5", Rohan: "7" },
      percent: {},
    });
    expect(peopleForGroup(undefined, undefined, typed, me)).toBeNull();
  });

  it("knows you by name, @handle and You, but not by a bare handle", () => {
    const { isSelf, creatorName } = selfIdentity(" Maya ", "@mc");
    expect(["maya", "@MC", "you", "mc"].map(isSelf)).toEqual([true, true, true, false]);
    expect(creatorName).toBe("Maya");
    expect(selfIdentity(null, "@mc").creatorName).toBe("@mc");
    expect(selfIdentity(undefined, null).creatorName).toBe("You");
  });

  it("swaps your name in the people and their shares", () => {
    const swap = nameSwap("Mayu", "Maya");
    expect(["mayu", "Rohan"].map(swap.name)).toEqual(["Maya", "Rohan"]);
    expect(swap.shares({ Mayu: "5", Rohan: "7" })).toEqual({ Maya: "5", Rohan: "7" });
  });
});
