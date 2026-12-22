import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing, typo } from '@/ui/theme';
import { todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { notify } from '@/ui/notify';
import { useSession } from '@/state/session';
import { saveAttendance } from '@/services/labourService';
import { getOpsSettings } from '@/services/opsSettings';
import { attendanceFor, listGroups, membersOfGroupOn, type AttendanceLine } from '@/repos/labourQueries';

interface Line { key: string; memberId: string | null; name: string; present: boolean; hours: string; remarks: string }

export default function Attendance() {
  const params = useLocalSearchParams<{ groupId?: string }>();
  const router = useRouter();
  const [date, setDate] = useState(todayIso());
  const [groupId, setGroupId] = useState(params.groupId ?? '');

  const { data: base } = useDbQuery(async (db) => ({ groups: await listGroups(db, false), ops: await getOpsSettings(db) }), []);
  const gid = groupId || base?.groups[0]?.id || '';
  const { data } = useDbQuery(async (db) => (gid ? { gid, date, roster: await membersOfGroupOn(db, gid, date), saved: await attendanceFor(db, gid, date) } : null), [gid, date]);

  if (!base) return <Screen><Loading /></Screen>;
  if (!base.ops.individualAttendance) return <Screen><Card><EmptyState title="Individual attendance is off" hint="Turn it on in Settings, Preferences. Payment never depends on attendance; the number of labourers can also be typed on each production entry." action="Open settings" onAction={() => router.push('/labour/settings')} /></Card></Screen>;
  if (base.groups.length === 0) return <Screen><Card><EmptyState title="No labour groups yet" action="Add labour group" onAction={() => router.push('/labour/group-form')} /></Card></Screen>;

  const controls = (
    <>
      <DateField label="Date" value={date} onChange={setDate} />
      <SegmentRow horizontal value={gid} onChange={setGroupId} options={base.groups.map((g) => ({ value: g.id, label: g.name }))} />
    </>
  );
  // The sheet is keyed by group + date, so it starts fresh from the saved data each time either changes.
  if (!data || data.gid !== gid || data.date !== date) return <Screen><Stack.Screen options={{ title: 'Daily attendance' }} />{controls}<Loading /></Screen>;
  return <Sheet key={`${gid}|${date}`} data={data} controls={controls} />;
}

function Sheet({ data, controls }: { data: { gid: string; date: string; roster: { id: string; name: string }[]; saved: AttendanceLine[] }; controls: React.ReactNode }) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { gid, date } = data;
  const [temp, setTemp] = useState('');
  const [lines, setLines] = useState<Line[]>(() => {
    // Saved attendance if there is any, otherwise everyone present (mark the absentees).
    const savedBy = new Map(data.saved.filter((x) => x.memberId).map((x) => [x.memberId!, x]));
    const roster: Line[] = data.roster.map((m) => {
      const x = savedBy.get(m.id);
      return { key: m.id, memberId: m.id, name: m.name, present: data.saved.length ? !!x?.present : true, hours: x?.minutes != null ? String(x.minutes / 60) : '', remarks: x?.remarks ?? '' };
    });
    const extra: Line[] = data.saved.filter((x) => !x.memberId || !data.roster.some((m) => m.id === x.memberId)).map((x, i) => ({
      key: `t-${i}-${x.name}`, memberId: x.memberId, name: x.name, present: x.present, hours: x.minutes != null ? String(x.minutes / 60) : '', remarks: x.remarks ?? '',
    }));
    return [...roster, ...extra];
  });

  const present = lines.filter((l) => l.present).length;
  const temps = lines.filter((l) => !l.memberId && l.present).length;
  const patch = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const addTemp = () => {
    if (!temp.trim()) return;
    setLines((ls) => [...ls, { key: `t-${Date.now()}`, memberId: null, name: temp.trim(), present: true, hours: '', remarks: 'Temporary' }]);
    setTemp('');
  };

  const save = async () => {
    const n = await run(() => saveAttendance(env, {
      groupId: gid, date,
      rows: lines.map((l) => ({
        memberId: l.memberId, workerName: l.memberId ? undefined : l.name, present: l.present, remarks: l.remarks,
        minutes: l.hours.trim() ? Math.round(Number(l.hours) * 60) : null,
      })),
    }));
    if (n !== undefined) notify(`Attendance saved: ${n} present`);
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save attendance</Button>}>
      <Stack.Screen options={{ title: 'Daily attendance' }} />
      {controls}

      <Card style={{ marginVertical: spacing.sm, gap: 2 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text>Registered members</Text><Text style={{ fontWeight: '700' }}>{data.roster.length}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}><Text>Present</Text><Text style={{ fontWeight: '700', color: colors.green }}>{present}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text>Absent</Text><Text style={{ fontWeight: '700', color: colors.red }}>{lines.length - present}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text>Temporary labourers working</Text><Text style={{ fontWeight: '700' }}>{temps}</Text></Row>
        <Text style={{ color: colors.muted, ...typo.caption }}>Attendance is a record only. What the group is paid depends on production, not on this list.</Text>
      </Card>

      <SectionCard title="Members">
        {lines.length === 0 ? <Text style={{ color: colors.muted }}>No members in this group on this date. Add members, or add temporary labourers below.</Text> : lines.map((l) => (
          <View key={l.key} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', flex: 1 }}>{l.name}</Text>
              {!l.memberId ? <Chip label="Temporary" tone="orange" /> : null}
              <Text style={{ color: l.present ? colors.green : colors.red, fontWeight: '700' }}>{l.present ? 'Present' : 'Absent'}</Text>
              <Switch value={l.present} onValueChange={(v) => patch(l.key, { present: v })} />
            </Row>
            <Row>
              <TextInput mode="outlined" dense label="Hours" value={l.hours} onChangeText={(v) => patch(l.key, { hours: v })} keyboardType="decimal-pad" style={{ flex: 1 }} />
              <TextInput mode="outlined" dense label="Remarks" value={l.remarks} onChangeText={(v) => patch(l.key, { remarks: v })} style={{ flex: 2 }} />
            </Row>
            {!l.memberId ? <Button compact textColor={colors.red} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} style={{ alignSelf: 'flex-start' }}>Remove</Button> : null}
          </View>
        ))}
      </SectionCard>

      <SectionCard title="Add temporary labourer">
        <Row>
          <TextInput mode="outlined" dense label="Name" value={temp} onChangeText={setTemp} autoCapitalize="words" style={{ flex: 1 }} />
          <Button mode="contained-tonal" onPress={addTemp}>Add</Button>
        </Row>
      </SectionCard>
    </Screen>
  );
}
