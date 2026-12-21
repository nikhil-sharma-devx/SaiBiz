import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { Switch, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Money, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { toast, toastError } from '@/ui/toast';
import { useSession } from '@/state/session';
import { remindersEnabled, setReminders } from '@/services/reminders';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { moneyToPay } from '@/repos/ownerQueries';
import { PAY_KIND_LABEL, payBucket, summarisePay, type PayBucket } from '@/domain/ownerMoney';

type Filter = 'all' | 'overdue' | 'soon';
const SECTIONS: { bucket: PayBucket; title: string }[] = [
  { bucket: 'overdue', title: 'Overdue' }, { bucket: 'soon', title: 'Due this week' }, { bucket: 'later', title: 'Later' }, { bucket: 'open', title: 'No deadline set' },
];

export default function MoneyToPay() {
  const router = useRouter();
  const today = todayIso();
  const [filter, setFilter] = useState<Filter>('all');
  const env = useSession((s) => s.env)!;
  const { data: items } = useDbQuery((db) => moneyToPay(db, today), []);
  const { data: on, reload } = useDbQuery((db) => remindersEnabled(db), []);
  if (!items) return <Screen><Loading /></Screen>;
  const flip = async (v: boolean) => {
    try {
      const r = await setReminders(env, v);
      if (r.denied) toast('Notifications are blocked. Allow them for this app in your phone settings.', { tone: 'info' });
      else toast(r.enabled ? 'Reminders on. You will be told at 9 am when something is due.' : 'Reminders off.');
      reload();
    } catch (e) { toastError('Could not change reminders', (e as Error).message); }
  };
  const sum = summarisePay(items, today);
  const shown = items.filter((i) => filter === 'all' || payBucket(i.dueDate, today) === filter);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Money to pay' }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {([['Total to pay', <Money key="a" paise={sum.totalPaise} bold size={18} />], ['Overdue', <Money key="b" paise={sum.overduePaise} bold size={18} color={sum.overduePaise ? colors.red : colors.text} />],
          ['Due this week', <Money key="c" paise={sum.soonPaise} bold size={18} color={sum.soonPaise ? colors.orange : colors.text} />]] as [string, React.ReactNode][]).map(([k, v]) => (
          <Card key={k} style={{ flexBasis: '31%', flexGrow: 1, padding: spacing.md, gap: 2 }}><Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>{v}</Card>
        ))}
      </View>
      <Card style={{ padding: spacing.md }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>Remind me on my phone</Text>{'\n'}<Text style={{ color: colors.muted, ...typo.caption }}>9 am on the day a payment is due, and every morning while something is overdue.</Text></Text>
          <Switch value={!!on} onValueChange={(v) => void flip(v)} />
        </Row>
      </Card>
      {sum.byKind.length > 0 ? <Row style={{ flexWrap: 'wrap' }}>{sum.byKind.map((k) => <Chip key={k.kind} label={`${PAY_KIND_LABEL[k.kind]} ${k.count}`} tone="gray" />)}</Row> : null}
      <SegmentRow value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'overdue', label: 'Overdue' }, { value: 'soon', label: 'This week' }]} />
      {shown.length === 0 ? <EmptyState title={items.length === 0 ? 'Nothing to pay' : 'Nothing here'} hint="Unpaid supplier bills, transport, electricity, maintenance and crew wages appear here, most urgent first." /> : SECTIONS.map(({ bucket, title }) => {
        const rows = shown.filter((i) => payBucket(i.dueDate, today) === bucket);
        if (rows.length === 0) return null;
        return (
          <SectionCard key={bucket} title={`${title} · ${rows.length}`}>
            {rows.map((i) => (
              <Card key={i.key} onPress={() => router.push(i.href as Href)} style={{ padding: spacing.md, gap: 2 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text numberOfLines={1} style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{i.title}</Text>
                  <Money paise={i.amountPaise} bold color={bucket === 'overdue' ? colors.red : colors.text} />
                </Row>
                <Text numberOfLines={1} style={{ color: bucket === 'overdue' ? colors.red : colors.muted, ...typo.caption }}>
                  {PAY_KIND_LABEL[i.kind]}{i.subtitle ? ` · ${i.subtitle}` : ''}{i.dueDate ? ` · ${bucket === 'overdue' ? 'was due' : 'due'} ${dmy(i.dueDate)}` : ''}
                </Text>
              </Card>
            ))}
          </SectionCard>
        );
      })}
    </Screen>
  );
}
