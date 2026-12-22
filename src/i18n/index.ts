import { useCallback } from 'react';
import { create } from 'zustand';
import { HI } from './hi';

export type Lang = 'en' | 'hi';
export const LANGUAGES: { value: Lang; label: string }[] = [{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }];

interface LangState { lang: Lang; setLang(l: Lang): void }
export const useLang = create<LangState>((set) => ({ lang: 'en', setLang: (lang) => set({ lang }) }));

/** The text in the chosen language. English text is the key; anything without a translation stays English. */
export function translate(lang: Lang, text: string): string {
  return lang === 'hi' ? (HI[text] ?? text) : text;
}

/** Use inside a component: re-renders when the language changes. */
export function useT(): (text: string) => string {
  const lang = useLang((s) => s.lang);
  return useCallback((text: string) => translate(lang, text), [lang]);
}

export function parseLang(v: unknown): Lang { return v === 'hi' ? 'hi' : 'en'; }
