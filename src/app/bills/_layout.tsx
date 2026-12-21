import { Stack } from 'expo-router';

/** Inherits the app's header styling from the root stack; just groups these screens. */
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
