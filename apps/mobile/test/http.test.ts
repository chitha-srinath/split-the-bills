// What the phone app tells the user when a request fails.
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));

import { ApiError, OFFLINE_TEXT, requestJson, setSignedOutHandler } from "../src/lib/http";

afterEach(() => vi.unstubAllGlobals());
const reply = (body: string, init?: ResponseInit) =>
  vi.stubGlobal("fetch", async () => new Response(body, init));
const failure = () => requestJson("/api/bills").catch((error: unknown) => error);

it("says it couldn't reach the server, and that is not a refusal", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Network request failed");
  });
  const error = await failure();
  expect(error).toMatchObject({ message: OFFLINE_TEXT });
  // Screens read an ApiError as "the server answered"; a lost reply must stay open.
  expect(error).not.toBeInstanceOf(ApiError);
});

it("turns error replies into an ApiError with the server's words, or the status", async () => {
  reply(JSON.stringify({ error: "Bad bill" }), { status: 400 });
  expect(await failure()).toMatchObject({ name: "ApiError", message: "Bad bill", status: 400 });
  reply("<html>Oops</html>", { status: 500 });
  const error = await failure();
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ message: "Request failed with status 500", status: 500 });
});

it("never takes a page for data", async () => {
  reply("<html>Welcome</html>");
  expect(await failure()).toMatchObject({ message: expect.stringContaining("unreadable reply") });
});

it("reports an ended session on a 401 only", async () => {
  const signedOut = vi.fn();
  setSignedOutHandler(signedOut);
  reply("{}", { status: 500 });
  await failure();
  expect(signedOut).not.toHaveBeenCalled();
  reply("{}", { status: 401 });
  await failure();
  expect(signedOut).toHaveBeenCalledTimes(1);
});
