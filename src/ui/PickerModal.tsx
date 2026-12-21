import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Modal, Portal, Searchbar, Text } from 'react-native-paper';
import { colors, layout, radius, spacing, type } from './theme';
import { Button } from './components';

export interface PickItem { key: string; title: string; subtitle?: string }

export function PickerModal({ visible, onDismiss, title, items, onSelect, emptyHint, extraAction }: {
  visible: boolean; onDismiss: () => void; title: string; items: PickItem[]; onSelect: (key: string) => void; emptyHint?: string;
  extraAction?: { label: string; onPress: () => void };
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? items.filter((i) => `${i.title} ${i.subtitle ?? ''}`.toLowerCase().includes(t)) : items;
  }, [items, q]);
  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={{ backgroundColor: colors.card, marginHorizontal: spacing.lg, borderRadius: radius.xl, padding: spacing.lg, maxHeight: '80%', width: '100%', maxWidth: layout.sheetMaxWidth, alignSelf: 'center' }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.text, marginBottom: spacing.sm }]}>{title}</Text>
        <Searchbar placeholder="Search" value={q} onChangeText={setQ} style={{ marginBottom: spacing.sm, borderRadius: radius.md }} />
        <FlatList
          data={shown}
          keyExtractor={(i) => i.key}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={{ color: colors.muted, padding: 12 }}>{emptyHint ?? 'Nothing found.'}</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => { setQ(''); onSelect(item.key); }} style={{ paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, minHeight: 48 }} accessibilityRole="button">
              <Text style={[type.bodyStrong, { color: colors.text }]}>{item.title}</Text>
              {item.subtitle ? <Text style={[type.caption, { color: colors.muted }]}>{item.subtitle}</Text> : null}
            </Pressable>
          )}
        />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
          {extraAction ? <Button onPress={extraAction.onPress}>{extraAction.label}</Button> : <View />}
          <Button onPress={onDismiss}>Close</Button>
        </View>
      </Modal>
    </Portal>
  );
}
