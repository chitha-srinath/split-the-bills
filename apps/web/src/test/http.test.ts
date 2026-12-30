import { MutationObserver, onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { billQueryOptions, queryClient } from "../lib/api-client";
import { requestJson, SIGNED_OUT_EVENT } from "../lib/http";
import { fetchCalls } from "./fetch-call";

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

const reply = (body: string | null, init?: ResponseInit) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(body, init));

it("says in plain words when the server can't be reached", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(requestJson("/api/bills")).rejects.toThrow(
    "Could not reach Splinzu. Check your connection and try again",
  );
});

it("fails an offline save at once instead of holding it in the tab", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
  onlineManager.setOnline(false);
  const save = new MutationObserver(queryClient, {
    mutationFn: () => requestJson("/api/bills", { method: "POST", body: "{}" }),
  });
  await expect(save.mutate()).rejects.toThrow("Could not reach Splinzu");
});

it("gives up on a server that never answers", async () => {
  const limit = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) =>
        init!.signal!.addEventListener("abort", () => reject(new Error("aborted"))),
      ),
  );
  const pending = requestJson("/api/bills");
  limit.abort();
  await expect(pending).rejects.toThrow("Could not reach Splinzu");
});

it("sends the session and a JSON body, and reads JSON or an empty reply", async () => {
  const fetch = reply('{"id":"b1"}');
  expect(await requestJson("/api/bills", { method: "POST", body: '{"a":1}' })).toEqual({
    id: "b1",
  });
  const [call] = await fetchCalls(fetch);
  expect(call).toMatchObject({ method: "POST", credentials: "include", body: '{"a":1}' });
  expect(call!.headers).toMatchObject({ "content-type": "application/json" });
  reply(null, { status: 204 });
  expect(await requestJson("/api/bills/b1", { method: "DELETE" })).toBeUndefined();
});

it("turns every error reply into an ApiError, and never takes a page for data", async () => {
  reply(JSON.stringify({ error: "Bad bill" }), { status: 400 });
  await expect(requestJson("/api/bills")).rejects.toMatchObject({
    name: "ApiError",
    message: "Bad bill",
    status: 400,
  });
  reply("<html>Bad gateway</html>", { status: 502, statusText: "Bad Gateway" });
  await expect(requestJson("/api/bills")).rejects.toMatchObject({
    message: "Request failed (502 Bad Gateway)",
    status: 502,
  });
  reply("<html>Welcome</html>");
  await expect(requestJson("/api/bills")).rejects.toThrow("unreadable reply");
});

it("announces an ended session on a 401 only", async () => {
  const signedOut = vi.fn();
  window.addEventListener(SIGNED_OUT_EVENT, signedOut, { once: true });
  reply("{}", { status: 500 });
  await expect(requestJson("/api/bills")).rejects.toThrow();
  expect(signedOut).not.toHaveBeenCalled();
  reply("{}", { status: 401 });
  await expect(requestJson("/api/bills")).rejects.toThrow();
  expect(signedOut).toHaveBeenCalledTimes(1);
});

it("forgets a bill once its edit form closes, so reopening loads the latest", async () => {
  reply('{"id":"b1"}');
  const client = new QueryClient();
  const options = billQueryOptions("u1", "b1");
  const close = new QueryObserver(client, options).subscribe(() => {});
  await vi.waitFor(() => expect(client.getQueryData(options.queryKey)).toEqual({ id: "b1" }));
  close();
  await vi.waitFor(() => expect(client.getQueryData(options.queryKey)).toBeUndefined());
});
