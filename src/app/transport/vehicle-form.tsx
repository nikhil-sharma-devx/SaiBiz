import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { useAction, useDbQuery, useUndoable, confirm } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { deleteVehicle, restoreVehicle, saveVehicle } from '@/services/transportService';
import { getVehicle, type VehicleRow } from '@/repos/transportQueries';
import { VEHICLE_TYPES, type OwnerType, type VehicleType } from '@/domain/transport';
import { milliToDecimal } from '@/domain/money';
import { colors, typo } from '@/ui/theme';

export default function VehicleFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => ({ v: id ? await getVehicle(db, id) : null }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <VehicleForm id={id} v={data.v} />;
}

function VehicleForm({ id, v }: { id?: string; v: VehicleRow | null }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const [f, setF] = useState({
    type: (v?.vehicleType ?? 'truck') as VehicleType, reg: v?.registrationNo ?? '', cap: v?.capacityMilli ? milliToDecimal(v.capacityMilli) : '', unit: v?.capacityUnit ?? 'Ton',
    owner: (v?.ownerType ?? 'own') as OwnerType, tName: v?.transporterName ?? '', tPhone: v?.transporterPhone ?? '', active: v?.isActive ?? true, notes: v?.notes ?? '',
  });
  const save = async () => {
    const ok = await run(() => saveVehicle(env, { vehicleType: f.type, registrationNo: f.reg, capacity: f.cap, capacityUnit: f.unit, ownerType: f.owner, transporterName: f.tName, transporterPhone: f.tPhone, isActive: f.active, notes: f.notes }, id));
    if (ok) router.back();
  };
  const remove = async () => {
    if (!id || !(await confirm('Remove this vehicle?', 'Past trips keep its name. You can undo right after.', 'Remove', true))) return;
    if (await undoable(() => deleteVehicle(env, id), () => restoreVehicle(env, id), 'Vehicle removed')) router.back();
  };
  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save vehicle</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit vehicle' : 'New vehicle' }} />
      <SectionCard title="Vehicle">
        <SegmentRow value={f.type} onChange={(t) => setF({ ...f, type: t })} options={VEHICLE_TYPES} />
        <TextInput mode="outlined" label="Vehicle number (e.g. RJ14 GA 1234)" value={f.reg} onChangeText={(x) => setF({ ...f, reg: x })} autoCapitalize="characters" />
        <Row>
          <TextInput mode="outlined" label="Capacity" value={f.cap} onChangeText={(x) => setF({ ...f, cap: x })} keyboardType="decimal-pad" style={{ flex: 1.3 }} />
          <TextInput mode="outlined" label="Unit" value={f.unit} onChangeText={(x) => setF({ ...f, unit: x })} style={{ flex: 1 }} />
        </Row>
      </SectionCard>
      <SectionCard title="Owner">
        <SegmentRow value={f.owner} onChange={(o) => setF({ ...f, owner: o })} options={[{ value: 'own', label: 'Our own' }, { value: 'hired', label: 'Hired transporter' }]} />
        {f.owner === 'hired' ? (
          <>
            <TextInput mode="outlined" label="Transporter / owner name *" value={f.tName} onChangeText={(x) => setF({ ...f, tName: x })} autoCapitalize="words" />
            <TextInput mode="outlined" label="Mobile" value={f.tPhone} onChangeText={(x) => setF({ ...f, tPhone: x })} keyboardType="phone-pad" />
          </>
        ) : <Text style={{ color: colors.muted, ...typo.caption }}>Own vehicle: running costs (driver, diesel) can still be entered as the trip cost.</Text>}
      </SectionCard>
      <SectionCard title="Status & notes">
        <Row style={{ justifyContent: 'space-between' }}><Text>Active</Text><Switch value={f.active} onValueChange={(a) => setF({ ...f, active: a })} /></Row>
        <TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={(x) => setF({ ...f, notes: x })} multiline />
      </SectionCard>
      {id ? <Button mode="outlined" textColor={colors.red} onPress={() => void remove()}>Remove vehicle</Button> : null}
    </Screen>
  );
}
