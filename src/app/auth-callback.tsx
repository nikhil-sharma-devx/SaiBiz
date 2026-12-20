import { Redirect } from 'expo-router';

/**
 * Google sign-in returns to `ssfa://auth-callback?code=...`. Android also hands that link to
 * Expo Router, which would otherwise show "Unmatched route". The authorisation code itself is
 * consumed in `src/auth/google.ts`, so this screen only sends the user onward:
 * the root layout moves signed-in users to the dashboard and everyone else to the login screen.
 */
export default function AuthCallback() {
  return <Redirect href="/login" />;
}
