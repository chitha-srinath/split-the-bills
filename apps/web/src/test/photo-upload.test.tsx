import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useAddBillPhoto } from "../lib/api-client";
import { toRequest } from "./fetch-call";

afterEach(() => vi.restoreAllMocks());

it("sends a receipt photo straight to photo storage, then confirms it with the API", async () => {
  const calls: Array<{ method: string; url: string; request: Request }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = toRequest(input, init);
    calls.push({ method: request.method, url: request.url, request });
    if (request.url.endsWith("/photos/upload"))
      return Response.json({
        photoId: "p1",
        upload: { url: "https://storage.example/upload", fields: { signature: "sig" } },
      });
    return Response.json({ id: "b1", photos: ["p1"] });
  });
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useAddBillPhoto(), { wrapper });
  await act(() =>
    result.current.mutateAsync({ billId: "b1", photo: "data:image/png;base64,AAAA" }),
  );

  const origin = window.location.origin;
  expect(calls.map(({ method, url }) => `${method} ${url}`)).toEqual([
    `POST ${origin}/api/bills/b1/photos/upload`,
    "POST https://storage.example/upload",
    `PUT ${origin}/api/bills/b1/photos/p1`,
  ]);
  // Fastify answers 415 to a request without a JSON body.
  for (const { request } of [calls[0]!, calls[2]!])
    expect(request.headers.get("content-type")).toContain("application/json");
});

it("gives up on a photo upload that never finishes", async () => {
  const limit = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (toRequest(input, init).url.endsWith("/photos/upload"))
      return Response.json({
        photoId: "p1",
        upload: { url: "https://storage.example/upload", fields: {} },
      });
    return new Promise((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new Error("aborted")));
      limit.abort();
    });
  });
  const client = new QueryClient();
  const { result } = renderHook(() => useAddBillPhoto(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await act(() =>
    expect(
      result.current.mutateAsync({ billId: "b1", photo: "data:image/png;base64,AAAA" }),
    ).rejects.toThrow("Could not reach Splinzu"),
  );
});
