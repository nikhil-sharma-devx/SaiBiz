import { Alert } from 'react-native';
import { toast } from './toast';

/** Plain message → non-blocking toast. With a title it is a blocking alert (needs a decision/acknowledgement). */
export function notify(message: string, title?: string) {
  if (title) Alert.alert(title, message);
  else toast(message);
}
