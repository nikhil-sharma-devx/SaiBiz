import React, { useState } from 'react';
import { Stack } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { LANGUAGES, useLang, useT, type Lang } from '@/i18n';
import { colors, typo } from '@/ui/theme';
import { useAction, useDbQuery } from '@/ui/hooks';
import { notify } from '@/ui/notify';
import { useSession } from '@/state/session';
import { getOpsSettings, saveOpsSettings, settingsFromForm, type OpsSettings } from '@/services/opsSettings';
import { milliToDecimal, paiseToDecimal } from '@/domain/money';

type Flag = 'hourlyTracking' | 'shiftTracking' | 'individualAttendance' | 'linkProduction' | 'linkBilling' | 'linkTransport' | 'allowNegativeStock';

const FLAGS: { key: Flag; title: string; hint: string; group: 'Labour' | 'Inventory' }[] = [
  { key: 'individualAttendance', group: 'Labour', title: 'Individual labour attendance', hint: 'Mark each member present or absent every day. Never changes what a group is paid.' },
  { key: 'hourlyTracking', group: 'Labour', title: 'Hourly production tracking', hint: 'Adds start and end time to production entries.' },
  { key: 'shiftTracking', group: 'Labour', title: 'Shift-wise production tracking', hint: 'Adds a shift field to production entries.' },
  { key: 'linkProduction', group: 'Inventory', title: 'Production adds to stock', hint: 'A production entry for a product adds that quantity to stock.' },
  { key: 'linkBilling', group: 'Inventory', title: 'Inventory sync on new invoices', hint: 'The starting choice for the “Sync with inventory” switch on each new invoice. Syncing takes stock out when issued; cancelling puts it back. You can change it per invoice.' },
  { key: 'linkTransport', group: 'Inventory', title: 'Transport moves stock', hint: 'A delivery or incoming trip that is not tied to an invoice or purchase bill moves stock by default. Trips linked to a bill never move stock twice. You can change it per trip.' },
  { key: 'allowNegativeStock', group: 'Inventory', title: 'Allow negative stock', hint: 'Off: an invoice or stock-out larger than the stock in hand is refused with a clear message.' },
];

export default function Preferences() {
  const { data } = useDbQuery((db) => getOpsSettings(db), []);
  if (!data) return <Screen><Loading /></Screen>;
  return <SettingsForm data={data} />;
}

function SettingsForm({ data }: { data: OpsSettings }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  const pickLanguage = async (v: Lang) => { setLang(v); await run(() => saveOpsSettings(env, { language: v })); };
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [rate, setRate] = useState(data.defaultRatePaise ? paiseToDecimal(data.defaultRatePaise) : '');
  const [unit, setUnit] = useState(data.defaultUnit);
  const [low, setLow] = useState(data.lowStockMilli ? milliToDecimal(data.lowStockMilli) : '');
  const flip = (k: Flag, v: boolean) => run(() => saveOpsSettings(env, { [k]: v } as Partial<OpsSettings>));
  const saveValues = async () => {
    const ok = await run(() => saveOpsSettings(env, settingsFromForm({ defaultRate: rate, defaultUnit: unit, lowStock: low })));
    if (ok) notify('Settings saved');
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t('Preferences') }} />
      <SectionCard title={t('Language')}>
        <SegmentRow value={lang} onChange={(v) => void pickLanguage(v)} options={LANGUAGES} />
        <Text style={{ color: colors.muted, ...typo.caption }}>{t('The app language. Some screens are still shown in English.')}</Text>
      </SectionCard>
      <SectionCard title={t('Production defaults')}>
        <Row>
          <TextInput mode="outlined" dense label="Default rate ₹ per unit" value={rate} onChangeText={setRate} keyboardType="decimal-pad" style={{ flex: 1.4 }} />
          <TextInput mode="outlined" dense label="Default unit" value={unit} onChangeText={setUnit} style={{ flex: 1 }} />
        </Row>
        <Text style={{ color: colors.muted, ...typo.caption }}>Used when you create a new labour group. Each group keeps its own rate.</Text>
      </SectionCard>
      {(['Labour', 'Inventory'] as const).map((g) => (
        <SectionCard key={g} title={t(g)}>
          {FLAGS.filter((f) => f.group === g).map((f) => (
            <Row key={f.key} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Text style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>{t(f.title)}</Text>{'\n'}<Text style={{ color: colors.muted, ...typo.caption }}>{t(f.hint)}</Text></Text>
              <Switch value={data[f.key]} onValueChange={(v) => void flip(f.key, v)} />
            </Row>
          ))}
          {g === 'Inventory' ? (
            <>
              <TextInput mode="outlined" dense label="Low-stock level (alert at or below)" value={low} onChangeText={setLow} keyboardType="decimal-pad" />
              <Text style={{ color: colors.muted, ...typo.caption }}>Changing a link never alters past invoices, production or stock records; it only applies from now on.</Text>
            </>
          ) : null}
        </SectionCard>
      ))}
      <Button mode="contained" onPress={() => void saveValues()}>Save defaults and low-stock level</Button>
    </Screen>
  );
}
