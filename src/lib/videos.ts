import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { fileName, Shape, Video, VideoOut } from './videoRules';

// The finished videos (migration 20270110090000): everyone reads, functions write.
export const useVideos = () => useQuery({
  queryKey: ['studio', 'videos'],
  queryFn: async (): Promise<Video[]> => {
    const [v, o] = await Promise.all([
      supabase.from('studio_videos').select('id, film, grp, sort, name, about, language, seconds, voice, cover, tall, wide, tall_bytes, wide_bytes').order('sort'),
      supabase.from('studio_video_posts').select('video_id, platform, posted_on, url'),
    ]);
    const bad = v.error ?? o.error; if (bad) throw bad;
    const out = (o.data ?? []) as VideoOut[];
    return ((v.data ?? []) as Omit<Video, 'out'>[]).map((x) => ({ ...x, out: out.filter((y) => y.video_id === x.id) }));
  },
});
/** Saves the file with a name people understand. The link works for one hour. */
export async function downloadVideo(v: Video, shape: Shape) {
  const { data, error } = await supabase.storage.from('studio').createSignedUrl(v[shape]!, 3600, { download: fileName(v, shape) });
  if (error || !data) throw new Error('The video could not be opened. Check the connection and try again.');
  const a = document.createElement('a'); a.href = data.signedUrl; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
}
