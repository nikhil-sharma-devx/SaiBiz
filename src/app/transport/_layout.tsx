import { Stack } from 'expo-router';

/** Inherits the app's header styling from the root stack; just groups the Transport screens. */
export default function TransportLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
