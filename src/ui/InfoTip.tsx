import React, { useState } from 'react';
import { View } from 'react-native';
import { Dialog, IconButton, Portal, Text } from 'react-native-paper';
import { HELP, type HelpKey } from './helpContent';
import { colors } from './theme';
import { Button } from './components';

/** Small "i" button that opens a plain-language explanation of a field. */
export function InfoTip({ topic }: { topic: HelpKey }) {
  const [open, setOpen] = useState(false);
  const h = HELP[topic];
  const rows: [string, string | undefined][] = [
    ['What is it?', h.what], ['Why is it needed?', h.why], ['Where can I find it?', 'where' in h ? h.where : undefined],
    ['Required?', h.required], ['Example', 'example' in h ? h.example : undefined],
  ];
  return (
    <>
      <IconButton icon="information-outline" size={18} iconColor={colors.muted} style={{ margin: 0 }} onPress={() => setOpen(true)} accessibilityLabel={`What is ${h.title}?`} />
      <Portal>
        <Dialog visible={open} onDismiss={() => setOpen(false)}>
          <Dialog.Title>{h.title}</Dialog.Title>
          <Dialog.Content style={{ gap: 10 }}>
            {rows.filter(([, v]) => !!v).map(([k, v]) => (
              <View key={k}><Text style={{ fontWeight: '700', color: colors.navy }}>{k}</Text><Text>{v}</Text></View>
            ))}
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setOpen(false)}>Got it</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
