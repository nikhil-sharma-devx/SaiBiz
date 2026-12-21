import { toast } from '@/ui/toast';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Dialog, Portal, Text } from 'react-native-paper';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormText, SegmentRow, Button } from './components';
import { DateField } from './DateField';
import { paymentSchema, type PaymentForm } from '@/validation/schemas';
import { todayIso, useAction } from './hooks';
import { useSession } from '@/state/session';
import { recordPayment } from '@/services/invoiceService';
import { formatINR, paiseToDecimal, parseRupeesToPaise } from '@/domain/money';
import { colors } from './theme';

export function PaymentDialog({ invoiceId, outstandingPaise, visible, onDismiss, methods }: { invoiceId: string; outstandingPaise: number; visible: boolean; onDismiss: () => void; methods: string[] }) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { control, handleSubmit, reset, setValue } = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: paiseToDecimal(outstandingPaise), date: todayIso(), method: methods[0] ?? 'Cash', reference: '', notes: '' },
  });
  // Keyed on the method names, not the array: a parent re-render (background sync) must not wipe what the user is typing.
  const methodKey = methods.join('|');
  useEffect(() => { if (visible) reset({ amount: paiseToDecimal(outstandingPaise), date: todayIso(), method: methods[0] ?? 'Cash', reference: '', notes: '' }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, outstandingPaise, methodKey, reset]);

  const submit = handleSubmit(async (v) => {
    const amt = parseRupeesToPaise(v.amount) ?? 0;
    if (amt > outstandingPaise) { setValue('amount', paiseToDecimal(outstandingPaise)); toast('That is more than the balance, so the amount was set to what is left. Check it and save again.', { tone: 'error' }); return; }
    const ok = await run(() => recordPayment(env, { invoiceId, amountPaise: amt, date: v.date, method: v.method, reference: v.reference, notes: v.notes }));
    if (ok) onDismiss();
  });

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss}>
        <Dialog.Title>Record payment</Dialog.Title>
        <Dialog.ScrollArea style={{ paddingHorizontal: 16, maxHeight: 460 }}>
          <View style={{ gap: 6, paddingVertical: 8 }}>
            <Text style={{ color: colors.muted }}>Outstanding: {formatINR(outstandingPaise)}</Text>
            <FormText control={control} name="amount" label="Amount received ₹" keyboardType="decimal-pad" />
            <Controller control={control} name="date" render={({ field, fieldState }) => <DateField label="Payment date" value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
            <Controller control={control} name="method" render={({ field }) => <SegmentRow value={field.value} onChange={field.onChange} options={methods.map((m) => ({ value: m, label: m }))} />} />
            <FormText control={control} name="reference" label="Transaction / cheque reference" />
            <FormText control={control} name="notes" label="Notes" multiline />
          </View>
        </Dialog.ScrollArea>
        <Dialog.Actions><Button onPress={onDismiss}>Cancel</Button><Button mode="contained" onPress={() => void submit()}>Save payment</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
