// Native (Android) setup. Does nothing in a normal browser, so the website is unaffected.
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

export async function initNative() {
  if (!isNative) return;
  const [{ App }, { StatusBar, Style }, { SplashScreen }, { Network }] = await Promise.all([
    import('@capacitor/app'), import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'), import('@capacitor/network'),
  ]);
  try { await StatusBar.setStyle({ style: Style.Dark }); await StatusBar.setBackgroundColor({ color: '#722F37' }); } catch { /* ignore */ }

  // Android back button: go back in the app, and only exit from the home screen.
  App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack && window.location.pathname !== '/') window.history.back();
    else App.exitApp();
  });

  // Tell the UI when the phone goes offline / online (listen to the "vybe:network" event).
  const emit = (s) => window.dispatchEvent(new CustomEvent('vybe:network', { detail: s }));
  emit(await Network.getStatus());
  Network.addListener('networkStatusChange', emit);

  await SplashScreen.hide();
}
