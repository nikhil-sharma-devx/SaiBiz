import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import { Linking, Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

/**
 * File generation + OS sharing. Honest about what the OS tells us:
 * Android's share sheet does not report whether the user actually sent the file, so we only
 * ever claim "share sheet opened", never "sent".
 */

export const MIME = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  json: 'application/json',
} as const;

export const safeFileName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'file';

const exportDir = () => {
  const d = new Directory(Paths.cache, 'exports');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};

export interface GeneratedFile { uri: string; name: string; mime: string }

/** Render HTML to an A4 PDF in the cache directory under a readable file name. */
export async function htmlToPdf(html: string, baseName: string): Promise<GeneratedFile> {
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842, margins: { left: 0, top: 0, right: 0, bottom: 0 } });
  const name = `${safeFileName(baseName)}.pdf`;
  const target = new File(exportDir(), name);
  if (target.exists) target.delete();
  await new File(uri).move(target);
  return { uri: target.uri, name, mime: MIME.pdf };
}

/** A plain text file such as the GSTR-1 JSON. */
export async function writeJson(content: string, baseName: string): Promise<GeneratedFile> {
  const name = `${safeFileName(baseName)}.json`;
  const f = new File(exportDir(), name);
  f.create({ overwrite: true });
  f.write(content);
  return { uri: f.uri, name, mime: MIME.json };
}

export async function writeXlsx(base64: string, baseName: string): Promise<GeneratedFile> {
  const name = `${safeFileName(baseName)}.xlsx`;
  const f = new File(exportDir(), name);
  f.create({ overwrite: true });
  f.write(base64, { encoding: 'base64' });
  return { uri: f.uri, name, mime: MIME.xlsx };
}

/**
 * "Save to device": the user picks a folder (Downloads, Documents, SD card…) through Android's
 * system picker and the file is written there. Returns the saved file's uri, or null if cancelled.
 */
export async function saveToDevice(file: GeneratedFile): Promise<string | null> {
  let dir: Directory;
  try { dir = await Directory.pickDirectoryAsync(); } catch { return null; }
  const dest = dir.createFile(file.name.replace(/\.(pdf|xlsx|json)$/i, ''), file.mime);
  dest.write(await new File(file.uri).bytes());
  return dest.uri;
}
export async function printHtml(html: string): Promise<void> {
  await Print.printAsync({ html });
}

export type ShareOutcome = { ok: true; note: string } | { ok: false; message: string };

export async function shareFile(file: GeneratedFile, title: string): Promise<ShareOutcome> {
  try {
    if (!(await Sharing.isAvailableAsync())) return { ok: false, message: 'Sharing is not available on this device.' };
    // The file stays in cache until the OS has closed the share sheet (we await it) and is only
    // cleaned up later by the system / next export; we never delete it here.
    await Sharing.shareAsync(file.uri, { mimeType: file.mime, dialogTitle: title });
    return { ok: true, note: 'Share sheet closed. (Android does not tell us whether the file was sent.)' };
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (/cancel|dismiss/i.test(msg)) return { ok: true, note: 'Sharing cancelled.' };
    return { ok: false, message: `Could not share the file: ${msg}` };
  }
}

/** WhatsApp and WhatsApp Business both answer the whatsapp:// scheme (package visibility via plugins/withWhatsAppQueries.js). */
export async function whatsappInstalled(): Promise<boolean> {
  try { return await Linking.canOpenURL('whatsapp://send'); } catch { return false; }
}

/**
 * "Share via WhatsApp": the file can only be attached through the system share sheet (a
 * direct file intent needs a FileProvider content:// URI). We put the prepared message on the
 * clipboard so it can be pasted as the caption, then open the share sheet.
 */
export async function shareViaWhatsApp(file: GeneratedFile, message: string): Promise<ShareOutcome> {
  if (Platform.OS === 'android' && !(await whatsappInstalled())) {
    return { ok: false, message: 'WhatsApp is not installed on this device. Use "Share" to pick another app.' };
  }
  await Clipboard.setStringAsync(message);
  const r = await shareFile(file, 'Share via WhatsApp');
  return r.ok ? { ok: true, note: 'Pick WhatsApp in the share sheet. The message was copied; paste it as the caption.' } : r;
}

