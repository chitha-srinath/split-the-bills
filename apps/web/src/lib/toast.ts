/** One app-wide success toast; a new message replaces the current one. Rendered by <Toasts />. */
export type Toast = { id: number; message: string };

let current: Toast | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function showToast(message: string) {
  current = { id: (current?.id ?? 0) + 1, message };
  emit();
}

export function dismissToast() {
  current = null;
  emit();
}

export const toastStore = {
  get: () => current,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
