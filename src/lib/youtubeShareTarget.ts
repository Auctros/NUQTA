import { parsePlaylistLink } from './youtubeLink';
export type SharedPlaylistTarget =
  | { status: 'none' }
  | { status: 'invalid' }
  | { status: 'ok'; playlistId: string };
/** Extract only a validated YouTube playlist from Android Web Share Target fields. */
export function readSharedPlaylistTarget(search: string): SharedPlaylistTarget {
  const params = new URLSearchParams(search);
  const urlValue = params.get('url') ?? '';
  const textValue = params.get('text') ?? '';
  if (!params.has('url') && !params.has('text')) return { status: 'none' };
  const candidates = [
    urlValue,
    ...Array.from(textValue.matchAll(/https?:\/\/[^\s<>"']+/gi), (match) => match[0]),
    textValue
  ].map((value) => value.trim().replace(/[),.;!?]+$/, '')).filter(Boolean);
  for (const candidate of candidates) {
    const parsed = parsePlaylistLink(candidate);
    if (parsed.ok) return { status: 'ok', playlistId: parsed.value.playlistId };
  }
  return { status: 'invalid' };
}