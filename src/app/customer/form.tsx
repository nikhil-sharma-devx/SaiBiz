import React, { useEffect } from 'react';
import { Alert } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from 'react-native-paper';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/ui/components';
import { CustomerFormFields, emptyCustomer } from '@/ui/CustomerFormFields';
import { customerSchema, type CustomerForm } from '@/validation/schemas';
import { useSession } from '@/state/session';
import { useAction } from '@/ui/hooks';
import { archiveCustomer, saveCustomer } from '@/services/masterData';
import { getRow } from '@/db/rowStore';

export default function CustomerFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { control, handleSubmit, reset, formState: { isSubmitting } } = useForm<CustomerForm>({ resolver: zodResolver(customerSchema), defaultValues: emptyCustomer });

  useEffect(() => {
    if (!id) return;
    getRow(env.db, 'customers', id).then((c) => c && reset({
      name: c.name as string, id_type: c.id_type as CustomerForm['id_type'], id_number: (c.id_number as string) ?? '', address: (c.address as string) ?? '', state: (c.state as string) ?? '',
      state_code: (c.state_code as string) ?? '', pin_code: (c.pin_code as string) ?? '', phone: (c.phone as string) ?? '', email: (c.email as string) ?? '', notes: (c.notes as string) ?? '',
    }));
  }, [id, env, reset]);

  const submit = handleSubmit(async (v) => {
    const ok = await run(() => saveCustomer(env, v, id));
    if (ok) router.back();
  });

  const archive = () => Alert.alert('Archive customer?', 'They disappear from the list and pickers. Their invoices and ledger are kept.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Archive', style: 'destructive', onPress: async () => { if (await run(() => archiveCustomer(env, id!, true))) router.back(); } },
  ]);

  return (
    <Screen footer={<Button mode="contained" onPress={() => void submit()} loading={isSubmitting} contentStyle={{ height: 50 }}>Save customer</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit customer' : 'New customer' }} />
      <CustomerFormFields control={control} />
      {id ? <Button textColor="#c62828" onPress={archive} style={{ marginTop: 16 }}>Archive customer</Button> : null}
    </Screen>
  );
}

