import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGoBack } from "../hooks/use-go-back";
import { safeLocal } from "../lib/safe-storage";

afterEach(() => vi.restoreAllMocks());

it("keeps an invite for this visit when the browser blocks storage", () => {
  const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  safeLocal.set("invite", "token");
  expect(safeLocal.get("invite")).toBe("token");
  safeLocal.remove("invite");
  expect(safeLocal.get("invite")).toBeNull();
  blocked.mockRestore();
  safeLocal.set("invite", "stored");
  expect(localStorage.getItem("invite")).toBe("stored");
  safeLocal.remove("invite");
});

describe("going back", () => {
  const open = async (visit?: string) => {
    const root = createRootRoute();
    const page = (path: string) =>
      createRoute({
        getParentRoute: () => root,
        path,
        component: function Page() {
          return <button onClick={useGoBack()}>{`Back from ${path}`}</button>;
        },
      });
    const router = createRouter({
      routeTree: root.addChildren(["/", "/friends", "/split"].map(page)),
      history: createMemoryHistory({ initialEntries: [visit ?? "/split"] }),
    });
    render(<RouterProvider router={router as never} />);
    if (visit) {
      await screen.findByRole("button");
      await router.navigate({ to: "/split" });
    }
    await userEvent.click(await screen.findByRole("button", { name: "Back from /split" }));
    return router;
  };
  it("returns to the page before", async () => {
    const visited = await open("/friends");
    await waitFor(() => expect(visited.state.location.pathname).toBe("/friends"));
  });
  it("goes home when the page was opened directly", async () => {
    const direct = await open();
    await waitFor(() => expect(direct.state.location.pathname).toBe("/"));
  });
});
