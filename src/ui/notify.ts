import { Alert, Platform, ToastAndroid } from 'react-native';

export function notify(message: string, title?: string) {
  if (Platform.OS === 'android' && !title) ToastAndroid.show(message, ToastAndroid.LONG);
  else Alert.alert(title ?? 'Done', message);
}
