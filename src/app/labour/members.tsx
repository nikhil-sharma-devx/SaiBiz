import React, { useState } from 'react';
import { Stack } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Row, Screen, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { saveMember, setMemberActive, transferMember } from '@/services/labourService';
import { listGroups, listMembers, type MemberRow } from '@/repos/labourQueries';
import { View } from 'react-native';

type Dlg = { kind: 'edit'; member?: MemberRow } | { kind: 'move'; member: MemberRow } | null;

export default function Members() {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [showInactive, setShowInactive] = useState(false);
  const { data } = useDbQuery(async (db) => ({ members: await listMembers(db, true), groups: await listGroups(db, false) }), []);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [joined, setJoined] = useState(todayIso());
  const [groupId, setGroupId] = useState<string>('');
  const [moveDate, setMoveDate] = useState(todayIso());

  if (!data) return <Screen><Loading /></Screen>;
  const { members, groups } = data;
  const shown = members.filter((m) => showInactive || m.isActive);

  const openEdit = (m?: MemberRow) => {
    setName(m?.name ?? ''); setPhone(m?.phone ?? ''); setNotes(m?.notes ?? ''); setJoined(m?.joinedDate ?? todayIso()); setGroupId(groups[0]?.id ?? '');
    setDlg({ kind: 'edit', member: m });
  };
  const openMove = (m: MemberRow) => { setGroupId(m.groupId ?? groups[0]?.id ?? ''); setMoveDate(todayIso()); setDlg({ kind: 'move', member: m }); };
  const save = async () => {
    if (dlg?.kind !== 'edit') return;
    const ok = await run(() => saveMember(env, { name, phone, notes, joinedDate: joined, groupId: dlg.member ? null : groupId || null }, dlg.member?.id));
    if (ok) setDlg(null);
  };
  const move = async (to: string | null) => {
    if (dlg?.kind !== 'move') return;
    const ok = await run(() => transferMember(env, dlg.member.id, to, moveDate));
    if (ok) setDlg(null);
  };

  return (
    <Screen footer={<Button mode="contained" icon="account-plus-outline" onPress={() => openEdit()}>Add labour member</Button>}>
      <Stack.Screen options={{ title: 'Labour members' }} />
      <Text style={{ color: colors.muted, marginBottom: spacing.sm }}>Members and their groups are used for attendance. Moving someone to another group keeps every earlier record as it was.</Text>
      <Button compact onPress={() => setShowInactive(!showInactive)} style={{ alignSelf: 'flex-start' }}>{showInactive ? 'Hide inactive' : 'Show inactive'}</Button>
      {shown.length === 0 ? <Card><EmptyState title="No members yet" hint="Add the people who work in your groups. This is optional: payment is based on production." /></Card> : shown.map((m) => (
        <Card key={m.id} style={{ marginBottom: spacing.sm, padding: spacing.md, gap: 2, opacity: m.isActive ? 1 : 0.6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{m.name}</Text>
            {m.groupName ? <Chip label={m.groupName} tone="blue" /> : <Chip label="No group" tone="gray" />}
          </Row>
          <Text style={{ color: colors.muted, ...typo.caption }}>{[m.phone, m.joinedDate ? `joined ${dmy(m.joinedDate)}` : null, m.isActive ? null : 'inactive'].filter(Boolean).join(' · ')}</Text>
          <Row>
            <Button compact onPress={() => openEdit(m)}>Edit</Button>
            <Button compact onPress={() => openMove(m)}>Move group</Button>
            <Button compact textColor={m.isActive ? colors.red : colors.accent} onPress={() => void run(() => setMemberActive(env, m.id, !m.isActive))}>{m.isActive ? 'Make inactive' : 'Make active'}</Button>
          </Row>
        </Card>
      ))}

      <Portal>
        <Dialog visible={dlg?.kind === 'edit'} onDismiss={() => setDlg(null)}>
          <Dialog.Title>{dlg?.kind === 'edit' && dlg.member ? 'Edit member' : 'New member'}</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <TextInput mode="outlined" dense label="Name *" value={name} onChangeText={setName} autoCapitalize="words" />
            <TextInput mode="outlined" dense label="Mobile (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <DateField label="Joining date" value={joined} onChange={setJoined} />
            {dlg?.kind === 'edit' && !dlg.member && groups.length ? (
              <View style={{ gap: 4 }}>
                <Text style={{ ...typo.caption, color: colors.muted }}>Group</Text>
                <SegmentRow horizontal value={groupId} onChange={setGroupId} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
              </View>
            ) : null}
            <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setDlg(null)}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
        <Dialog visible={dlg?.kind === 'move'} onDismiss={() => setDlg(null)}>
          <Dialog.Title>Move {dlg?.kind === 'move' ? dlg.member.name : ''}</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <DateField label="From date" value={moveDate} onChange={setMoveDate} />
            <SegmentRow horizontal value={groupId} onChange={setGroupId} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
            <Text style={{ color: colors.muted, ...typo.caption }}>Earlier attendance stays with the old group.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDlg(null)}>Cancel</Button>
            <Button textColor={colors.red} onPress={() => void move(null)}>Remove from group</Button>
            <Button mode="contained" onPress={() => void move(groupId)} disabled={!groupId}>Move</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
