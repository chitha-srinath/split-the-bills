import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
// Bare fontsource imports ship weight 400 only; bold headings were being faux-bolded.
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/rubik/400.css";
import "@fontsource/rubik/500.css";
import "@fontsource/rubik/600.css";
import "@fontsource/rubik/700.css";
import "@fontsource/red-hat-mono/400.css";
import "@fontsource/red-hat-mono/500.css";
import "@fontsource/red-hat-mono/600.css";
import { routeTree } from "./routeTree.gen";
import { queryClient } from "./lib/api-client";
import { PENDING_INVITE_KEY } from "./lib/pending-invite";
import { safeLocal } from "./lib/safe-storage";
import "@bill-splitter/ui/globals.css";
import "./index.css";

// An emailed invite link survives the sign-in redirect; the Friends page offers it once signed in.
const invite = new URLSearchParams(window.location.search).get("invite");
if (invite) safeLocal.set(PENDING_INVITE_KEY, invite);

// Set up the router instance
const router = createRouter({ routeTree });

// Register the router instance for type safety
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
