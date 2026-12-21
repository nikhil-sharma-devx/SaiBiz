import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text } from 'react-native-paper';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormText, Row, Screen, SegmentRow, Button } from '@/ui/components';
import { productSchema, type ProductForm } from '@/validation/schemas';
import { useSession } from '@/state/session';
import { useAction, useDiscardGuard, useUndoable } from '@/ui/hooks';
import { deleteProduct, saveProduct, restoreProduct } from '@/services/masterData';
import { getRow } from '@/db/rowStore';
import { bpToPercent, paiseToDecimal } from '@/domain/money';
import { colors, typo } from '@/ui/theme';

export default function ProductFormScreen() {
  const { id, name, uom } = useLocalSearchParams<{ id?: string; name?: string; uom?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const { control, handleSubmit, reset, formState: { isSubmitting, isDirty } } = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    defaultValues: { name: name ?? '', description: '', hsn: '', uom: uom ?? 'Pcs', default_rate: '', gst_rate: '', tax_category: 'taxable', is_active: true, track_inventory: false },
  });
  const cat = useWatch({ control, name: 'tax_category' });

  useEffect(() => {
    if (!id) return;
    getRow(env.db, 'products', id).then((p) => p && reset({
      name: p.name as string, description: (p.description as string) ?? '', hsn: (p.hsn as string) ?? '', uom: p.uom as string,
      default_rate: paiseToDecimal(p.default_rate_paise as number), gst_rate: bpToPercent(p.gst_rate_bp as number),
      tax_category: p.tax_category as ProductForm['tax_category'], is_active: !!p.is_active, track_inventory: !!p.track_inventory,
    }));
  }, [id, env, reset]);

  const allowLeave = useDiscardGuard(isDirty);
  const submit = handleSubmit(async (v) => { if (await run(() => saveProduct(env, v, id))) { allowLeave(); router.back(); } });
  // Soft delete: past invoices keep their own copy of the product, so Undo simply brings the catalogue entry back.
  const remove = async () => {
    if (await undoable(() => deleteProduct(env, id!), () => restoreProduct(env, id!), 'Product deleted')) { allowLeave(); router.back(); }
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void submit()} loading={isSubmitting} contentStyle={{ height: 50 }}>Save product</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit product' : 'New product' }} />
      <View style={{ gap: 6 }}>
        <FormText control={control} name="name" label="Product name *" autoCapitalize="words" />
        <FormText control={control} name="description" label="Description" multiline />
        <FormText control={control} name="hsn" label="HSN / ACS code" keyboardType="number-pad" maxLength={8} />
        <FormText control={control} name="uom" label="Unit of measurement (Pcs, Sq.Ft, …)" />
        <FormText control={control} name="default_rate" label="Default rate (₹) per unit" keyboardType="decimal-pad" />
        <Text style={{ color: colors.muted, ...typo.caption }}>Tax treatment</Text>
        <Controller control={control} name="tax_category" render={({ field }) => (
          <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'taxable', label: 'Taxable' }, { value: 'zero_rated', label: 'Zero rated' }, { value: 'exempt', label: 'Exempt' }]} />
        )} />
        {cat === 'taxable' ? <FormText control={control} name="gst_rate" label="GST rate % *  (you decide; nothing is assumed)" keyboardType="decimal-pad" /> : null}
        <Controller control={control} name="is_active" render={({ field }) => (
          <Row style={{ justifyContent: 'space-between' }}><Text>Active (shown when creating invoices)</Text><Switch value={field.value} onValueChange={field.onChange} /></Row>
        )} />
        <Controller control={control} name="track_inventory" render={({ field }) => (
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ flex: 1 }}>Track stock for this product (needs Inventory enabled in Business profile)</Text><Switch value={field.value} onValueChange={field.onChange} /></Row>
        )} />
        <Text style={{ color: colors.muted, ...typo.caption }}>Changing a product never changes invoices you already issued: each invoice keeps its own copy of the description, rate, HSN and tax.</Text>
        {id ? <Button textColor={colors.red} onPress={remove}>Delete product</Button> : null}
      </View>
    </Screen>
  );
}

