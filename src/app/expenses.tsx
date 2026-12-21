import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Dialog, Portal, Text } from 'react-native-paper';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Card, EmptyState, FormText, KeyValue, Money, Row, Screen, SectionCard, SegmentRow, Fab, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { expenseSchema, type ExpenseForm } from '@/validation/schemas';
import { EXPENSE_CATEGORIES, MOVED_EXPENSE_CATEGORIES, deleteExpense, saveExpense, restoreExpense } from '@/services/masterData';
import { expenseByCategory, listExpenses } from '@/repos/queries';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { formatINR, formatIndianNumber, paiseToDecimal } from '@/domain/money';
import { isoToDate, paiseToRupees } from '@/export/excel';
import type { Plain } from '@/db/rowStore';

const PRESETS: RangePreset[] = ['this_month', 'last_month', 'this_fy', 'last_fy'];
const blank = (): ExpenseForm => ({ category: EXPENSE_CATEGORIES[0]!, description: '', amount: '', expense_date: todayIso(), payment_method: 'Cash', vendor: '', reference: '', notes: '' });

export default function Expenses() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const run = useAction();
  const undoable = useUndoable();
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const range = useMemo(() => resolveRange(preset, todayIso()), [preset]);
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const { data } = useDbQuery(async (db) => ({ list: await listExpenses(db, range), cats: await expenseByCategory(db, range) }), [preset]);
  const { control, handleSubmit, reset } = useForm<ExpenseForm>({ resolver: zodResolver(expenseSchema), defaultValues: blank() });

  const open = (e?: Plain) => {
    reset(e ? { category: e.category as string, description: (e.description as string) ?? '', amount: paiseToDecimal(e.amount_paise as number), expense_date: e.expense_date as string, payment_method: (e.payment_method as string) ?? '', vendor: (e.vendor as string) ?? '', reference: (e.reference as string) ?? '', notes: (e.notes as string) ?? '' } : blank());
    setEditing({ id: e?.id as string | undefined });
  };
  const submit = handleSubmit(async (v) => { if (await run(() => saveExpense(env, v, editing?.id))) setEditing(null); });
  const total = (data?.list ?? []).reduce((a, e) => a + (e.amount_paise as number), 0);
  const name = `Expenses_${range.from}_${range.to}`;

  const table = () => ({
    title: 'Expense report', subtitle: `${dmy(range.from)} to ${dmy(range.to)} · recorded expenses only (not audited profit)`,
    columns: [{ label: 'Date' }, { label: 'Category' }, { label: 'Vendor / details' }, { label: 'Amount', align: 'right' as const }],
    rows: (data?.list ?? []).map((e) => [dmy(e.expense_date as string), e.category as string, [e.vendor, e.description].filter(Boolean).join(' · '), formatIndianNumber(e.amount_paise as number)]),
    totalsRow: ['', '', 'Total', formatIndianNumber(total)],
  });

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Stack.Screen options={{ title: 'Expenses' }} />
        <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
        <Card style={{ marginVertical: spacing.md }}>
          <KeyValue k="Total expenses recorded" v={<Money paise={total} bold />} />
          {(data?.cats ?? []).map((c) => <KeyValue key={c.category} k={`${c.category} (${c.count})`} v={formatINR(c.total)} />)}
          <Text style={{ color: colors.muted, ...typo.caption, marginTop: 6 }}>Sales and expenses are shown separately. Sales minus these entries is not audited profit.</Text>
        </Card>
        {(data?.list ?? []).length === 0 ? <EmptyState title="No expenses in this period" action="Add expense" onAction={() => open()} /> : (data?.list ?? []).map((e) => (
          <Card key={e.id as string} onPress={() => open(e)} style={{ padding: spacing.md, marginBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{e.category as string}</Text><Money paise={e.amount_paise as number} bold /></Row>
            {MOVED_EXPENSE_CATEGORIES[e.category as string] ? <Text style={{ color: colors.orange, ...typo.caption }}>Older category. If this is also recorded in {MOVED_EXPENSE_CATEGORIES[e.category as string]}, delete one so it is not counted twice.</Text> : null}
            <Text style={{ color: colors.muted, ...typo.caption }}>{dmy(e.expense_date as string)} · {[e.vendor, e.payment_method, e.description].filter(Boolean).join(' · ')}</Text>
          </Card>
        ))}
        {(data?.list ?? []).length > 0 ? (
          <SectionCard title="Export expense report">
            <ExportBar message={`Expense report ${dmy(range.from)} to ${dmy(range.to)}: ₹${formatIndianNumber(total, false)}`}
              makePdf={async () => [await generateReportPdf(env.db, companyId, table(), name)]}
              makeXlsx={() => generateTableXlsx([{ name: 'Expenses', headers: ['Date', 'Category', 'Vendor', 'Description', 'Method', 'Reference', 'Amount'],
                rows: (data?.list ?? []).map((e) => [isoToDate(e.expense_date), String(e.category), String(e.vendor ?? ''), String(e.description ?? ''), String(e.payment_method ?? ''), String(e.reference ?? ''), paiseToRupees(e.amount_paise)] as (string | number | Date)[]),
                formats: { 0: 'date', 6: 'money' } }], name)} />
          </SectionCard>
        ) : null}
        <Text style={{ color: colors.muted, ...typo.caption, marginTop: 8 }}>Attachments (bill photos) are not implemented yet.</Text>
      </Screen>
      <Fab label="Expense" onPress={() => open()} />
      <Portal>
        <Dialog visible={!!editing} onDismiss={() => setEditing(null)} style={{ maxHeight: '92%' }}>
          <Dialog.Title>{editing?.id ? 'Edit expense' : 'New expense'}</Dialog.Title>
          <Dialog.ScrollArea style={{ paddingHorizontal: 16 }}>
            <View style={{ gap: 6, paddingVertical: 8 }}>
              <Controller control={control} name="category" render={({ field }) => {
                // An old entry keeps its old category so it can still be edited; new entries only get the current ones.
                const options = EXPENSE_CATEGORIES.includes(field.value) || !field.value ? EXPENSE_CATEGORIES : [field.value, ...EXPENSE_CATEGORIES];
                const movedTo = MOVED_EXPENSE_CATEGORIES[field.value];
                return (
                  <>
                    <SegmentRow value={field.value} onChange={field.onChange} options={options.map((c) => ({ value: c, label: c }))} />
                    {movedTo ? <Text style={{ color: colors.orange, ...typo.caption }}>This kind of cost now has its own place: {movedTo}. Record new ones there so they are not counted twice. This old entry stays as it is.</Text> : null}
                  </>
                );
              }} />
              <FormText control={control} name="amount" label="Amount ₹ *" keyboardType="decimal-pad" />
              <Controller control={control} name="expense_date" render={({ field, fieldState }) => <DateField label="Date" value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
              <FormText control={control} name="vendor" label="Vendor" />
              <FormText control={control} name="payment_method" label="Payment method" />
              <FormText control={control} name="reference" label="Reference no." />
              <FormText control={control} name="description" label="Description" multiline />
            </View>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            {editing?.id ? <Button textColor={colors.red} onPress={async () => { const eid = editing.id!; if (await undoable(() => deleteExpense(env, eid), () => restoreExpense(env, eid), 'Expense deleted')) setEditing(null); }}>Delete</Button> : null}
            <Button onPress={() => setEditing(null)}>Cancel</Button><Button mode="contained" onPress={() => void submit()}>Save</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

