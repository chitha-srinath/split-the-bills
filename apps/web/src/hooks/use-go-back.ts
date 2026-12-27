import { useRouter } from "@tanstack/react-router";

/** Back to the page before, or home when this one was opened directly (a new tab, a link). */
export function useGoBack() {
  const router = useRouter();
  return () => {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/", replace: true });
  };
}
