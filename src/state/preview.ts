import { create } from 'zustand';

/** Hands generated HTML (invoice/profile preview) to the preview screen. */
export const usePreview = create<{ html: string; title: string; set: (html: string, title?: string) => void }>((set) => ({
  html: '', title: 'Preview', set: (html, title = 'Preview') => set({ html, title }),
}));
