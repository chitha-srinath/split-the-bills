import { describe, expect, it } from "vitest";
import { groupMembers, sameName, type FriendEntry } from "../src/index.js";

const friend = (userId: string, name: string, handle: string | null = null) =>
  ({ id: `f-${userId}`, userId, name, handle, avatar: null }) as FriendEntry;
const form = (friends: FriendEntry[], members: string[] = [], links: Record<string, string> = {}) =>
  groupMembers({
    friends,
    creatorName: "Maya",
    isSelf: (name) => sameName(name, "Maya"),
    members,
    links,
  });

describe("groupMembers", () => {
  it("links the exact friend picked when two share a name", () => {
    const [one, two] = [friend("u1", "Sam", "@sam1"), friend("u2", "Sam", "@sam2")];
    expect(form([one, two]).resolve("Sam", two)).toEqual({
      member: "Sam (@sam2)",
      friendId: "u2",
    });
    // Typed alone, "Sam" could be either, so it gives nobody access.
    expect(form([one, two], ["Sam"]).memberLinks).toEqual([]);
    expect(form([one, two], ["Sam (@sam2)"]).memberLinks).toEqual([
      { name: "Sam (@sam2)", userId: "u2" },
    ]);
  });

  it("lets a handle win over a friend named like it, and never links the creator", () => {
    const ravi = friend("u1", "Ravi", "@ravi");
    const imposter = friend("u2", "@ravi", "@other");
    const namesake = friend("u3", "Maya", "@maya2");
    const { resolve, memberLinks } = form([imposter, ravi, namesake]);
    expect(resolve("@RAVI")).toEqual({ member: "Ravi", friendId: "u1" });
    expect(resolve("Maya", namesake)).toEqual({ member: "Maya (@maya2)", friendId: "u3" });
    expect(memberLinks).toEqual([]);
  });

  it("refuses empty, own and repeated names, a friend already tied to a name, and a full group", () => {
    const ravi = friend("u1", "Ravi");
    const tied = form([ravi], ["Bro"], { Bro: "u1" });
    expect(tied.resolve("").error).toMatch(/enter/i);
    expect(tied.resolve("maya").error).toMatch(/you're already/i);
    expect(tied.resolve("bro").error).toMatch(/already added/i);
    expect(tied.resolve("Ravi").error).toMatch(/already added/i);
    expect(tied.friendsToAdd("")).toEqual([]);
    const full = Array.from({ length: 99 }, (_, i) => `P${i}`);
    expect(form([], full).resolve("One more").error).toMatch(/up to 100/);
  });

  it("suggests matching friends, and past members who aren't friends or you", () => {
    const { friendsToAdd, pastMembers } = form([friend("u1", "Ravi"), friend("u2", "Asha")]);
    expect(friendsToAdd(" as").map((f) => f.userId)).toEqual(["u2"]);
    expect(pastMembers([{ members: ["Maya", "Ravi", "Zoya", "zoya"] }])).toEqual(["Zoya"]);
  });
});
