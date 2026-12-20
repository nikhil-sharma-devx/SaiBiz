import React from 'react';
import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Chip } from './components';
import { useSession } from '@/state/session';

/** Online / offline / pending / syncing / conflict at a glance. Tap to open Sync details. */
export function SyncIndicator() {
  const s = useSession((x) => x.sync);
  const router = useRouter();
  let label = 'Synced';
  let tone: 'green' | 'orange' | 'red' | 'gray' = 'green';
  if (!s.online) { label = s.pending + s.failed > 0 ? `Offline · ${s.pending + s.failed} pending` : 'Offline'; tone = 'gray'; }
  else if (s.conflicts > 0) { label = `${s.conflicts} conflict${s.conflicts > 1 ? 's' : ''}`; tone = 'red'; }
  else if (s.running) { label = 'Syncing…'; tone = 'orange'; }
  else if (s.failed > 0) { label = `${s.failed} failed`; tone = 'red'; }
  else if (s.pending > 0) { label = `${s.pending} pending`; tone = 'orange'; }
  return (
    <Pressable onPress={() => router.push('/sync')} accessibilityRole="button" accessibilityLabel={`Sync status: ${label}`} hitSlop={8}>
      <Chip label={label} tone={tone} />
    </Pressable>
  );
}
