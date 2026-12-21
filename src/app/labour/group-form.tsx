import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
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
    ? { name: g.name, contact: g.contactPerson ?? '', phone: g.phone ?? '', rate: paiseToDecimal(g.defaultRatePaise), unit: g.unit, category: g.workCategory ?? '', joined: g.joinedDate ?? todayIso(), active: g.isActive, notes: g.notes ?? '', ratePer: String(g.ratePer), loadRate: g.loadingRatePaise ? paiseToDecimal(g.loadingRatePaise) : '', loadPer: String(g.loadingRatePer), loadUnit: g.loadingUnit ?? 'Trip' }
    : { name: '', contact: '', phone: '', rate: ops.defaultRatePaise ? paiseToDecimal(ops.defaultRatePaise) : '', unit: ops.defaultUnit, category: '', joined: todayIso(), active: true, notes: '', ratePer: '1', loadRate: '', loadPer: '1', loadUnit: 'Trip' });
  const set = (k: 'name' | 'contact' | 'phone' | 'rate' | 'unit' | 'category' | 'joined' | 'notes' | 'ratePer' | 'loadRate' | 'loadPer' | 'loadUnit') => (v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    const g = await run(() => saveGroup(env, { name: f.name, contactPerson: f.contact, phone: f.phone, defaultRate: f.rate, unit: f.unit, workCategory: f.category, joinedDate: f.joined, isActive: f.active, notes: f.notes, ratePer: Number(f.ratePer) || 1, loadingRate: f.loadRate, loadingRatePer: Number(f.loadPer) || 1, loadingUnit: f.loadUnit }, id));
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
      <SectionCard title="Brick making rate">
        <SegmentRow value={f.ratePer} onChange={(v) => setF({ ...f, ratePer: v })} options={[{ value: '1', label: `₹ per ${f.unit.trim() || 'unit'}` }, { value: '1000', label: `₹ per 1000 ${f.unit.trim() || 'units'}` }]} />
        <Row>
          <TextInput mode="outlined" label={`Default rate ₹ per ${f.ratePer === '1000' ? '1000 ' : ''}${f.unit.trim() || 'unit'} *`} value={f.rate} onChangeText={set('rate')} keyboardType="decimal-pad" style={{ flex: 1.4 }} />
          <TextInput mode="outlined" label="Unit *" value={f.unit} onChangeText={set('unit')} style={{ flex: 1 }} />
        </Row>
        <Text style={{ ...typo.caption }}>Taking bricks off the plywood is included in this price, so it never adds pay of its own.</Text>
      </SectionCard>
      <SectionCard title="Loading / unloading rate (optional)">
        <Row>
          <TextInput mode="outlined" label="Rate ₹" value={f.loadRate} onChangeText={set('loadRate')} keyboardType="decimal-pad" style={{ flex: 1 }} />
          <TextInput mode="outlined" label="Per" value={f.loadUnit} onChangeText={set('loadUnit')} placeholder="Trip, Ton, Brick" style={{ flex: 1 }} />
        </Row>
        <SegmentRow value={f.loadPer} onChange={(v) => setF({ ...f, loadPer: v })} options={[{ value: '1', label: `per ${f.loadUnit.trim() || 'unit'}` }, { value: '1000', label: `per 1000 ${f.loadUnit.trim() || 'units'}` }]} />
        <Text style={{ ...typo.caption }}>Used when part of the crew loads or unloads. Each entry saves the rate used at that time, so changing rates later never changes past amounts.</Text>
      </SectionCard>
      <SectionCard title="Status & notes">
        <Row style={{ justifyContent: 'space-between' }}><Text>Active</Text><Switch value={f.active} onValueChange={(v) => setF({ ...f, active: v })} /></Row>
        <TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={set('notes')} multiline />
      </SectionCard>
    </Screen>
  );
}
