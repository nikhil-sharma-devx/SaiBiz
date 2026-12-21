import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { Card, Row, Button } from './components';
import { notify } from './notify';
import { colors } from './theme';
import { saveToDevice, shareFile, shareViaWhatsApp, type GeneratedFile } from '@/platform/files';
import { toastError } from './toast';

/**
 * Generate PDF / Excel on demand, then Save / Share / WhatsApp the actual file.
 * Documents are generated only when asked, never in the background.
 */
export function ExportBar({ makePdf, makeXlsx, makeJson, message, disabled, resetKey }: {
  makePdf?: () => Promise<GeneratedFile[]>;
  makeXlsx?: () => Promise<GeneratedFile>;
  makeJson?: () => Promise<GeneratedFile>;
  message: string;
  disabled?: boolean;
  /** Change this when the data or filters change: a file made for the old choice is then no longer offered. */
  resetKey?: string;
}) {
  // The caption already names the period and filters, so it doubles as the key when none is given.
  const key = resetKey ?? message;
  const [made, setMade] = useState<{ key: string; files: GeneratedFile[] }>({ key, files: [] });
  const files = made.key === key ? made.files : [];
  const setFiles = (f: GeneratedFile[]) => setMade({ key, files: f });
  const [busy, setBusy] = useState<string | null>(null);

  const gen = async (kind: 'pdf' | 'xlsx' | 'json') => {
    setBusy(kind); setFiles([]);
    try {
      const out = kind === 'pdf' ? await makePdf!() : [await (kind === 'json' ? makeJson! : makeXlsx!)()];
      setFiles(out);
      if (out.length > 1) notify(`Large export split into ${out.length} files to keep it reliable.`);
    } catch (e) { toastError('Could not generate the file', (e as Error).message); } finally { setBusy(null); }
  };
  const act = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { toastError('Something went wrong', (e as Error).message); } finally { setBusy(null); }
  };

  return (
    <View style={{ gap: 8 }}>
      <Row>
        {makePdf ? <Button mode="contained" icon="file-pdf-box" style={{ flex: 1 }} loading={busy === 'pdf'} disabled={!!busy || disabled} onPress={() => gen('pdf')}>Generate PDF</Button> : null}
        {makeXlsx ? <Button mode="contained" icon="file-excel" style={{ flex: 1 }} loading={busy === 'xlsx'} disabled={!!busy || disabled} onPress={() => gen('xlsx')}>Generate Excel</Button> : null}
        {makeJson ? <Button mode="contained" icon="code-json" style={{ flex: 1 }} loading={busy === 'json'} disabled={!!busy || disabled} onPress={() => gen('json')}>Generate JSON</Button> : null}
      </Row>
      {files.map((f) => (
        <Card key={f.uri} style={{ padding: 12 }}>
          <Text style={{ fontWeight: '600' }} numberOfLines={1}>{f.name}</Text>
          <Row style={{ marginTop: 8, flexWrap: 'wrap' }}>
            <Button compact mode="outlined" icon="download" disabled={!!busy} onPress={() => act('save', async () => { const u = await saveToDevice(f); notify(u ? `Saved ${f.name}` : 'Save cancelled'); })}>Save</Button>
            <Button compact mode="outlined" icon="share-variant" disabled={!!busy} onPress={() => act('share', async () => { const r = await shareFile(f, f.name); if (!r.ok) toastError('Could not share', r.message); })}>Share</Button>
            <Button compact mode="contained" icon="whatsapp" buttonColor={colors.green} disabled={!!busy} onPress={() => act('wa', async () => { const r = await shareViaWhatsApp(f, message); notify(r.ok ? r.note : r.message, r.ok ? undefined : 'WhatsApp'); })}>WhatsApp</Button>
          </Row>
        </Card>
      ))}
      {files.length > 0 ? <Text style={{ color: colors.muted, fontSize: 12 }}>The share sheet cannot confirm delivery; check WhatsApp to be sure the file was sent.</Text> : null}
    </View>
  );
}
