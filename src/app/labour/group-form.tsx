import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { saveGroup } from '@/services/labourService';
import { getOpsSettings, type OpsSettings } from '@/services/opsSettings';
import { getGroup, type GroupRow } from '@/repos/labourQueries';
import { paiseToDecimal } from '@/domain/money';
import { typo } from '@/ui/theme';

export default function GroupForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => ({ group: id ? await getGroup(db, id) : null, ops: await getOpsSettings(db) }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <GroupEditor id={id} group={data.group} ops={data.ops} />;
}

function GroupEditor({ id, group: g, ops }: { id?: string; group: GroupRow | null; ops: OpsSettings }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [f, setF] = useState(g
    ? { name: g.name, contact: g.contactPerson ?? '', phone: g.phone ?? '', rate: paiseToDecimal(g.defaultRatePaise), unit: g.unit, category: g.workCategory ?? '', joined: g.joinedDate ?? todayIso(), active: g.isActive, notes: g.notes ?? '' }
    : { name: '', contact: '', phone: '', rate: ops.defaultRatePaise ? paiseToDecimal(ops.defaultRatePaise) : '', unit: ops.defaultUnit, category: '', joined: todayIso(), active: true, notes: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    const g = await run(() => saveGroup(env, { name: f.name, contactPerson: f.contact, phone: f.phone, defaultRate: f.rate, unit: f.unit, workCategory: f.category, joinedDate: f.joined, isActive: f.active, notes: f.notes }, id));
    if (g) router.back();
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save group</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit labour group' : 'New labour group' }} />
      <SectionCard title="Group / contractor">
        <TextInput mode="outlined" label="Group or contractor name *" value={f.name} onChangeText={set('name')} autoCapitalize="words" />
        <TextInput mode="outlined" label="Contact person" value={f.contact} onChangeText={set('contact')} autoCapitalize="words" />
        <TextInput mode="outlined" label="Mobile" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        <TextInput mode="outlined" label="Work category (e.g. Brick making)" value={f.category} onChangeText={set('category')} />
        <DateField label="Joining date" value={f.joined} onChange={set('joined')} />
      </SectionCard>
      <SectionCard title="Pay rate">
        <Row>
          <TextInput mode="outlined" label="Default rate ₹ per unit *" value={f.rate} onChangeText={set('rate')} keyboardType="decimal-pad" style={{ flex: 1.4 }} />
          <TextInput mode="outlined" label="Unit *" value={f.unit} onChangeText={set('unit')} style={{ flex: 1 }} />
        </Row>
        <Text style={{ ...typo.caption }}>Each production entry saves the rate used at that time, so changing this later never changes past amounts.</Text>
      </SectionCard>
      <SectionCard title="Status & notes">
        <Row style={{ justifyContent: 'space-between' }}><Text>Active</Text><Switch value={f.active} onValueChange={(v) => setF({ ...f, active: v })} /></Row>
        <TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={set('notes')} multiline />
      </SectionCard>
    </Screen>
  );
}
