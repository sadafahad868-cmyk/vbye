import { supabase } from './supabase';

export async function signMany(bucket, paths, seconds = 3600) {
  const list = paths.filter(Boolean);
  const urls = {};
  if (!list.length) return urls;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(list, seconds);
  (data || []).forEach((x) => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
  return urls;
}
// Deletes every file the person uploaded (used before account deletion).
export async function removeMyFiles(uid) {
  for (const bucket of ['avatars', 'post-images', 'reels', 'stories', 'snaps']) {
    const files = [];
    let offset = 0;
    while (true) {
      const { data, error } = await supabase.storage.from(bucket).list(uid, { limit: 1000, offset });
      if (error) throw error;
      if (!data?.length) break;
      files.push(...data.map((file) => `${uid}/${file.name}`));
      if (data.length < 1000) break;
      offset += data.length;
    }
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await supabase.storage.from(bucket).remove(files.slice(i, i + 100));
      if (error) throw error;
    }
  }
}
