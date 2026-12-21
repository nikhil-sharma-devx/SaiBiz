import { localDateIso } from '@/domain/localDate';
import React, { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Text } from 'react-native-paper';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Card, FormText, Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { Group, IconBadge, ListRow, SwitchRow } from '@/ui/kit';
import { colors, spacing, typo } from '@/ui/theme';
import { useAction, useDiscardGuard } from '@/ui/hooks';
import { notify } from '@/ui/notify';
import { useSession } from '@/state/session';
import { usePreview } from '@/state/preview';
import { companySchema, type CompanyForm } from '@/validation/schemas';
import { saveCompany } from '@/services/masterData';
import { getRow, type Plain } from '@/db/rowStore';
import { bpToPercent } from '@/domain/money';
import { previewFull } from '@/services/invoiceForm';
import { buildInvoiceBody, wrapDocument } from '@/export/invoiceHtml';
import { toast, toastError } from '@/ui/toast';

const s = (x: unknown) => (x == null ? '' : String(x));
const toForm = (c: Plain): CompanyForm => ({
  name: s(c.name), owner_name: s(c.owner_name), tagline: s(c.tagline), gstin: s(c.gstin), pan: s(c.pan), address_line: s(c.address_line), village: s(c.village), city: s(c.city), district: s(c.district),
  state: s(c.state), state_code: s(c.state_code), pin_code: s(c.pin_code), country: s(c.country), phone: s(c.phone), alt_phone: s(c.alt_phone), email: s(c.email), website: s(c.website),
  bank_name: s(c.bank_name), bank_branch: s(c.bank_branch), bank_account_holder: s(c.bank_account_holder), bank_account_number: s(c.bank_account_number), bank_ifsc: s(c.bank_ifsc), bank_account_type: s(c.bank_account_type),
  default_payment_type: (c.default_payment_type as 'cash' | 'credit') ?? 'cash', default_uom: s(c.default_uom), default_gst_rate: c.default_gst_rate_bp != null ? bpToPercent(c.default_gst_rate_bp as number) : '',
  invoice_footer: s(c.invoice_footer), terms: s(c.terms), payment_instructions: s(c.payment_instructions), inventory_enabled: !!c.inventory_enabled,
});

async function pickImage(maxWidth: number): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) { toastError('Photo access needed', 'Allow photo access in your phone settings to choose an image'); return null; }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (r.canceled || !r.assets[0]) return null;
  const out = await manipulateAsync(r.assets[0].uri, [{ resize: { width: maxWidth } }], { base64: true, format: SaveFormat.PNG, compress: 0.9 });
  if (!out.base64) return null;
  if (out.base64.length > 600_000) { toastError('Image too large', 'Choose a simpler or smaller image'); return null; }
  return `data:image/png;base64,${out.base64}`;
}

