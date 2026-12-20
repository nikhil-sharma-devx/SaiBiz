import { z } from 'zod';

const schema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z.string().url(),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: z.string().optional(),
});

// Expo inlines EXPO_PUBLIC_* at build time, so each must be referenced literally.
const parsed = schema.safeParse({
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined,
});

/** null when .env is missing/invalid: the app shows a setup screen instead of crashing. */
export const env = parsed.success
  ? { supabaseUrl: parsed.data.EXPO_PUBLIC_SUPABASE_URL, supabaseAnonKey: parsed.data.EXPO_PUBLIC_SUPABASE_ANON_KEY, googleWebClientId: parsed.data.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID }
  : null;

export const envProblems: string[] = parsed.success ? [] : parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`);
