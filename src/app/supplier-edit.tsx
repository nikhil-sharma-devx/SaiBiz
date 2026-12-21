import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Text, TextInput } from 'react-native-paper';
import { Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { InfoTip } from '@/ui/InfoTip';
import { colors, spacing, typo } from '@/ui/theme';
import { useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { archiveSupplier, saveSupplier, type SupplierInput } from '@/services/supplierService';
import { getRow } from '@/db/rowStore';
import { GST_STATE_CODES } from '@/domain/gst';
import type { SupplierRegistration } from '@/domain/purchaseCalc';
import { toast } from '@/ui/toast';

const BLANK: SupplierInput = { name: '', registrationType: 'registered' };
const REG: { value: SupplierRegistration; label: string }[] = [
  { value: 'registered', label: 'Registered' }, { value: 'composition', label: 'Composition' }, { value: 'unregistered', label: 'Unregistered' },
];

export default function SupplierEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [f, setF] = useState<SupplierInput>(BLANK);
  const [loaded, setLoaded] = useState(!id);
  const { data } = useDbQuery(async (db) => (id ? getRow(db, 'suppliers', id) : null), [id]);
  if (data && !loaded) {
    const s = (k: string) => (data[k] as string | null) ?? '';
    setF({
      name: s('name'), registrationType: (s('registration_type') || 'registered') as SupplierRegistration, contactPerson: s('contact_person'), phone: s('phone'), altPhone: s('alt_phone'),
      email: s('email'), address: s('address'), city: s('city'), district: s('district'), state: s('state'), stateCode: s('state_code'), pinCode: s('pin_code'), country: s('country'),
      gstin: s('gstin'), pan: s('pan'), bankName: s('bank_name'), bankAccountHolder: s('bank_account_holder'), bankAccountNumber: s('bank_account_number'),
      bankIfsc: s('bank_ifsc'), bankBranch: s('bank_branch'), notes: s('notes'),
    });
    setLoaded(true);
  }

  const set = (k: keyof SupplierInput) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const field = (k: keyof SupplierInput, label: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <TextInput mode="outlined" dense label={label} value={(f[k] as string | undefined) ?? ''} onChangeText={set(k)} {...extra} />
  );
  const stateName = f.stateCode ? GST_STATE_CODES[f.stateCode] : undefined;

  const save = async () => {
    const saved = await run(() => saveSupplier(env, f, id));
    if (saved) router.back();
  };
  const archive = async () => {
    if (!id) return;
    if (!(await run(async () => { await archiveSupplier(env, id, true); return true; }))) return;
    router.back();
    toast('Supplier archived. Existing bills and payments are unchanged.', { action: { label: 'Undo', onPress: () => { void run(async () => { await archiveSupplier(env, id, false); return true; }); } } });
  };

  return (
    <Screen footer={<Button mode="contained" onPress={save}>{id ? 'Save changes' : 'Save supplier'}</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit supplier' : 'New supplier' }} />
      <SectionCard title="Basic details">
        {field('name', 'Supplier / business name *', { autoCapitalize: 'words' })}
        <Row><Text style={{ fontWeight: '600', flex: 1 }}>Registration type</Text><InfoTip topic="supplierRegistration" /></Row>
        <SegmentRow value={f.registrationType} onChange={(v) => setF((p) => ({ ...p, registrationType: v }))} options={REG} />
        <Text style={{ color: colors.muted, ...typo.caption }}>Unregistered and composition suppliers cannot charge GST that you can claim.</Text>
      </SectionCard>
      <SectionCard title="Contact" collapsible initiallyOpen={!!id}>
        {field('contactPerson', 'Contact person')}
        <Row><View style={{ flex: 1 }}>{field('phone', 'Phone', { keyboardType: 'phone-pad' })}</View><View style={{ flex: 1 }}>{field('altPhone', 'Alternate phone', { keyboardType: 'phone-pad' })}</View></Row>
        {field('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none' })}
      </SectionCard>
      <SectionCard title="Address" collapsible initiallyOpen={!!id}>
        {field('address', 'Address', { multiline: true })}
        <Row><View style={{ flex: 1 }}>{field('city', 'City')}</View><View style={{ flex: 1 }}>{field('district', 'District')}</View></Row>
        <Row><View style={{ flex: 1 }}>{field('stateCode', 'State code', { keyboardType: 'number-pad', maxLength: 2 })}</View><View style={{ flex: 1 }}>{field('pinCode', 'PIN code', { keyboardType: 'number-pad', maxLength: 6 })}</View></Row>
        <Text style={{ color: colors.muted, ...typo.caption }}>{stateName ? `State: ${stateName}` : 'The state decides CGST + SGST (same state) or IGST (other state). It is taken from the GSTIN if you leave it blank.'}</Text>
      </SectionCard>
      <SectionCard title="Tax details" collapsible initiallyOpen={!!id}>
        {field('gstin', 'GSTIN', { autoCapitalize: 'characters', maxLength: 15 })}
        {field('pan', 'PAN', { autoCapitalize: 'characters', maxLength: 10 })}
        <Text style={{ color: colors.muted, ...typo.caption }}>Copy the GSTIN exactly from the supplier&apos;s bill. It is checked for format and checksum when you save.</Text>
      </SectionCard>
      <SectionCard title="Bank details (for paying them)" collapsible initiallyOpen={false}>
        {field('bankName', 'Bank name')}
        {field('bankAccountHolder', 'Account holder')}
        {field('bankAccountNumber', 'Account number', { keyboardType: 'number-pad' })}
        <Row><View style={{ flex: 1 }}>{field('bankIfsc', 'IFSC', { autoCapitalize: 'characters', maxLength: 11 })}</View><InfoTip topic="ifsc" /></Row>
        {field('bankBranch', 'Branch')}
      </SectionCard>
      <SectionCard title="Notes" collapsible initiallyOpen={false}>{field('notes', 'Notes', { multiline: true })}</SectionCard>
      {id ? <Button textColor={colors.red} onPress={archive} style={{ marginTop: spacing.md }}>Archive supplier</Button> : null}
    </Screen>
  );
}
