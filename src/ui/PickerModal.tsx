import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { Button, Modal, Portal, Searchbar, Text } from 'react-native-paper';
import { colors, spacing } from './theme';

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
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={{ backgroundColor: colors.card, margin: 16, borderRadius: 14, padding: spacing.md, maxHeight: '80%' }}>
        <Text variant="titleMedium" style={{ marginBottom: 8 }}>{title}</Text>
        <Searchbar placeholder="Search" value={q} onChangeText={setQ} style={{ marginBottom: 8 }} />
        <FlatList
          data={shown}
          keyExtractor={(i) => i.key}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={{ color: colors.muted, padding: 12 }}>{emptyHint ?? 'Nothing found.'}</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => { setQ(''); onSelect(item.key); }} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: 48 }} accessibilityRole="button">
              <Text style={{ fontWeight: '600' }}>{item.title}</Text>
              {item.subtitle ? <Text style={{ color: colors.muted, fontSize: 12 }}>{item.subtitle}</Text> : null}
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
