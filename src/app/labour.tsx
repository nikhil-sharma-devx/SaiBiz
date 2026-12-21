import React, { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Money, Row, Screen } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { saveLabourer } from '@/services/labourService';
import { labourSummaries } from '@/repos/labourQueries';
import { formatINR } from '@/domain/money';

export default function Labour() {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { data } = useDbQuery((db) => labourSummaries(db), []);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [rate, setRate] = useState('');

  if (!data) return <Screen><Loading /></Screen>;
  const earned = data.reduce((a, l) => a + l.earnedPaise, 0);
  const paid = data.reduce((a, l) => a + l.paidPaise, 0);
  const save = async () => {
    const l = await run(() => saveLabourer(env, { name, phone, ratePerBrick: rate }));
    if (l) { setOpen(false); setName(''); setPhone(''); setRate(''); router.push(`/labour/${l.id as string}`); }
  };

  return (
    <Screen footer={<Button mode="contained" icon="plus" onPress={() => setOpen(true)}>Add labourer</Button>}>
      <Stack.Screen options={{ title: 'Labour payments' }} />
      <Row style={{ marginBottom: spacing.md }}>
        {([['Earned', earned, colors.text], ['Paid', paid, colors.green], ['To pay', earned - paid, colors.orange]] as const).map(([k, v, c]) => (
          <Card key={k} style={{ flex: 1, padding: spacing.sm }}><Text style={{ color: colors.muted, fontSize: 11 }}>{k}</Text><Money paise={v} bold color={c} /></Card>
        ))}
      </Row>
      {data.length === 0 ? (
        <Card><EmptyState title="No labourers yet" hint="Add a labourer with their rate per brick. Then record the bricks they make and the money you pay." action="Add labourer" onAction={() => setOpen(true)} /></Card>
      ) : data.map((l) => (
        <Card key={l.id} onPress={() => router.push(`/labour/${l.id}`)} style={{ marginBottom: spacing.sm, padding: spacing.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', fontSize: 15, flex: 1 }}>{l.name}</Text>
            {l.balancePaise < 0 ? <Chip label={`Advance ${formatINR(-l.balancePaise)}`} tone="blue" /> : l.balancePaise === 0 ? <Chip label="Settled" tone="green" /> : <Chip label={`To pay ${formatINR(l.balancePaise)}`} tone="orange" />}
          </Row>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{l.bricks.toLocaleString('en-IN')} bricks · earned {formatINR(l.earnedPaise)} · paid {formatINR(l.paidPaise)}{l.ratePaise ? ` · ₹${formatINR(l.ratePaise).replace('₹', '')}/brick` : ''}</Text>
        </Card>
      ))}
      <Portal>
        <Dialog visible={open} onDismiss={() => setOpen(false)}>
          <Dialog.Title>New labourer</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <TextInput mode="outlined" dense label="Name *" value={name} onChangeText={setName} autoCapitalize="words" />
            <TextInput mode="outlined" dense label="Mobile (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <TextInput mode="outlined" dense label="Rate per brick ₹" value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setOpen(false)}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
