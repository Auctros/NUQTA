const captureButton = document.querySelector('#capture');
const notice = document.querySelector('#notice');
const preview = document.querySelector('#preview');
let captured = null;

captureButton.addEventListener('click', async () => {
  captureButton.disabled = true;
  captureButton.textContent = 'Reading playlist...';
  notice.textContent = 'Reading the playlist details from YouTube.';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:\/\/(www\.)?youtube\.com\//.test(tab.url || '')) {
      throw new Error('Open a YouTube playlist first.');
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: extractPlaylistFromPage
    });
    const injection = results?.[0];
    captured = injection?.result;
    if (injection?.error) throw new Error('Capture script injection failed: ' + (injection.error.message || JSON.stringify(injection.error)));

    // Edge/Chromium can occasionally report a null result for an async MAIN-world
    // injection on YouTube's SPA. Recover from the rendered playlist DOM in the
    // isolated world; this path is synchronous and does not depend on ytcfg.
    if (!captured || !Array.isArray(captured.videos) || !captured.videos.length) {
      const fallback = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'ISOLATED',
        func: () => {
          const playlistId = new URL(location.href).searchParams.get('list');
          if (!playlistId) return { diagnostic: 'No playlist ID in the active YouTube URL.' };
          const clean = value => (value || '').replace(/\s+/g, ' ').trim();
          const durationSecondsFrom = value => {
            const raw = clean(value);
            const clock = raw.match(/(?:\d{1,2}:)?\d{1,2}:\d{2}$/);
            if (clock) return clock[0].split(':').map(Number).reduce((total, part) => total * 60 + part, 0);
            let seconds = 0;
            for (const part of raw.matchAll(/(\d+)\s+(hours?|minutes?|seconds?)/gi)) {
              const unit = part[2].toLowerCase();
              seconds += Number(part[1]) * (unit.startsWith('hour') ? 3600 : unit.startsWith('minute') ? 60 : 1);
            }
            return seconds;
          };
          const rows = [...document.querySelectorAll('ytd-playlist-video-list-renderer ytd-playlist-video-renderer, ytd-playlist-video-renderer')];
          const videos = [], seen = new Set();
          for (const row of rows) {
            const link = row.querySelector('a#video-title[href*="watch?v="], a[href*="watch?v="]');
            if (!link) continue;
            let url;
            try { url = new URL(link.href, location.origin); } catch { continue; }
            const videoId = url.searchParams.get('v');
            const linkedList = url.searchParams.get('list');
            if (!videoId || seen.has(videoId) || (linkedList && linkedList !== playlistId)) continue;
            const titleNode = row.querySelector('#video-title, a#video-title');
            const title = clean(titleNode?.getAttribute('title') || titleNode?.textContent || link.getAttribute('title') || link.textContent);
            if (!title || /^(play all|shuffle play)$/i.test(title)) continue;
            seen.add(videoId);
            const durationText = clean(row.querySelector('#text.ytd-thumbnail-overlay-time-status-renderer, ytd-thumbnail-overlay-time-status-renderer')?.textContent);
            const parts = durationText.split(':').map(Number);
            const durationSeconds = parts.length && parts.every(Number.isFinite) ? parts.reduce((a, n) => a * 60 + n, 0) : 0;
            videos.push({ videoId, title, position: videos.length + 1, durationSeconds: durationSeconds || undefined, thumbnailUrl: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg', channelTitle: clean(row.querySelector('#channel-name')?.textContent), unavailable: false });
          }
          const titleSelectors = ['ytd-playlist-header-renderer #title','ytd-playlist-header-renderer yt-dynamic-text-view-model h1','ytd-playlist-header-renderer h1','yt-page-header-renderer #title','yt-dynamic-text-view-model h1'];
          const pageTitle = titleSelectors.flatMap(selector => [...document.querySelectorAll(selector)])
            .filter(node => node.getClientRects().length && node.closest('[hidden], [aria-hidden="true"]') === null)
            .map(node => clean(node.innerText || node.textContent))
            .find(value => value && value.length < 180) || '';
          const title = pageTitle || document.title.replace(/\s+-\s+YouTube$/, '').trim() || playlistId;
          const channelTitle = clean(document.querySelector('ytd-playlist-header-renderer #owner-text a, ytd-playlist-header-renderer #channel-name a')?.textContent);
          const thumbnailUrl = videos[0] ? videos[0].thumbnailUrl : '';
          const allWatchLinks = [...document.querySelectorAll('a[href*="watch?v="], a[href*="/watch/"]')];
          const playlistLinks = allWatchLinks.filter(link => {
            try {
              const url = new URL(link.href, location.origin);
              return url.searchParams.get('list') === playlistId || url.searchParams.has('index');
            } catch { return false; }
          });
          // Newer YouTube layouts may keep playlist links but no longer expose
          // ytd-playlist-video-renderer rows. Extract from playlist-scoped watch URLs.
          const playlistList = document.querySelector('ytd-playlist-video-list-renderer');
          const linkCandidates = playlistLinks.length
            ? playlistLinks
            : playlistList
              ? [...playlistList.querySelectorAll('a[href*="watch?v="], a[href*="/watch/"]')]
              : [];
          for (const link of linkCandidates) {
            let url;
            try { url = new URL(link.href, location.origin); } catch { continue; }
            const videoId = url.searchParams.get('v');
            const linkedList = url.searchParams.get('list');
            if (!videoId || seen.has(videoId) || (linkedList && linkedList !== playlistId)) continue;
            const row = link.closest('ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, ytmusic-responsive-list-item-renderer, ytd-rich-item-renderer, ytd-compact-video-renderer, yt-lockup-view-model') || link.parentElement;
            // In YouTube's yt-lockup layout the real video title is the heading's title/text.
            // Generic [title] and aria-label selectors can pick thumbnail badges or Watch later controls.
            const titleNode = row?.querySelector('h3.ytLockupMetadataViewModelHeadingReset, h3#video-title, h3, #video-title');
            const headingLink = titleNode?.querySelector('a');
            const title = [titleNode?.getAttribute('title'), headingLink?.getAttribute('title'), titleNode?.innerText, titleNode?.textContent]
              .map(clean).find(value => value && !/^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(value) && !/^(watch later|add to queue|share|download)$/i.test(value)) || '';
            if (!title || /^(play all|shuffle play)$/i.test(title)) continue;
            seen.add(videoId);
            const durationText = clean(row?.querySelector('badge-shape[aria-label]')?.getAttribute('aria-label') || row?.querySelector('.ytBadgeShapeText, #text.ytd-thumbnail-overlay-time-status-renderer, ytd-thumbnail-overlay-time-status-renderer, .yt-badge-shape__text')?.textContent);
            const durationSeconds = durationSecondsFrom(durationText);
            videos.push({
              videoId, title,
              position: videos.length + 1,
              durationSeconds: durationSeconds || undefined,
              thumbnailUrl: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
              channelTitle: clean(row?.querySelector('#channel-name, .yt-content-metadata-view-model__metadata-row')?.textContent),
              unavailable: false
            });
          }
          const describeLink = link => {
            const url = new URL(link.href, location.origin);
            return {
              href: link.href.slice(0, 260),
              text: clean(link.getAttribute('title') || link.getAttribute('aria-label') || link.textContent).slice(0, 140),
              parent: link.parentElement?.tagName + (link.parentElement?.className ? '.' + String(link.parentElement.className).slice(0, 100) : ''),
              videoId: url.searchParams.get('v'),
              list: url.searchParams.get('list'),
              index: url.searchParams.get('index')
            };
          };
          return {
            playlistId, title, channelTitle, description: '', thumbnailUrl,
            itemCount: videos.length, videos, truncated: false, captureMethod: 'rendered-dom',
            domRowsFound: rows.length,
            domRowsWithWatchLinks: rows.filter(row => row.querySelector('a[href*="watch?v="]')).length,
            allWatchLinks: allWatchLinks.length,
            playlistScopedLinks: playlistLinks.length,
            sampleWatchLinks: allWatchLinks.slice(0, 8).map(describeLink)
          };
        }
      });
      captured = fallback?.[0]?.result || null;
    }
    if (captured?.diagnostic) throw new Error(captured.diagnostic);
    if (!captured?.playlistId || !Array.isArray(captured.videos) || !captured.videos.length) {
      const details = JSON.stringify({ activeTab: { id: tab.id, url: tab.url || null, title: tab.title || null }, executeScriptResults: results?.length ?? null, injectionResultKeys: injection ? Object.keys(injection) : null, injectionError: injection?.error ? (injection.error.message || JSON.stringify(injection.error)) : null, resultType: injection ? typeof injection.result : 'missing', resultIsNull: injection ? injection.result === null : null, resultPreview: injection?.result === undefined ? '(undefined)' : injection?.result === null ? '(null)' : String(JSON.stringify(injection.result)).slice(0, 1200), captured: captured ? { playlistId: captured.playlistId || null, videoArray: Array.isArray(captured.videos), videoCount: captured.videos?.length ?? null, truncated: captured.truncated ?? null, title: captured.title || null, channelTitle: captured.channelTitle || null, domRowsFound: captured.domRowsFound ?? null, domRowsWithWatchLinks: captured.domRowsWithWatchLinks ?? null, allWatchLinks: captured.allWatchLinks ?? null, playlistScopedLinks: captured.playlistScopedLinks ?? null, sampleWatchLinks: captured.sampleWatchLinks ?? null, returnedKeys: Object.keys(captured) } : null });
      throw new Error('Capture returned no playlist videos. Diagnostics: ' + details + '. Reload the extension and retry.');
    }
    document.querySelector('#title').textContent = captured.title || 'YouTube Playlist';
    document.querySelector('#channel').textContent = captured.channelTitle || 'YouTube';
    document.querySelector('#count').textContent =
      captured.videos.length + ' lessons captured' + (captured.truncated ? ' | partial capture' : '');
    const cover = document.querySelector('#cover');
    if (captured.thumbnailUrl) cover.style.backgroundImage = 'url("' + captured.thumbnailUrl + '")';
    else cover.textContent = '';
    preview.classList.remove('hidden');

    captureButton.textContent = 'Sending to NUQTA...';
    notice.textContent = 'Playlist captured. Sending it directly to your NUQTA library...';

    const payload = {
      format: 'nuqta-course-import',
      version: 1,
      exportedAt: new Date().toISOString(),
      source: 'NUQTA Browser Companion',
      course: {
        playlistId: captured.playlistId,
        title: captured.title || captured.playlistId,
        description: captured.description || '',
        channelTitle: captured.channelTitle || '',
        thumbnailUrl: captured.thumbnailUrl || '',
        itemCount: captured.itemCount || captured.videos.length,
        truncated: Boolean(captured.truncated),
        videos: captured.videos
      }
    };

    const result = await sendToNuqta(payload);
    notice.textContent = result.updated
      ? 'Playlist sent to NUQTA. The existing course was updated.'
      : 'Playlist sent to NUQTA successfully. Open Courses Studio to find it.';
    captureButton.textContent = 'Send another playlist';
  } catch (error) {
    notice.textContent = error?.message || 'Could not send this playlist to NUQTA.';
    captureButton.textContent = 'Try again';
  } finally {
    captureButton.disabled = false;
  }
});

