import React from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { Controller, type Control } from 'react-hook-form';
import { FormText, SegmentRow } from './components';
import type { CustomerForm } from '@/validation/schemas';
import { colors } from './theme';

export const emptyCustomer: CustomerForm = { name: '', id_type: 'none', id_number: '', address: '', state: '', state_code: '', pin_code: '', phone: '', email: '', notes: '' };

/** Shared by the Customers screen and the "new customer" dialog inside the invoice form. */
export function CustomerFormFields({ control }: { control: Control<CustomerForm> }) {
  return (
    <View style={{ gap: 6 }}>
      <FormText control={control} name="name" label="Customer / Buyer name *" autoCapitalize="words" />
      <Text style={{ color: colors.muted, fontSize: 12 }}>Identification (optional: GSTIN is not required for every buyer)</Text>
      <Controller control={control} name="id_type" render={({ field }) => (
        <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'none', label: 'No ID' }, { value: 'gstin', label: 'GSTIN' }, { value: 'aadhaar', label: 'Aadhaar' }]} />
      )} />
      <FormText control={control} name="id_number" label="GSTIN / Aadhaar number" autoCapitalize="characters" />
      <FormText control={control} name="phone" label="Mobile" keyboardType="phone-pad" />
      <FormText control={control} name="address" label="Address" multiline />
      <FormText control={control} name="state" label="State" autoCapitalize="words" />
      <FormText control={control} name="state_code" label="State code (e.g. 08)" keyboardType="number-pad" maxLength={2} />
      <FormText control={control} name="pin_code" label="PIN code" keyboardType="number-pad" maxLength={6} />
      <FormText control={control} name="email" label="Email" keyboardType="email-address" autoCapitalize="none" />
    </View>
  );
}
