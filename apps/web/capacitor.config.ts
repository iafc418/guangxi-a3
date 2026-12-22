import type { CapacitorConfig } from '@capacitor/cli';

// Never set server.url: the application always runs the signed, bundled UI.
const config: CapacitorConfig = {
  appId: 'cn.gxa3.poker',
  appName: '广西烟三v0.1.10',
  webDir: 'dist',
  // The Activity starts in portrait (AndroidManifest screenOrientation="portrait").
  // The table keeps the Activity's portrait lock; do not start the sensor plugin.
  server: { androidScheme: 'https', hostname: 'localhost' },
  android: {
    backgroundColor: '#073d22',
    allowMixedContent: false,
    adjustMarginsForEdgeToEdge: 'force',
  },
};
export default config;
