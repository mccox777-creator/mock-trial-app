import { Platform } from 'react-native';

/**
 * Stock photos and the hero video live in public/media (free Pexels licence, see public/media/CREDITS.md). The website
 * serves them from its own folder; the phone app loads the same files from the live site.
 */
export function mediaUrl(file: string): string {
  return Platform.OS === 'web' ? `/media/${file}` : `https://app.mocktrialcentral.com/media/${file}`;
}

export const HERO_VIDEO = 'hero.mp4';
export const HERO_POSTER = 'hero-poster.jpg';

const COVERS = ['courtroom-us.jpg', 'courthouse.jpg', 'courtroom-wood.jpg', 'courthouse-dome.jpg', 'courtroom-grand.jpg', 'counsel-table.jpg'];

/** A stable stock cover photo for a competition, until organizers can upload their own. */
export function coverFile(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
}

/** The video id from a YouTube watch link (links are stored as https://www.youtube.com/watch?v=ID). */
export function youtubeId(url: string): string | null {
  const m = url.match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
  return m ? m[1] : null;
}

export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** A school or team's initials and a steady crest color, for list rows without logos. */
const CRESTS = ['#0B1F3F', '#7A1F2B', '#1E5B3A', '#5B2A86', '#8A5A00', '#1F4E79', '#6B1E1E', '#2E4A3F', '#3A3A7A', '#7A4A1F'];
export function crestOf(name: string): { initials: string; color: string } {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(of|the|at|and|school|law|university|college)$/i.test(w));
  const initials = (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? name).slice(0, 2)).toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 17 + ch.charCodeAt(0)) >>> 0;
  return { initials, color: CRESTS[h % CRESTS.length] };
}
