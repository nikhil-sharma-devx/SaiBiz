import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSession } from '@/state/session';
import { PrimaryButton } from '@/ui/components';
import { EASE_OUT, gradients } from '@/ui/theme';

export default function Login() {
  const signIn = useSession((s) => s.signIn);
  const [busy, setBusy] = useState(false);
  const reduced = useReducedMotion();

  // Slow idle float on the logo mark: the one place delight is allowed (seen rarely).
  const y = useSharedValue(0);
  useEffect(() => {
    if (!reduced) y.set(withRepeat(withTiming(-10, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [y, reduced]);
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }, { perspective: 800 }, { rotateX: `${-y.get() * 0.6}deg` }] }));

  const go = async () => {
    setBusy(true);
    try {
      const r = await signIn();
      if (!r.ok && r.message) Alert.alert('Sign-in failed', r.message);
    } finally { setBusy(false); }
  };

  const enter = (d: number) => FadeInDown.delay(d).duration(420).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

  return (
    <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }}>
      <View style={[s.orb, { width: 320, height: 320, borderRadius: 160, backgroundColor: '#6d5efc40', top: -90, right: -110 }]} />
      <View style={[s.orb, { width: 240, height: 240, borderRadius: 120, backgroundColor: '#22d3ee26', bottom: 40, left: -90 }]} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flex: 1, padding: 28, justifyContent: 'center', gap: 18 }}>
          <Animated.View style={[s.logo, float]}>
            <LinearGradient colors={gradients.cyan} style={StyleSheet.absoluteFill} />
            <MaterialCommunityIcons name="factory" size={40} color="#fff" />
          </Animated.View>
          <Animated.View entering={enter(80)}>
            <Text variant="displaySmall" style={{ color: '#fff', fontWeight: '800', letterSpacing: -0.5 }}>Shree Sai{'\n'}Fly Ash Industries</Text>
            <Text style={{ color: '#aab8ee', fontSize: 16, marginTop: 8 }}>Billing that works offline.</Text>
          </Animated.View>
          <Animated.View entering={enter(180)} style={{ marginTop: 28 }}>
            <PrimaryButton label="Continue with Google" icon="google" onPress={go} loading={busy} />
          </Animated.View>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  orb: { position: 'absolute' },
  logo: { width: 84, height: 84, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', shadowColor: '#22d3ee', shadowOpacity: 0.55, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
});
