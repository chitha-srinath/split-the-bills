import { afterEach, expect, it, vi } from "vitest";
import { http } from "../lib/http";

afterEach(() => {
  vi.restoreAllMocks();
});

it("says in plain words when the server can't be reached", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(http.get("/api/bills")).rejects.toThrow(
    "Could not reach Splinzu. Check your connection and try again",
  );
});
