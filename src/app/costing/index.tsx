import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Card, EmptyState, Fab, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { presetRange, RANGE_OPTIONS, type RangeKey } from '@/ui/dateRange';
import { brickCosting, listBatches } from '@/repos/costingQueries';
import { COST_KEYS, computeCosting, perBrickText, type CostKey } from '@/domain/costing';
import { formatINR, milliToDecimal, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';

export default function BrickCostingScreen() {
  const router = useRouter();
  const today = todayIso();
  const [key, setKey] = useState<RangeKey>('month');
  const [custom, setCustom] = useState({ from: presetRange('month', today).from, to: today });
  const [include, setInclude] = useState<CostKey[]>(COST_KEYS.filter((c) => c.defaultOn).map((c) => c.key));
  const [bricksText, setBricksText] = useState('');
  const [sellText, setSellText] = useState('');
  const r = key === 'custom' ? custom : presetRange(key, today);
  const valid = r.from <= r.to;
  const { data } = useDbQuery(async (db) => (valid ? { c: await brickCosting(db, r.from, r.to), batches: await listBatches(db, r.from, r.to) } : null), [r.from, r.to, valid]);

  const typedBricks = bricksText.trim() ? parseQtyToMilli(bricksText) : null;
  const typedSell = sellText.trim() ? parseRupeesToPaise(sellText) : null;
  const toggle = (k: CostKey) => setInclude((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  return (
    <>
    <Screen>
      <Stack.Screen options={{ title: 'Brick costing' }} />
      <SegmentRow horizontal value={key} onChange={setKey} options={RANGE_OPTIONS} />
      {key === 'custom' ? (
        <Row>
          <View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View>
          <View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View>
        </Row>
      ) : <Text style={{ color: colors.muted, ...typo.caption }}>{dmy(r.from)} to {dmy(r.to)}</Text>}
      {!valid ? <Text style={{ color: colors.red }}>The end date must be after the start date.</Text> : null}
      {!data ? (valid ? <Loading /> : null) : (() => {
        const { c, batches } = data;
        const bricks = typedBricks && typedBricks > 0 ? typedBricks : c.bricksMilli;
        const sell = typedSell && typedSell > 0 ? typedSell : c.sellPerThousand;
        const res = computeCosting({ costs: c.costs, include, bricksMilli: bricks, sellPerThousand: sell });
        const anySpend = COST_KEYS.some((k) => c.costs[k.key] > 0);
        return (
          <>
            <Card style={{ padding: spacing.lg, gap: 6, backgroundColor: colors.blueBg }}>
              <Text style={{ color: colors.muted, ...typo.caption }}>One brick costs you</Text>
              <Text style={{ ...typo.display, color: colors.accentDark }}>{bricks > 0 ? `₹${perBrickText(res.costPerThousand)}` : '—'}</Text>
              <Text style={{ ...typo.body }}>
                {bricks > 0 ? `${res.costPerThousand !== null ? formatINR(res.costPerThousand) : '—'} per 1000 · ` : ''}{formatINR(res.totalPaise)} spent over {bricks > 0 ? `${milliToDecimal(bricks)} bricks` : 'no bricks yet'}
              </Text>
              {res.marginPerThousand !== null ? (
                <Text style={{ fontWeight: '700', color: res.marginPerThousand >= 0 ? colors.green : colors.red }}>
                  Selling at {formatINR(sell ?? 0)} per 1000: {res.marginPerThousand >= 0 ? 'profit' : 'loss'} {formatINR(Math.abs(res.marginPerThousand))} per 1000{res.marginPercent !== null ? ` (${res.marginPercent}%)` : ''}
                </Text>
              ) : <Text style={{ color: colors.muted, ...typo.caption }}>Enter a selling price below, or issue invoices for these bricks, to see the profit.</Text>}
            </Card>

            <SectionCard title="1 · How many bricks">
              <Row style={{ justifyContent: 'space-between' }}><Text>From your daily records</Text><Text style={{ fontWeight: '700' }}>{milliToDecimal(c.bricksMilli) || '0'}</Text></Row>
              <TextInput mode="outlined" dense label="Or type the bricks made (overrides the records)" value={bricksText} onChangeText={setBricksText} keyboardType="decimal-pad" />
              {c.labourBricksMilli !== c.bricksMilli ? <Text style={{ color: colors.orange, ...typo.caption }}>Crews were credited with {milliToDecimal(c.labourBricksMilli)} bricks in this period, the daily records add up to {milliToDecimal(c.bricksMilli)}. Check both are filled in for every day, or type the correct number above.</Text> : null}
            </SectionCard>

            <SectionCard title="2 · What counts as the cost">
              {!anySpend ? <Text style={{ color: colors.muted }}>Nothing recorded in this period yet.</Text> : null}
              {COST_KEYS.map((k) => {
                const p = res.parts.find((x) => x.key === k.key)!;
                return (
                  <Row key={k.key} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700' }}>{k.label}</Text>
                      <Text style={{ color: colors.muted, ...typo.caption }}>{c.costs[k.key] > 0 ? `${p.perThousand !== null ? `${formatINR(p.perThousand)} per 1000 · ` : ''}${k.hint}` : `${k.hint} · none recorded`}</Text>
                    </View>
                    <Money paise={c.costs[k.key]} bold />
                    <Switch value={include.includes(k.key)} onValueChange={() => toggle(k.key)} />
                  </Row>
                );
              })}
              <Row>
                <Button compact icon="flash-outline" onPress={() => router.push('/bills')}>Electricity bills</Button>
                <Button compact icon="wrench-outline" onPress={() => router.push('/maintenance')}>Maintenance</Button>
              </Row>
            </SectionCard>

            <SectionCard title="3 · Selling price">
              <Row style={{ justifyContent: 'space-between' }}><Text>From invoices (before GST)</Text>{c.sellPerThousand !== null ? <Text style={{ fontWeight: '700' }}>{formatINR(c.sellPerThousand)} per 1000</Text> : <Text style={{ color: colors.muted }}>No sales in this period</Text>}</Row>
              <TextInput mode="outlined" dense label="Or type a selling price ₹ per 1000" value={sellText} onChangeText={setSellText} keyboardType="decimal-pad" />
            </SectionCard>

            {c.materials.length > 0 ? (
              <SectionCard title="Materials used">
                {c.materials.map((m) => (
                  <Row key={m.productId ?? m.name} style={{ justifyContent: 'space-between' }}>
                    <Text style={{ flex: 1 }}>{m.name} <Text style={{ color: colors.muted, ...typo.caption }}>· {milliToDecimal(m.quantityMilli)} {m.unit}</Text></Text>
                    <Money paise={m.costPaise} />
                  </Row>
                ))}
              </SectionCard>
            ) : null}

            <SectionCard title={`Daily records · ${batches.length}`}>
              {batches.length === 0 ? <EmptyState title="No days logged in this period" hint="At the end of each day, log the bricks made and the materials used." action="Log today" onAction={() => router.push('/costing/day')} /> : batches.map((b) => (
                <Card key={b.id} onPress={() => router.push(`/costing/day?id=${b.id}`)} style={{ padding: spacing.md, gap: 2 }}>
                  <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{dmy(b.date)}</Text><Text>{milliToDecimal(b.bricksMilli)} bricks</Text></Row>
                  <Text style={{ color: colors.muted, ...typo.caption }} numberOfLines={1}>{b.materials.map((m) => `${m.name} ${milliToDecimal(m.quantityMilli)}`).join(' · ') || 'No materials entered'} · {formatINR(b.materialsPaise)}</Text>
                </Card>
              ))}
            </SectionCard>
          </>
        );
      })()}
      <View style={{ height: 90 }} />
    </Screen>
    <Fab label="Log day" icon="plus" onPress={() => router.push('/costing/day')} />
    </>
  );
}
