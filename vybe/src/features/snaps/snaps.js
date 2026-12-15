// Service layer for Snaps. Maps 1:1 to the "vybe_snaps_and_streaks" migration.
// Rules (friends only, view-once, streak math) are enforced by the database, not here.
import { supabase } from '../../shared/lib/supabase';
import { logError } from '../../shared/lib/logError';

export const SNAP_MAX_BYTES = 25 * 1024 * 1024;   // "snaps" bucket limit
export const SNAP_MAX_VIDEO_SECONDS = 15;
export const SNAP_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const SNAP_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

// Colour filters are applied with CSS when a snap is previewed and viewed (photos and videos alike),
// and only the filter name is stored with the snap. There are no face-tracking (AR) lenses.
export const FILTERS = [
  { id: 'none',    name: 'Normal',  css: 'none' },
  { id: 'vybe',    name: 'VYBE',    css: 'sepia(.35) hue-rotate(-30deg) saturate(1.6) contrast(1.05)' },
  { id: 'warm',    name: 'Warm',    css: 'sepia(.25) saturate(1.3) hue-rotate(-10deg) brightness(1.05)' },
  { id: 'cool',    name: 'Cool',    css: 'saturate(1.1) hue-rotate(15deg) brightness(1.03) contrast(1.05)' },
  { id: 'noir',    name: 'Noir',    css: 'grayscale(1) contrast(1.2)' },
  { id: 'vintage', name: 'Vintage', css: 'sepia(.55) contrast(.95) brightness(1.05) saturate(.9)' },
  { id: 'glow',    name: 'Glow',    css: 'brightness(1.15) contrast(.95) saturate(1.2) blur(.3px)' },
  { id: 'fade',    name: 'Fade',    css: 'contrast(.85) brightness(1.1) saturate(.8)' },
  { id: 'pop',     name: 'Pop',     css: 'saturate(1.8) contrast(1.15)' },
  { id: 'dream',   name: 'Dream',   css: 'brightness(1.1) saturate(1.2) blur(.6px) hue-rotate(10deg)' },
  { id: 'neon',    name: 'Neon',    css: 'saturate(2.2) contrast(1.3) hue-rotate(-20deg)' },
  { id: 'sunset',  name: 'Sunset',  css: 'sepia(.4) saturate(1.6) hue-rotate(-20deg) brightness(1.05)' },
];
export const filterCss = (id) => FILTERS.find((f) => f.id === id)?.css || 'none';

export function snapError(e) {
  logError('snaps', e);
  const m = (e?.message || '').toLowerCase();
  if (e?.status === 0 || m.includes('network') || m.includes('failed to fetch')) return 'No connection. Check your internet and tap Retry.';
  if (m.includes('not_friends')) return 'You can only send snaps to friends, people who follow you and you follow back.';
  if (m.includes('too_many')) return 'You can send a snap to up to 20 friends at once.';
  if (m.includes('rate_limit')) return 'You have sent a lot of snaps today. Try again later.';
  if (m.includes('invalid_expiry')) return 'Choose View Once or 24 Hours.';
  if (m.includes('already_opened')) return 'This snap was already opened and has disappeared.';
  if (m.includes('expired')) return 'This snap has expired.';
  if (m.includes('not_found')) return 'This snap is not available.';
  if (e?.status === 413 || m.includes('too large') || m.includes('exceeded')) return 'This file is larger than the 25 MB limit.';
  if (m.includes('mime') || m.includes('not supported')) return 'This file format is not supported.';
  if (e?.status === 401 || e?.status === 403 || m.includes('row-level security') || m.includes('permission')) return 'You do not have permission to do that. Log in again and retry.';
  return 'Something went wrong. Check your connection and try again.';
}

export async function uploadSnapFile(file, { onProgress } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw Object.assign(new Error('Please log in again.'), { status: 401 });
  if (!EXT[file.type]) throw new Error('This file format is not supported.');
  if (file.size > SNAP_MAX_BYTES) throw Object.assign(new Error('File too large'), { status: 413 });
  const path = `${session.user.id}/${crypto.randomUUID()}.${EXT[file.type]}`;
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/snaps/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let body = {}; try { body = JSON.parse(xhr.responseText); } catch { /* not json */ }
      reject(Object.assign(new Error(body.message || body.error || `Upload failed (${xhr.status})`), { status: xhr.status }));
    };
    xhr.onerror = () => reject(Object.assign(new Error('Network error during upload'), { status: 0 }));
    xhr.send(file);
  });
  return path;
}

async function rpc(name, args) { const { data, error } = await supabase.rpc(name, args); if (error) throw error; return data; }

// One upload, many friends. Returns how many snaps were sent.
export const sendSnap = ({ recipients, mediaType, mediaPath, filter = 'none', caption = null, durationSec = 5, expiry = 'once' }) =>
  rpc('send_snap', { p_recipients: recipients, p_media_type: mediaType, p_media_path: mediaPath, p_thumb_path: null,
                     p_filter: filter, p_caption: caption, p_duration_sec: durationSec, p_expiry: expiry });

export const fetchSnapFriends = async () => (await rpc('snap_friends')) || [];
export const fetchSnapInbox = async () => (await rpc('snap_inbox')) || [];
export const fetchSnapSent = async () => (await rpc('snap_sent')) || [];

// View once: marks it opened and returns a 60-second signed link. Calling it again after the window fails.
export async function openSnap(id) {
  const rows = await rpc('open_snap', { p_snap: id });
  const snap = rows?.[0];
  if (!snap) throw new Error('not_found');
  const { data, error } = await supabase.storage.from('snaps').createSignedUrl(snap.media_path, 60);
  if (error) throw error;
  return { ...snap, url: data.signedUrl };
}

export async function unsendSnap(id) {
  const { error } = await supabase.from('snaps').delete().eq('id', id);   // only works while unopened
  if (error) throw error;
}