export default function Profile() {
  const env = useSession((x) => x.env)!;
  const companyId = useSession((x) => x.companyId)!;
  const run = useAction();
  const router = useRouter();
  const setPreview = usePreview((p) => p.set);
  const [company, setCompany] = useState<Plain | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [sign, setSign] = useState<string | null>(null);
  const { control, handleSubmit, reset, getValues, formState: { isDirty } } = useForm<CompanyForm>({ resolver: zodResolver(companySchema) });
  const [baseImages, setBaseImages] = useState<{ logo: string | null; sign: string | null }>({ logo: null, sign: null });
  useDiscardGuard(isDirty || logo !== baseImages.logo || sign !== baseImages.sign);
  const bizName = useWatch({ control, name: 'name' });

  useEffect(() => {
    getRow(env.db, 'companies', companyId).then((c) => { if (c) { setCompany(c); setLogo((c.logo_data as string) ?? null); setSign((c.signature_data as string) ?? null); setBaseImages({ logo: (c.logo_data as string) ?? null, sign: (c.signature_data as string) ?? null }); reset(toForm(c)); } }).catch((e: Error) => toastError('Could not load the profile', e.message));
  }, [env, companyId, reset]);

  const save = handleSubmit(async (v) => {
    const ok = await run(() => saveCompany(env, companyId, v, { logo_data: logo, signature_data: sign }));
    if (ok) { reset(getValues()); setBaseImages({ logo, sign }); notify('Business profile saved. New invoices use it; issued invoices keep their original details.'); }
  }, () => toast('Please fix the highlighted fields.', { tone: 'error' }));

  const preview = () => {
    const v = getValues();
    const parsed = companySchema.safeParse(v);
    const base = parsed.success ? { ...company, ...Object.fromEntries(Object.entries(v).map(([k, val]) => [k, val === '' ? null : val])) } : company;
    const full = previewFull({
      companyId, buyerName: 'Sample Customer', buyerAddress: 'Customer address line', buyerIdType: 'none', buyerStateCode: String(v.state_code || '08'), invoiceDate: localDateIso(),
      paymentType: v.default_payment_type, items: [{ name: 'Sample product', hsn: '6815', uom: v.default_uom || 'Pcs', quantityMilli: 1_000_000, ratePaise: 800, taxCategory: 'taxable', gstRateBp: 500 }],
    }, base as Plain, '1');
    setPreview(wrapDocument([buildInvoiceBody(full, 'original', { logoData: logo, signatureData: sign })]), 'Invoice preview');
    router.push('/preview');
  };

  if (!company) return <Screen><Loading /></Screen>;
  return (
    <Screen footer={<Row><Button mode="outlined" style={{ flex: 1 }} contentStyle={{ height: 52 }} onPress={preview}>Preview invoice</Button><Button mode="contained" style={{ flex: 1 }} contentStyle={{ height: 52 }} onPress={() => void save()}>Save profile</Button></Row>}>
      <Stack.Screen options={{ title: 'Business profile' }} />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }}>
        <IconBadge icon="domain" size={48} />
        <View style={{ flex: 1 }}>
          <Text style={[typo.headline, { color: colors.text }]} numberOfLines={1}>{bizName || 'Your business'}</Text>
          <Text style={[typo.caption, { color: colors.muted }]}>New invoices use the latest profile; issued invoices keep their original details.</Text>
        </View>
      </Card>

      <SectionCard title="Logo & signature">
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: colors.muted }}>Logo</Text>
            {logo ? <Image source={{ uri: logo }} style={{ width: 90, height: 90, resizeMode: 'contain', borderWidth: 1, borderColor: colors.border }} /> : <Text>None</Text>}
            <Row><Button compact mode="outlined" onPress={async () => { const i = await pickImage(400); if (i) setLogo(i); }}>{logo ? 'Change' : 'Upload'}</Button>{logo ? <Button compact textColor={colors.red} onPress={() => setLogo(null)}>Remove</Button> : null}</Row>
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: colors.muted }}>Signature</Text>
            {sign ? <Image source={{ uri: sign }} style={{ width: 120, height: 60, resizeMode: 'contain', borderWidth: 1, borderColor: colors.border }} /> : <Text>None</Text>}
            <Row><Button compact mode="outlined" onPress={async () => { const i = await pickImage(500); if (i) setSign(i); }}>{sign ? 'Change' : 'Upload'}</Button>{sign ? <Button compact textColor={colors.red} onPress={() => setSign(null)}>Remove</Button> : null}</Row>
          </View>
        </Row>
      </SectionCard>

      <SectionCard title="Business">
        <FormText control={control} name="name" label="Business name *" autoCapitalize="words" />
        <FormText control={control} name="owner_name" label="Owner / Proprietor" autoCapitalize="words" />
        <FormText control={control} name="tagline" label="Tagline (shown under the name, e.g. MANUFACTURES: …)" multiline />
        <FormText control={control} name="gstin" label="GSTIN" autoCapitalize="characters" maxLength={15} />
        <FormText control={control} name="pan" label="PAN" autoCapitalize="characters" maxLength={10} />
      </SectionCard>

      <SectionCard title="Address & contact" collapsible>
        <FormText control={control} name="address_line" label="Address" multiline />
        <FormText control={control} name="village" label="Village" />
        <FormText control={control} name="city" label="City" />
        <FormText control={control} name="district" label="District" />
        <Row><View style={{ flex: 2 }}><FormText control={control} name="state" label="State" /></View><View style={{ flex: 1 }}><FormText control={control} name="state_code" label="State code" keyboardType="number-pad" maxLength={2} /></View></Row>
        <FormText control={control} name="pin_code" label="PIN code" keyboardType="number-pad" maxLength={6} />
        <FormText control={control} name="country" label="Country" />
        <FormText control={control} name="phone" label="Contact number" keyboardType="phone-pad" />
        <FormText control={control} name="alt_phone" label="Alternate number" keyboardType="phone-pad" />
        <FormText control={control} name="email" label="Email" keyboardType="email-address" autoCapitalize="none" />
        <FormText control={control} name="website" label="Website" autoCapitalize="none" />
      </SectionCard>

      <SectionCard title="Bank details" collapsible>
        <FormText control={control} name="bank_name" label="Bank name" />
        <FormText control={control} name="bank_branch" label="Branch" />
        <FormText control={control} name="bank_account_holder" label="Account holder" />
        <FormText control={control} name="bank_account_number" label="Account number" keyboardType="number-pad" />
        <FormText control={control} name="bank_ifsc" label="IFSC" autoCapitalize="characters" maxLength={11} />
        <FormText control={control} name="bank_account_type" label="Account type (Current / Savings)" />
      </SectionCard>

      <SectionCard title="Invoice settings" collapsible>
        <Group><ListRow icon="numeric" title="Invoice numbering" subtitle="Prefix, starting number, manual or automatic" onPress={() => router.push('/numbering')} /></Group>
        <Text style={{ color: colors.muted, ...typo.caption }}>Default payment type</Text>
        <Controller control={control} name="default_payment_type" render={({ field }) => <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'cash', label: 'Cash' }, { value: 'credit', label: 'Credit' }]} />} />
        <FormText control={control} name="default_uom" label="Default unit (UOM)" />
        <FormText control={control} name="default_gst_rate" label="Default GST % for new items (optional)" keyboardType="decimal-pad" />
        <FormText control={control} name="terms" label="Terms and conditions (one per line)" multiline />
        <FormText control={control} name="payment_instructions" label="Payment instructions" multiline />
        <FormText control={control} name="invoice_footer" label="Invoice footer" multiline />
        <Controller control={control} name="inventory_enabled" render={({ field }) => (
          <Group><SwitchRow icon="warehouse" title="Inventory tracking" subtitle={field.value ? 'On: stock changes with billing and production' : 'Off: stock is not tracked'} value={field.value} onValueChange={field.onChange} /></Group>
        )} />
      </SectionCard>
    </Screen>
  );
}
