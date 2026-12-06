import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import "@fontsource/plus-jakarta-sans";
import "@fontsource/rubik";
import "@fontsource/red-hat-mono";
import { routeTree } from "./routeTree.gen";
import { queryClient } from "./lib/api-client";
import "@bill-splitter/ui/globals.css";
import "./index.css";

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
