import { create } from "zustand";

export type ToastAction = { label: string; onClick: () => void };
export type Toast = { id: number; message: string; action?: ToastAction };

/** One app-wide success toast; a new message replaces the current one. Rendered by <Toasts />. */
export const useToastStore = create<{ toast: Toast | null }>(() => ({ toast: null }));

export const showToast = (message: string, action?: ToastAction) =>
  useToastStore.setState(({ toast }) => ({
    toast: { id: (toast?.id ?? 0) + 1, message, action },
  }));

export const dismissToast = () => useToastStore.setState({ toast: null });
