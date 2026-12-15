// Service layer for Stories. Every function maps 1:1 to a database function / table created by the
// "vybe_stories_backend" migration. Rules (24h expiry, audience, blocks, hidden-from) are enforced in the database, not here.
import { supabase } from '../../shared/lib/supabase';
import { signMany } from '../../shared/lib/storage';
import { logError } from '../../shared/lib/logError';

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // matches the "stories" bucket limit
export const MAX_VIDEO_SECONDS = 60;            // matches stories.duration_ms <= 60000
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

// Never silent: logs the raw error and returns a message a person can act on.
export function storyError(e) {
  logError('stories', e);
  const m = (e?.message || '').toLowerCase();
  if (e?.status === 0 || m.includes('network') || m.includes('failed to fetch')) return 'No connection. Check your internet and tap Retry.';
  if (e?.status === 413 || m.includes('too large') || m.includes('exceeded')) return 'This file is larger than the 50 MB limit.';
  if (m.includes('mime') || m.includes('not supported')) return 'This file format is not supported. Use JPG, PNG, WebP, MP4, WebM or MOV.';
  if (m.includes('rate_limit')) return 'You have posted a lot of stories today. Try again later.';
  if (m.includes('too_many')) return 'You can mention up to 5 people.';
  if (e?.status === 401 || e?.status === 403 || m.includes('row-level security') || m.includes('permission') || m.includes('not_allowed'))
    return 'You do not have permission to do that. Log in again and retry.';
  return 'Something went wrong. Check your connection and try again.';
}

// Uploads one file to the private "stories" bucket with real progress (0..1). Returns the storage path.
export async function uploadStoryFile(file, { onProgress, signal } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw Object.assign(new Error('Please log in again.'), { status: 401 });
  if (!EXT[file.type]) throw new Error('This file format is not supported.');
  if (file.size > MAX_FILE_BYTES) throw Object.assign(new Error('File too large'), { status: 413 });
  const path = `${session.user.id}/${crypto.randomUUID()}.${EXT[file.type]}`;
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/stories/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let body = {}; try { body = JSON.parse(xhr.responseText); } catch { /* not json */ }
      reject(Object.assign(new Error(body.message || body.error || `Upload failed (${xhr.status})`), { status: xhr.status, code: body.error }));
    };
    xhr.onerror = () => reject(Object.assign(new Error('Network error during upload'), { status: 0 }));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled'), { status: -1 }));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
  return path;
}

export async function removeStoryFiles(paths) {
  const list = paths.filter(Boolean);
  if (list.length) await supabase.storage.from('stories').remove(list);
}

async function withUrls(rows) {
  const urls = await signMany('stories', rows.flatMap((s) => [s.media_path, s.thumb_path]));
  return rows.map((s) => ({ ...s, media_url: urls[s.media_path] || null, thumb_url: urls[s.thumb_path] || null }));
}
async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

/* ------------------------------ publish ------------------------------ */
export async function createStory({ mediaType, mediaPath = null, thumbPath = null, text = null, background = null,
  overlays = [], audience = 'everyone', durationMs = 5000, music = null, mentions = [] }) {
  return rpc('create_story', {
    p_media_type: mediaType, p_media_path: mediaPath, p_thumb_path: thumbPath, p_text: text, p_background: background,
    p_overlays: overlays, p_audience: audience, p_duration_ms: durationMs, p_music: music, p_mentions: mentions,
  });
}

/* ------------------------------ read ------------------------------ */
export async function fetchTray() { return (await rpc('story_tray')) || []; }
export async function fetchUserStories(userId) { return withUrls((await rpc('get_user_stories', { p_user: userId })) || []); }
export async function fetchHighlightStories(highlightId) { return withUrls((await rpc('get_highlight_stories', { p_highlight: highlightId })) || []); }
export async function fetchArchive(before = null, limit = 30) {
  return withUrls((await rpc('get_story_archive', { p_before: before, p_limit: limit })) || []);
}
export async function fetchHighlights(userId) {
  const rows = (await rpc('get_highlights', { p_user: userId })) || [];
  const paths = rows.map((h) => h.cover_path || h.fallback_path);
  const urls = await signMany('stories', paths);
  return rows.map((h) => ({ ...h, cover_url: urls[h.cover_path || h.fallback_path] || null }));
}
export async function fetchViewers(storyId) { return (await rpc('story_viewers', { p_story: storyId })) || []; }

/* ------------------------------ interact ------------------------------ */
export const markStoryViewed = (storyId) => rpc('mark_story_viewed', { p_story: storyId });
export const reactToStory = (storyId, emoji) => rpc('react_to_story', { p_story: storyId, p_emoji: emoji });
export const replyToStory = (storyId, body) => rpc('reply_to_story', { p_story: storyId, p_body: body }); // returns the chat id

export async function deleteStory(story) {
  const { error } = await supabase.from('stories').delete().eq('id', story.id);
  if (error) throw error;
  await removeStoryFiles([story.media_path, story.thumb_path]).catch((e) => logError('remove story files', e));
}

/* ------------------------------ highlights ------------------------------ */
export async function createHighlight({ title, storyIds = [], coverPath = null }) {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('story_highlights')
    .insert({ owner_id: user.id, title: title.trim(), cover_path: coverPath }).select('id').single();
  if (error) throw error;
  if (storyIds.length) await addToHighlight(data.id, storyIds);
  return data.id;
}
export async function addToHighlight(highlightId, storyIds) {
  const rows = storyIds.map((id, i) => ({ highlight_id: highlightId, story_id: id, position: i }));
  const { error } = await supabase.from('story_highlight_items').upsert(rows, { onConflict: 'highlight_id,story_id', ignoreDuplicates: true });
  if (error) throw error;
}
export async function removeFromHighlight(highlightId, storyId) {
  const { error } = await supabase.from('story_highlight_items').delete().match({ highlight_id: highlightId, story_id: storyId });
  if (error) throw error;
}
export async function updateHighlight(id, { title, coverPath }) {
  const patch = {};
  if (title !== undefined) patch.title = title.trim();
  if (coverPath !== undefined) patch.cover_path = coverPath;
  const { error } = await supabase.from('story_highlights').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteHighlight(id) {
  const { error } = await supabase.from('story_highlights').delete().eq('id', id);
  if (error) throw error;
}

/* ------------------------------ privacy lists ------------------------------ */
const PROFILE_COLS = 'id,username,display_name,avatar_url';
export async function listCloseFriends() {
  const { data, error } = await supabase.from('close_friends').select(`friend:profiles!close_friends_friend_id_fkey(${PROFILE_COLS})`);
  if (error) throw error;
  return (data || []).map((r) => r.friend).filter(Boolean);
}
export async function addCloseFriend(friendId) {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from('close_friends').insert({ owner_id: user.id, friend_id: friendId });
  if (error && error.code !== '23505') throw error;
}
export async function removeCloseFriend(friendId) {
  const { error } = await supabase.from('close_friends').delete().eq('friend_id', friendId);
  if (error) throw error;
}
export async function listHiddenFrom() {
  const { data, error } = await supabase.from('story_hidden_from').select(`hidden:profiles!story_hidden_from_hidden_id_fkey(${PROFILE_COLS})`);
  if (error) throw error;
  return (data || []).map((r) => r.hidden).filter(Boolean);
}
export async function hideStoriesFrom(userId) {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from('story_hidden_from').insert({ owner_id: user.id, hidden_id: userId });
  if (error && error.code !== '23505') throw error;
}
export async function unhideStoriesFrom(userId) {
  const { error } = await supabase.from('story_hidden_from').delete().eq('hidden_id', userId);
  if (error) throw error;
}
