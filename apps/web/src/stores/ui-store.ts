import { create } from "zustand";

type UiState = {
  newSplitOpen: boolean;
  setNewSplitOpen: (open: boolean) => void;
  openNewSplit: () => void;
  closeNewSplit: () => void;
};

export const useUiStore = create<UiState>()((set) => ({
  newSplitOpen: false,
  setNewSplitOpen: (newSplitOpen) => set({ newSplitOpen }),
  openNewSplit: () => set({ newSplitOpen: true }),
  closeNewSplit: () => set({ newSplitOpen: false }),
}));
