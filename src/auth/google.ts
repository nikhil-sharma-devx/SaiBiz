import { GoogleSignin, isCancelledResponse, isErrorWithCode, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';
import { env } from '@/config/env';
import { supabase } from '@/lib/supabase';

export type GoogleSignInResult = { ok: true } | { ok: false; cancelled?: boolean; message: string };

let configured = false;
function configure(): boolean {
  if (!env?.googleWebClientId) return false;
  if (!configured) {
    // The Web client ID is the token audience; it must be listed in Supabase -> Auth -> Google -> Client IDs.
    GoogleSignin.configure({ webClientId: env.googleWebClientId });
    configured = true;
  }
  return true;
}

/**
 * Native Google sign-in (Android account sheet, no browser). The Google ID token is handed to
 * Supabase, which verifies it and issues the session; user data lives in the same Supabase project.
 */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!supabase) return { ok: false, message: 'Cloud login is not configured (missing .env).' };
  if (!configure()) return { ok: false, message: 'Google sign-in is not configured (missing EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID).' };
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Clear any cached Google account so the account chooser always shows ("switch account").
    await GoogleSignin.signOut().catch(() => undefined);
    const res = await GoogleSignin.signIn();
    if (isCancelledResponse(res)) return { ok: false, cancelled: true, message: 'Sign-in was cancelled.' };
    if (!isSuccessResponse(res) || !res.data.idToken) return { ok: false, message: 'Google did not return an ID token.' };
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: res.data.idToken });
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (e) {
    if (isErrorWithCode(e)) {
      if (e.code === statusCodes.SIGN_IN_CANCELLED) return { ok: false, cancelled: true, message: 'Sign-in was cancelled.' };
      if (e.code === statusCodes.IN_PROGRESS) return { ok: false, message: 'Sign-in is already in progress.' };
      if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return { ok: false, message: 'Google Play Services is not available on this device.' };
    }
    return { ok: false, message: (e as Error).message || 'Google sign-in failed.' };
  }
}

export async function signOutGoogle(): Promise<void> {
  if (configure()) await GoogleSignin.signOut().catch(() => undefined);
}
