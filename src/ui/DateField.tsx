import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { HelperText, Text, TextInput } from 'react-native-paper';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { colors } from './theme';
import { dmy } from './hooks';

const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(); };

export function DateField({ label, value, onChange, error, optional, minimumDate }: { label: string; value: string; onChange: (iso: string) => void; error?: string; optional?: boolean; minimumDate?: Date }) {
  const [open, setOpen] = useState(false);
  const handle = (e: DateTimePickerEvent, d?: Date) => {
    setOpen(false);
    if (e.type === 'set' && d) onChange(toIso(d));
  };
  return (
    <View>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}, ${value ? dmy(value) : 'not set'}`}>
        <View pointerEvents="none">
          <TextInput mode="outlined" label={label} value={value ? dmy(value) : ''} editable={false} dense error={!!error} style={{ backgroundColor: colors.card }}
            right={<TextInput.Icon icon="calendar" />} />
        </View>
      </Pressable>
      {optional && value ? <Text onPress={() => onChange('')} style={{ color: colors.navy, marginTop: 2, fontSize: 12 }}>Clear date</Text> : null}
      {error ? <HelperText type="error" visible>{error}</HelperText> : null}
      {open ? <DateTimePicker value={fromIso(value)} mode="date" onChange={handle} minimumDate={minimumDate} /> : null}
    </View>
  );
}
