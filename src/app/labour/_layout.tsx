import { Stack } from 'expo-router';

/** Inherits the app's header styling from the root stack; just groups the Labour screens. */
export default function LabourLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
