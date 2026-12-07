import { describe, expect, it } from 'vitest';
import { readSharedPlaylistTarget } from '../src/lib/youtubeShareTarget';
const PLAYLIST = 'PLillGF-RfqbbnE1ZyYY0k8XLKzWVC5cU4';
const URL = 'https://www.youtube.com/playlist?list=' + PLAYLIST;
describe('readSharedPlaylistTarget', () => {
  it('ignores normal app launches without share parameters', () => {
    expect(readSharedPlaylistTarget('')).toEqual({ status: 'none' });
    expect(readSharedPlaylistTarget('?tab=courses')).toEqual({ status: 'none' });
  });
  it('reads the URL field from an Android share sheet', () => {
    expect(readSharedPlaylistTarget('?url=' + encodeURIComponent(URL))).toEqual({ status: 'ok', playlistId: PLAYLIST });
  });
  it('extracts a playlist URL embedded in shared text', () => {
    const text = 'My study playlist\n' + URL;
    expect(readSharedPlaylistTarget('?text=' + encodeURIComponent(text))).toEqual({ status: 'ok', playlistId: PLAYLIST });
  });
  it('accepts a video URL when it carries playlist context', () => {
    const shared = 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=' + PLAYLIST;
    expect(readSharedPlaylistTarget('?text=' + encodeURIComponent(shared))).toEqual({ status: 'ok', playlistId: PLAYLIST });
  });
  it('rejects non-YouTube links and single videos without playlist context', () => {
    expect(readSharedPlaylistTarget('?url=' + encodeURIComponent('https://example.com'))).toEqual({ status: 'invalid' });
    expect(readSharedPlaylistTarget('?text=' + encodeURIComponent('https://youtube.com/watch?v=dQw4w9WgXcQ'))).toEqual({ status: 'invalid' });
  });
});