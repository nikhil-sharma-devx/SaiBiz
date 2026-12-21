import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSession } from '@/state/session';
import { PrimaryButton } from '@/ui/components';
import { EASE_OUT, colors, radius, typo } from '@/ui/theme';
import { toastError } from '@/ui/toast';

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
      if (!r.ok && r.message) toastError('Sign-in failed', r.message);
    } finally { setBusy(false); }
  };

  const enter = (d: number) => FadeInDown.delay(d).duration(420).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flex: 1, padding: 28, justifyContent: 'center', gap: 18 }}>
          <Animated.View style={[s.logo, float]}>
            <MaterialCommunityIcons name="factory" size={40} color={colors.heroText} />
          </Animated.View>
          <Animated.View entering={enter(80)}>
            <Text variant="displaySmall" style={{ color: colors.text, fontWeight: '700', letterSpacing: -0.6 }}>Shree Sai{'\n'}Fly Ash Industries</Text>
            <Text style={{ color: colors.muted, ...typo.headline, marginTop: 8 }}>Billing that works offline.</Text>
          </Animated.View>
          <Animated.View entering={enter(180)} style={{ marginTop: 28 }}>
            <PrimaryButton label="Continue with Google" icon="google" onPress={go} loading={busy} />
          </Animated.View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  logo: { width: 84, height: 84, borderRadius: radius.xl, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
