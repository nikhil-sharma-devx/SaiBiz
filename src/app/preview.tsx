import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { IconButton, Text } from 'react-native-paper';
import { WebView } from 'react-native-webview';
import { usePreview } from '@/state/preview';
import { useSession } from '@/state/session';
import { BRAND_MAX, BRAND_MIN, BRAND_STEP, clampScale, getBranding, saveBranding, type BrandSizes } from '@/services/branding';
import { Card } from '@/ui/components';
import { colors, spacing, type } from '@/ui/theme';
import { useT } from '@/i18n';

function Stepper({ label, value, onChange }: { label: string; value: number | null; onChange: (delta: number) => void }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[type.caption, { color: colors.muted }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton icon="minus" mode="contained-tonal" size={20} disabled={value == null || value <= BRAND_MIN} onPress={() => onChange(-BRAND_STEP)} accessibilityLabel={`${label} smaller`} />
        <Text style={[type.bodyStrong, { color: colors.text, minWidth: 52, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{value == null ? '…' : `${value}%`}</Text>
        <IconButton icon="plus" mode="contained-tonal" size={20} disabled={value == null || value >= BRAND_MAX} onPress={() => onChange(BRAND_STEP)} accessibilityLabel={`${label} bigger`} />
      </View>
    </View>
  );
}

/** On-screen preview of the exact HTML that becomes the PDF. When it can be rebuilt, logo and signature are resized live and saved automatically. */
export default function Preview() {
  const { html, title, rebuild } = usePreview();
  const env = useSession((s) => s.env);
  const t = useT();
  const [sizes, setSizes] = useState<BrandSizes | null>(null);
  const [doc, setDoc] = useState(html);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!rebuild || !env) return;
    let alive = true;
    void getBranding(env.db).then((b) => { if (alive) { setSizes(b); setDoc(rebuild(b)); } });
    return () => { alive = false; };
  }, [rebuild, env]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const change = (key: keyof BrandSizes, delta: number) => {
    if (!sizes || !rebuild || !env) return;
    const next = { ...sizes, [key]: clampScale(sizes[key] + delta) };
    setSizes(next);
    setDoc(rebuild(next));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void saveBranding(env, next).then(() => useSession.getState().afterWrite()).catch(() => undefined); }, 500);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Stack.Screen options={{ title }} />
      <WebView originWhitelist={['about:*']} source={{ html: doc }} style={{ flex: 1, backgroundColor: '#fff' }} scalesPageToFit
        javaScriptEnabled={false} setSupportMultipleWindows={false} onShouldStartLoadWithRequest={(r) => r.url === 'about:blank'} />
      {rebuild ? (
        <Card style={{ margin: spacing.md, padding: spacing.sm }}>
          <View style={{ flexDirection: 'row' }}>
            <Stepper label={t('Logo size')} value={sizes?.logoScale ?? null} onChange={(d) => change('logoScale', d)} />
            <Stepper label={t('Signature size')} value={sizes?.signatureScale ?? null} onChange={(d) => change('signatureScale', d)} />
          </View>
          <Text style={[type.caption, { color: colors.muted, textAlign: 'center' }]}>{t('Changes are saved automatically and used on every bill.')}</Text>
        </Card>
      ) : null}
    </View>
  );
}
