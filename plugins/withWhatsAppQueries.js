// Declares package visibility so Linking.canOpenURL can tell whether WhatsApp /
// WhatsApp Business are installed (required on Android 11+).
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withWhatsAppQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.queries = manifest.queries ?? [];
    const q = manifest.queries[0] ?? (manifest.queries[0] = {});
    q.package = q.package ?? [];
    for (const name of ['com.whatsapp', 'com.whatsapp.w4b']) {
      if (!q.package.some((p) => p.$['android:name'] === name)) q.package.push({ $: { 'android:name': name } });
    }
    return cfg;
  });
};
