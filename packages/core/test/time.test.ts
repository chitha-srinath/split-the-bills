import { expect, it } from "vitest";
import { timeAgo } from "../src/index.js";

it("says yesterday only for the calendar day before", () => {
  const monday = new Date(2026, 11, 28, 9);
  const ago = (day: number, hour: number) =>
    timeAgo(new Date(2026, 11, day, hour).toISOString(), monday);
  expect(ago(28, 6)).toBe("3h");
  expect(ago(27, 8)).toBe("yesterday");
  // 47 hours earlier, but two days back.
  expect(ago(26, 10)).toBe(new Date(2026, 11, 26).toLocaleDateString());
});
