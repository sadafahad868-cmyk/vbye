import type { CapacitorConfig } from '@capacitor/cli';

// The app bundles the built web files (dist) inside the APK. It does not load vbye.vercel.app in a WebView.
const config: CapacitorConfig = {
  appId: 'com.vybe.social', // permanent once published on Play Store. Change it BEFORE the first release if you want another id.
  appName: 'VYBE',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: '#211719', showSpinner: false },
    StatusBar: { style: 'DARK', backgroundColor: '#722F37' },
    Keyboard: { resize: 'body' },
  },
};
export default config;
