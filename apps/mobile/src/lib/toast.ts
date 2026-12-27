import { createStore } from "./store";

export type ToastAction = { label: string; onClick: () => void };
export type Toast = { id: number; message: string; action?: ToastAction; failed?: boolean };

/** One app-wide toast; a new message replaces the current one. Rendered by <Toasts />. */
export const toast = createStore<Toast | null>(null);

export const showToast = (message: string, action?: ToastAction, failed = false) =>
  toast.set({ id: (toast.get()?.id ?? 0) + 1, message, action, failed });

export const dismissToast = () => toast.set(null);
