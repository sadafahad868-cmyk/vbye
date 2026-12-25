import { isNative } from './native.js';
import { supabase } from './lib/supabase';
import { logError } from './lib/logError';

const TOKEN_KEY = 'vybe_push_token';
let initPromise = null;
let initialized = false;
let navigate = null;

function isInternalPath(value) {
  return typeof value === 'string'
    && value.startsWith('/')
    && !value.startsWith('//')
    && !value.startsWith('/\\');
}

async function saveDeviceToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
  if (!supabase) return;
  const { error } = await supabase.rpc('register_device_token', {
    p_token: token,
    p_platform: 'android',
  });
  if (error) logError('push_register_device_token', error);
}

export async function initPushNotifications(navigateTo) {
  if (!isNative) return;
  if (initialized) {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive === 'granted') await PushNotifications.register();
    return;
  }
  if (initPromise) return initPromise;

  navigate = navigateTo;
  initPromise = (async () => {
    const { PushNotifications } = await import('@capacitor/push-notifications');

    await PushNotifications.addListener('registration', ({ value }) => {
      saveDeviceToken(value).catch((error) => logError('push_register_device_token', error));
    });
    await PushNotifications.addListener('registrationError', ({ error }) => {
      logError('push_registration', error);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const url = notification?.data?.url;
      if (isInternalPath(url)) navigate(url);
    });

    initialized = true;
    const permission = await PushNotifications.requestPermissions();
    if (permission.receive !== 'granted') return;

    await PushNotifications.createChannel({
      id: 'vybe_default',
      name: 'VYBE notifications',
      description: 'Notifications from VYBE',
      importance: 4,
    });
    await PushNotifications.register();
  })();

  try {
    await initPromise;
  } catch (error) {
    initPromise = null;
    initialized = false;
    throw error;
  }
}

export async function unregisterPushToken() {
  if (!isNative || !supabase) return;
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;

  const { error } = await supabase.rpc('unregister_device_token', { p_token: token });
  if (error) logError('push_unregister_device_token', error);
}
