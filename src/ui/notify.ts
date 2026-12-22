import { showDialog } from './dialog';
import { toast } from './toast';

/** Plain message → non-blocking toast. With a title it is a blocking alert (needs a decision/acknowledgement). */
export function notify(message: string, title?: string) {
  if (title) void showDialog({ title, message, tone: 'info', actions: [{ key: 'ok', label: 'OK' }] });
  else toast(message);
}
