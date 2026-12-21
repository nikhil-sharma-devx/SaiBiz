import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, typo } from '@/ui/theme';
import { confirm, todayIso, useAction, useDbQuery, useDiscardGuard, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { deleteMaintenance, MAINTENANCE_CATEGORIES, restoreMaintenance, saveMaintenance, type MaintenanceCategory } from '@/services/maintenanceService';
import { getMaintenance, knownAssets, type MaintenanceRow } from '@/repos/costingQueries';
import { paiseToDecimal, parseRupeesToPaise } from '@/domain/money';

export default function MaintenanceFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => ({ job: id ? await getMaintenance(db, id) : null, assets: await knownAssets(db) }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <Form id={id} job={data.job} assets={data.assets} />;
}

function Form({ id, job: j, assets }: { id?: string; job: MaintenanceRow | null; assets: string[] }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const [dirty, setDirty] = useState(false);
  const allowLeave = useDiscardGuard(dirty);
  const [f, setF] = useState({
    date: j?.date ?? todayIso(), category: (j?.category ?? 'machinery') as MaintenanceCategory, asset: j?.asset ?? '', item: j?.item ?? '', vendor: j?.vendor ?? '',
    eng: j?.engineerName ?? '', phone: j?.engineerPhone ?? '', parts: j?.partsPaise ? paiseToDecimal(j.partsPaise) : '', service: j?.servicePaise ? paiseToDecimal(j.servicePaise) : '',
    paid: !!j?.paidOn, paidOn: j?.paidOn ?? todayIso(), next: j?.nextServiceDate ?? '', notes: j?.notes ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setDirty(true); setF((p) => ({ ...p, [k]: v })); };
  const total = (parseRupeesToPaise(f.parts || '0') ?? 0) + (parseRupeesToPaise(f.service || '0') ?? 0);

  const save = async () => {
    const ok = await run(() => saveMaintenance(env, { id, date: f.date, category: f.category, asset: f.asset, item: f.item, vendor: f.vendor, engineerName: f.eng, engineerPhone: f.phone, parts: f.parts, service: f.service, paidOn: f.paid ? f.paidOn : '', nextServiceDate: f.next, notes: f.notes }));
    if (ok) { allowLeave(); router.back(); }
  };
  const remove = async () => {
    if (!id || !(await confirm('Delete this job?', 'You can undo right after.', 'Delete', true))) return;
    if (await undoable(() => deleteMaintenance(env, id), () => restoreMaintenance(env, id), 'Job deleted')) { allowLeave(); router.back(); }
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save job</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit maintenance' : 'New maintenance' }} />
      <SectionCard title="What was done">
        <SegmentRow horizontal value={f.category} onChange={(c) => set('category', c)} options={MAINTENANCE_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))} />
        <TextInput mode="outlined" label="Item / work done * (e.g. Bearing replaced)" value={f.item} onChangeText={(v) => set('item', v)} />
        <TextInput mode="outlined" label="Machine / vehicle / place (e.g. Brick press 1)" value={f.asset} onChangeText={(v) => set('asset', v)} />
        {assets.length > 0 ? <Row style={{ flexWrap: 'wrap' }}>{assets.slice(0, 6).map((a) => <Button key={`p${a}`} compact onPress={() => set('asset', a)}>{a}</Button>)}</Row> : null}
        <DateField label="Date" value={f.date} onChange={(v) => set('date', v)} />
      </SectionCard>

      <SectionCard title="Cost">
        <Row>
          <TextInput mode="outlined" label="Spares / material ₹" value={f.parts} onChangeText={(v) => set('parts', v)} keyboardType="decimal-pad" style={{ flex: 1 }} />
          <TextInput mode="outlined" label="Engineer / service ₹" value={f.service} onChangeText={(v) => set('service', v)} keyboardType="decimal-pad" style={{ flex: 1 }} />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>Total</Text><Money paise={total} bold /></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text>Already paid</Text><Switch value={f.paid} onValueChange={(v) => set('paid', v)} /></Row>
        {f.paid ? <DateField label="Paid on" value={f.paidOn} onChange={(v) => set('paidOn', v)} /> : <Text style={{ color: colors.muted, ...typo.caption }}>Shown as not paid until you switch this on.</Text>}
      </SectionCard>

      <SectionCard title="Engineer / vendor">
        <TextInput mode="outlined" label="Engineer or mechanic name" value={f.eng} onChangeText={(v) => set('eng', v)} autoCapitalize="words" />
        <TextInput mode="outlined" label="Mobile" value={f.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
        <TextInput mode="outlined" label="Shop / vendor (spares bought from)" value={f.vendor} onChangeText={(v) => set('vendor', v)} autoCapitalize="words" />
      </SectionCard>

      <SectionCard title="Next service">
        <DateField label="Service due again on (optional)" value={f.next} onChange={(v) => set('next', v)} optional />
        <TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={(v) => set('notes', v)} multiline />
      </SectionCard>
      {id ? <Button mode="outlined" textColor={colors.red} onPress={() => void remove()}>Delete job</Button> : null}
      <View style={{ height: 8 }} />
    </Screen>
  );
}
