import React from 'react';
import { Stack } from 'expo-router';
import { WebView } from 'react-native-webview';
import { usePreview } from '@/state/preview';

/** On-screen preview of the exact HTML that becomes the PDF. */
export default function Preview() {
  const { html, title } = usePreview();
  return (
    <>
      <Stack.Screen options={{ title }} />
      <WebView originWhitelist={['about:*']} source={{ html }} style={{ flex: 1, backgroundColor: '#fff' }} scalesPageToFit
        javaScriptEnabled={false} setSupportMultipleWindows={false} onShouldStartLoadWithRequest={(r) => r.url === 'about:blank'} />
    </>
  );
}
