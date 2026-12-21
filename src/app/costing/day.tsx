import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Loading, Row, Screen, SectionCard, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { PickerModal } from '@/ui/PickerModal';
import { colors, spacing, typo } from '@/ui/theme';
import { confirm, todayIso, useAction, useDbQuery, useDiscardGuard, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { deleteBatch, lastLooseCost, lastPurchaseRate, restoreBatch, saveBatch } from '@/services/costingService';
import { getBatch, labourBricksOnDay, looseMaterials } from '@/repos/costingQueries';
import { listProducts } from '@/repos/queries';
import { materialCostPaise } from '@/domain/costing';
import { formatINR, milliToDecimal, paiseToDecimal, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';

interface Line { key: string; id?: string; productId: string | null; name: string; unit: string; qty: string; cost: string }

export default function DayLogScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => ({ batch: id ? await getBatch(db, id) : null, products: await listProducts(db, '', true), loose: await looseMaterials(db) }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <DayForm id={id} data={data} />;
}

function DayForm({ id, data }: { id?: string; data: { batch: Awaited<ReturnType<typeof getBatch>>; products: Awaited<ReturnType<typeof listProducts>>; loose: Awaited<ReturnType<typeof looseMaterials>> } }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const b = data.batch;
  const [date, setDate] = useState(b?.date ?? todayIso());
  const [productId, setProductId] = useState<string | null>(b?.productId ?? null);
  const [productName, setProductName] = useState(b?.productName ?? '');
  const [bricks, setBricks] = useState(b ? milliToDecimal(b.bricksMilli) : '');
  const [notes, setNotes] = useState(b?.notes ?? '');
  const [lines, setLines] = useState<Line[]>((b?.materials ?? []).map((m) => ({ key: m.id, id: m.id, productId: m.productId, name: m.name, unit: m.unit, qty: milliToDecimal(m.quantityMilli), cost: paiseToDecimal(m.unitCostPaise) })));
  const [pick, setPick] = useState<null | 'brick' | 'material'>(null);
  const [custom, setCustom] = useState<null | { name: string; unit: string }>(null);
  const [dirty, setDirty] = useState(false);
  const [crewBricks, setCrewBricks] = useState(0);
  const touchedBricks = useRef(!!b);
  const allowLeave = useDiscardGuard(dirty);

  // Pre-fill the bricks made from what the crews were credited with that day, until the user types their own number.
  useEffect(() => {
    let live = true;
    void (async () => {
      const n = await labourBricksOnDay(env.db, date);
      if (!live) return;
      setCrewBricks(n);
      if (!touchedBricks.current && n > 0) setBricks(milliToDecimal(n));
    })();
    return () => { live = false; };
  }, [date, env.db]);

  const addMaterial = async (pid: string) => {
    const p = data.products.find((x) => x.id === pid);
    if (!p) return;
    if (lines.some((l) => l.productId === pid)) { setPick(null); return; }
    const rate = await lastPurchaseRate(env.db, pid);
    setDirty(true);
    setLines((ls) => [...ls, { key: pid, productId: pid, name: p.name as string, unit: (p.uom as string) ?? '', qty: '', cost: rate ? paiseToDecimal(rate) : '' }]);
    setPick(null);
  };
  const addLoose = async (name: string, unit: string, cost?: number) => {
    const n = name.trim();
    if (!n) return;
    if (lines.some((l) => !l.productId && l.name.trim().toLowerCase() === n.toLowerCase())) { setPick(null); setCustom(null); return; }
    const rate = cost ?? (await lastLooseCost(env.db, n));
    setDirty(true);
    setLines((ls) => [...ls, { key: `n:${n.toLowerCase()}`, productId: null, name: n, unit: unit.trim(), qty: '', cost: rate ? paiseToDecimal(rate) : '' }]);
    setPick(null); setCustom(null);
  };
  const upd = (key: string, patch: Partial<Line>) => { setDirty(true); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); };

  const total = lines.reduce((a, l) => {
    const q = parseQtyToMilli(l.qty || '0'); const c = parseRupeesToPaise(l.cost || '0');
    return a + (q && c !== null ? materialCostPaise(q, c) : 0);
  }, 0);

  const save = async () => {
    const ok = await run(() => saveBatch(env, { id, date, productId, productName, bricks, notes, materials: lines.map((l) => ({ id: l.id, productId: l.productId, name: l.name, unit: l.unit, quantity: l.qty, unitCost: l.cost })) }));
    if (ok) { allowLeave(); router.back(); }
  };
  const remove = async () => {
    if (!id || !(await confirm('Delete this day?', 'The materials are put back into stock. You can undo right after.', 'Delete', true))) return;
    if (await undoable(() => deleteBatch(env, id), () => restoreBatch(env, id), 'Daily record deleted')) { allowLeave(); router.back(); }
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save day</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit day' : 'Log the day' }} />
      <SectionCard title="Bricks made">
        <DateField label="Date" value={date} onChange={(v) => { setDirty(true); setDate(v); }} />
        <Button mode="outlined" icon="wall" onPress={() => setPick('brick')} style={{ alignSelf: 'flex-start' }}>{productId ? productName : 'Which brick? (optional)'}</Button>
        <TextInput mode="outlined" label="Bricks made today" value={bricks} onChangeText={(v) => { touchedBricks.current = true; setDirty(true); setBricks(v); }} keyboardType="decimal-pad" />
        {crewBricks > 0 ? <Text style={{ color: colors.muted, ...typo.caption }}>Crews were credited with {milliToDecimal(crewBricks)} bricks today. Change the number above if the count differs.</Text> : null}
      </SectionCard>

      <SectionCard title="Materials used" right={<Button compact onPress={() => setPick('material')}>+ Material</Button>}>
        {lines.length === 0 ? <Text style={{ color: colors.muted }}>Add fly ash, lime, cement, sand, anything that went into the day&apos;s bricks. Pick a product, or type any material that is not in your product list.</Text> : lines.map((l) => (
          <Card key={l.key} style={{ padding: spacing.md, gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{l.name}</Text>
              <Button compact textColor={colors.red} onPress={() => { setDirty(true); setLines((ls) => ls.filter((x) => x.key !== l.key)); }}>Remove</Button>
            </Row>
            <Row>
              <TextInput mode="outlined" dense label={`Used (${l.unit || 'units'})`} value={l.qty} onChangeText={(v) => upd(l.key, { qty: v })} keyboardType="decimal-pad" style={{ flex: 1 }} />
              <TextInput mode="outlined" dense label={`Cost ₹ per ${l.unit || 'unit'}`} value={l.cost} onChangeText={(v) => upd(l.key, { cost: v })} keyboardType="decimal-pad" style={{ flex: 1 }} />
            </Row>
            {!l.cost.trim() ? <Text style={{ color: colors.orange, ...typo.caption }}>No cost yet: this will count as ₹0 unless you enter one.</Text> : null}
          </Card>
        ))}
        {lines.length > 0 ? <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>Materials today</Text><Text style={{ fontWeight: '700' }}>{formatINR(total)}</Text></Row> : null}
        <Text style={{ color: colors.muted, ...typo.caption }}>Cost per brick only needs the quantity used and its cost. Materials that are products you track in Inventory are also taken out of stock; typed materials are costed only.</Text>
      </SectionCard>
      <SectionCard title="Notes"><TextInput mode="outlined" label="Notes (optional)" value={notes} onChangeText={(v) => { setDirty(true); setNotes(v); }} multiline /></SectionCard>
      {id ? <Button mode="outlined" textColor={colors.red} onPress={() => void remove()}>Delete this day</Button> : null}
      <View style={{ height: 8 }} />

      <PickerModal visible={pick === 'brick'} onDismiss={() => setPick(null)} title="Brick made" emptyHint="No products yet."
        items={data.products.map((p) => ({ key: p.id as string, title: p.name as string, subtitle: p.uom as string }))}
        onSelect={(k) => { const p = data.products.find((x) => x.id === k); setPick(null); if (p) { setDirty(true); setProductId(p.id as string); setProductName(p.name as string); } }} />
      <PickerModal visible={pick === 'material'} onDismiss={() => setPick(null)} title="Material used" emptyHint="Nothing saved yet. Type a material with the button below."
        extraAction={{ label: '+ Other material (type it)', onPress: () => { setPick(null); setCustom({ name: '', unit: '' }); } }}
        items={[
          ...data.loose.filter((m) => !lines.some((l) => !l.productId && l.name.trim().toLowerCase() === m.name.trim().toLowerCase())).map((m) => ({ key: `loose:${m.name}`, title: m.name, subtitle: `Typed before${m.unit ? ` · ${m.unit}` : ''}` })),
          ...data.products.filter((p) => !lines.some((l) => l.productId === p.id)).map((p) => ({ key: p.id as string, title: p.name as string, subtitle: p.uom as string })),
        ]}
        onSelect={(k) => { if (k.startsWith('loose:')) { const m = data.loose.find((x) => `loose:${x.name}` === k); if (m) void addLoose(m.name, m.unit, m.costPaise); } else void addMaterial(k); }} />
      {custom ? (
        <Portal>
          <Dialog visible onDismiss={() => setCustom(null)}>
            <Dialog.Title>Other material</Dialog.Title>
            <Dialog.Content style={{ gap: 8 }}>
              <TextInput mode="outlined" dense label="Name (e.g. Lime, Fly ash)" value={custom.name} onChangeText={(v) => setCustom({ ...custom, name: v })} autoCapitalize="words" />
              <TextInput mode="outlined" dense label="Unit (Bag, Load, Ton, Kg)" value={custom.unit} onChangeText={(v) => setCustom({ ...custom, unit: v })} />
            </Dialog.Content>
            <Dialog.Actions><Button onPress={() => setCustom(null)}>Cancel</Button><Button mode="contained" onPress={() => void addLoose(custom.name, custom.unit)}>Add</Button></Dialog.Actions>
          </Dialog>
        </Portal>
      ) : null}
    </Screen>
  );
}
