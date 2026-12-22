import { create } from 'zustand';
import type { BrandSizes } from '@/services/branding';

/**
 * Hands generated HTML (invoice/profile preview) to the preview screen.
 * With `rebuild`, the screen lets the owner resize the logo and signature live on the bill.
 */
interface PreviewState {
  html: string; title: string;
  rebuild: ((sizes: BrandSizes) => string) | null;
  set: (html: string, title?: string, rebuild?: (sizes: BrandSizes) => string) => void;
}
export const usePreview = create<PreviewState>((set) => ({
  html: '', title: 'Preview', rebuild: null,
  set: (html, title = 'Preview', rebuild) => set({ html, title, rebuild: rebuild ?? null }),
}));
