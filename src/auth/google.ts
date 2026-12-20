import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase';

WebBrowser.maybeCompleteAuthSession();

export type GoogleSignInResult = { ok: true } | { ok: false; cancelled?: boolean; message: string };

/**
 * Google sign-in through Supabase's Google OAuth provider (PKCE).
 * `prompt=select_account` always shows the Google account chooser, which is also how
 * "switch account" works. Supabase links identities that share a verified email.
 */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!supabase) return { ok: false, message: 'Cloud login is not configured (missing .env).' };
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data?.url) return { ok: false, message: error?.message ?? 'Could not start Google sign-in.' };

  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return { ok: false, cancelled: true, message: 'Sign-in was cancelled.' };

  const url = new URL(res.url);
  const providerError = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (providerError) return { ok: false, message: providerError };
  const code = url.searchParams.get('code');
  if (!code) return { ok: false, message: 'Google did not return an authorisation code.' };
  const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
  if (exErr) return { ok: false, message: exErr.message };
  return { ok: true };
}