async function sendToNuqta(payload) {
  // Query all tabs (the "tabs" permission is declared in manifest), then
  // match the local app origins explicitly. URL-filter queries can otherwise
  // return an empty list in some Chromium permission configurations.
  const allTabs = await chrome.tabs.query({});
  const candidates = allTabs
    .filter((tab) => {
      if (!Number.isInteger(tab.id) || !tab.url) return false;
      try {
        const url = new URL(tab.url);
        const isLocalApp = url.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(url.hostname) &&
          url.port === '3000';
        const isSyncApp = url.protocol === 'https:' &&
          url.hostname === 'ali.tail7da1d8.ts.net';
        const isPublishedApp = url.protocol === 'https:' &&
          url.hostname === 'auctros.github.io' &&
          url.pathname.startsWith('/NUQTA/');
        return isSyncApp || isLocalApp || isPublishedApp;
      } catch {
        return false;
      }
    })
    // Prefer the user's sync-enabled local instance when several NUQTA tabs are open.
    .sort((a, b) => {
      const rank = (tab) => {
        const url = new URL(tab.url);
        if (url.hostname === 'ali.tail7da1d8.ts.net') return 0;
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return 1;
        return 2;
      };
      return rank(a) - rank(b) || (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });

  if (!candidates.length) {
    throw new Error(
      'NUQTA tab not found. Open NUQTA in another tab (https://ali.tail7da1d8.ts.net or http://localhost:3000), wait for it to load, then try again.'
    );
  }

  let lastError = null;
  for (const tab of candidates) {
    try {
      // Ensure the bridge exists even if this tab was already open when the
      // extension was reloaded or the browser skipped static content-script injection.
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'ISOLATED',
        files: ['bridge.js']
      });

      const result = await chrome.tabs.sendMessage(tab.id, {
        type: 'NUQTA_COMPANION_IMPORT',
        payload
      });
      if (result?.ok) return result;
      lastError = new Error(result?.error || 'NUQTA could not save the playlist.');
    } catch (error) {
      let permissionState = 'unknown';
      let origin = 'unknown origin';
      try {
        origin = new URL(tab.url).origin;
        permissionState = await chrome.permissions.contains({ origins: [origin + '/*'] })
          ? 'granted'
          : 'missing';
      } catch {}
      lastError = new Error(
        'Could not access NUQTA tab: ' + tab.url +
        '. Host permission for ' + origin + ' is ' + permissionState +
        '. Browser error: ' + (error?.message || String(error))
      );
    }
  }

  throw lastError || new Error('Could not connect to NUQTA.');
}