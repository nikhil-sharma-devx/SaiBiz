import React, { useEffect } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen, Button } from '@/ui/components';
import { colors } from '@/ui/theme';
import { CustomerFormFields, emptyCustomer } from '@/ui/CustomerFormFields';
import { customerSchema, type CustomerForm } from '@/validation/schemas';
import { useSession } from '@/state/session';
import { toast } from '@/ui/toast';
import { useAction, useDiscardGuard } from '@/ui/hooks';
import { archiveCustomer, saveCustomer } from '@/services/masterData';
import { getRow } from '@/db/rowStore';

export default function CustomerFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { control, handleSubmit, reset, formState: { isSubmitting, isDirty } } = useForm<CustomerForm>({ resolver: zodResolver(customerSchema), defaultValues: emptyCustomer });

  useEffect(() => {
    if (!id) return;
    getRow(env.db, 'customers', id).then((c) => c && reset({
      name: c.name as string, id_type: c.id_type as CustomerForm['id_type'], id_number: (c.id_number as string) ?? '', address: (c.address as string) ?? '', state: (c.state as string) ?? '',
      state_code: (c.state_code as string) ?? '', pin_code: (c.pin_code as string) ?? '', phone: (c.phone as string) ?? '', email: (c.email as string) ?? '', notes: (c.notes as string) ?? '',
    }));
  }, [id, env, reset]);

  const allowLeave = useDiscardGuard(isDirty);
  const submit = handleSubmit(async (v) => {
    const ok = await run(() => saveCustomer(env, v, id));
    if (ok) { allowLeave(); router.back(); }
  });

  // Reversible, so no confirm dialog: archive now and offer Undo.
  const archive = async () => {
    if (!(await run(() => archiveCustomer(env, id!, true)))) return;
    allowLeave();
    router.back();
    toast('Customer archived. Invoices and ledger are kept.', { action: { label: 'Undo', onPress: () => { void run(() => archiveCustomer(env, id!, false)); } } });
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void submit()} loading={isSubmitting} contentStyle={{ height: 50 }}>Save customer</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit customer' : 'New customer' }} />
      <CustomerFormFields control={control} />
      {id ? <Button textColor={colors.red} onPress={archive} style={{ marginTop: 16 }}>Archive customer</Button> : null}
    </Screen>
  );
}

