import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { showDialog } from '@/ui/dialog';
import { Stack } from 'expo-router';
import { Text, TextInput } from 'react-native-paper';
import { KeyValue, Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { InfoTip } from '@/ui/InfoTip';
import { colors, spacing, typo } from '@/ui/theme';
import { todayIso, useAction } from '@/ui/hooks';
import { notify } from '@/ui/notify';
import { useSession } from '@/state/session';
import { financialYearOf, formatInvoiceNumber, suggestNextSeq, validateNumberingSettings, type NumberingMode, type NumberingSettings } from '@/domain/invoiceNumber';
import { getNumberingState, saveNumberingSettings, type NumberingState } from '@/services/numbering';
import { toast } from '@/ui/toast';

export default function InvoiceNumbering() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const run = useAction();
  const [state, setState] = useState<NumberingState | null>(null);
  const [mode, setMode] = useState<NumberingMode>('auto');
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('1');
  const [device, setDevice] = useState('');

  const apply = (st: NumberingState) => {
    setState(st); setMode(st.settings.mode); setPrefix(st.settings.prefix); setStart(String(st.settings.startNumber));
    setDevice(st.settings.deviceCode);
  };
  const load = async () => { const st = await getNumberingState(env, companyId, todayIso()); if (st) apply(st); };
  useEffect(() => {
    let alive = true;
    void getNumberingState(env, companyId, todayIso()).then((st) => { if (alive && st) apply(st); });
    return () => { alive = false; };
  }, [env, companyId]);

  const draft: NumberingSettings | null = useMemo(() => state && ({
    ...state.settings, mode, prefix: prefix.trim(), startNumber: Number(start) || 0, deviceCode: device.trim().toUpperCase(),
  }), [state, mode, prefix, start, device]);

  if (!state || !draft) return <Screen><Loading /></Screen>;
  const problem = validateNumberingSettings(draft);
  const fy = financialYearOf(todayIso());
  // "Highest issued" is known from the stored suggestion: it is always one below the next sequence unless the start number is higher.
  const highest = state.nextSeq > state.settings.startNumber ? state.nextSeq - 1 : null;
  const example = problem ? '' : formatInvoiceNumber(draft, fy, suggestNextSeq(highest, draft.startNumber), draft.deviceCode);
  const isPlain = !state.settings.prefix && state.settings.format === '{PREFIX}{SEQ}' && !state.settings.deviceCode && state.settings.seqPadding === 0;

  const save = async () => {
    if (problem) { toast(problem, { tone: 'error' }); return; }
    const ok = await run(() => saveNumberingSettings(env, companyId, { mode, prefix, startNumber: Number(start), deviceCode: device }));
    if (ok) { notify('Numbering saved. Invoices you already issued keep their numbers.'); await load(); }
  };
  const plain = () => void showDialog({
    title: 'Use plain numbers?', message: 'New invoices will be numbered 1, 2, 3 ... with no prefix, carrying on after your highest issued number. Existing invoices are not changed.',
    tone: 'info', icon: 'numeric', actions: [{ key: 'go', label: 'Use plain numbers' }, { key: 'no', label: 'Cancel', kind: 'quiet' }],
  }).then(async (k) => {
    if (k !== 'go') return;
    {
      const ok = await run(() => saveNumberingSettings(env, companyId, { mode: 'auto', prefix: '', startNumber: Number(start) || 1, format: '{PREFIX}{SEQ}', seqPadding: 0, deviceCode: '' }));
      if (ok) { notify('Now using plain numbers.'); await load(); }
    }
  });

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()} disabled={!!problem}>Save numbering</Button>}>
      <Stack.Screen options={{ title: 'Invoice numbering' }} />
      <SectionCard title="Next invoice">
        <KeyValue k="Last issued number" v={state.lastIssuedNumber ?? 'None yet'} />
        <KeyValue k="Next suggested number" v={state.nextNumber} bold />
        <Text style={{ color: colors.muted, ...typo.caption }}>
          The suggestion follows the highest number you have issued (cancelled invoices included, because a number is never reused). You can still type a different number on any invoice.
        </Text>
      </SectionCard>

      <SectionCard title="How numbers are chosen">
        <SegmentRow value={mode} onChange={setMode} options={[{ value: 'auto', label: 'Automatic (suggest)' }, { value: 'manual', label: 'Manual (I type it)' }]} />
        <Text style={{ color: colors.muted, ...typo.caption }}>
          {mode === 'auto' ? 'Each new invoice shows the next number already filled in. Change it only if you need to.' : 'Nothing is filled in: you type the number on every invoice. The next free number is shown as a hint.'}
        </Text>
        <Row><Text style={{ flex: 1, fontWeight: '600' }}>Starting number</Text><InfoTip topic="startingNumber" /></Row>
        <TextInput mode="outlined" dense value={start} onChangeText={setStart} keyboardType="number-pad" maxLength={9} />
        <Row><Text style={{ flex: 1, fontWeight: '600' }}>Prefix (optional)</Text><InfoTip topic="prefix" /></Row>
        <TextInput mode="outlined" dense value={prefix} onChangeText={setPrefix} autoCapitalize="characters" maxLength={8} placeholder="None" />
        <Text style={{ color: colors.muted, ...typo.caption }}>Numbers start again at 1 every financial year (April to March). Each invoice is stored with its year, so No. 1 of 2026-27 and No. 1 of 2027-28 never clash. If you delete an invoice, its number is handed out again.</Text>
      </SectionCard>

      <SectionCard title="Two phones issuing invoices?" collapsible initiallyOpen={false}>
        <Text style={{ color: colors.muted, ...typo.caption }}>
          Phones that are offline cannot see each other&apos;s numbers. If two of them use the same series they can pick the same number, and the second one is held back as a conflict until you choose a new number. Giving each phone its own letter avoids this completely.
        </Text>
        <Row><Text style={{ flex: 1, fontWeight: '600' }}>This phone&apos;s series letter</Text><InfoTip topic="deviceSeries" /></Row>
        <TextInput mode="outlined" dense value={device} onChangeText={(v) => setDevice(v.replace(/[^A-Za-z0-9]/g, ''))} autoCapitalize="characters" maxLength={3} placeholder="None" />
        <Text style={{ color: colors.muted, ...typo.caption }}>With a letter set, include {'{DEV}'} in the number. Tap &ldquo;Add letter to numbers&rdquo; below.</Text>
        <Button compact mode="outlined" disabled={!device.trim()} onPress={() => void run(async () => {
          await saveNumberingSettings(env, companyId, { mode, prefix, startNumber: Number(start), deviceCode: device, format: '{PREFIX}{DEV}{SEQ}' });
          notify('Series letter added to new numbers.'); await load();
        })}>Add letter to numbers</Button>
      </SectionCard>

      <View style={{ marginBottom: spacing.md }}>
        <Text style={{ color: problem ? colors.red : colors.text }}>{problem ?? `Your next invoice will look like: ${example}`}</Text>
      </View>
      {!isPlain ? <Button mode="text" onPress={plain}>Switch to plain numbers (1, 2, 3 ...)</Button> : null}
    </Screen>
  );
}
