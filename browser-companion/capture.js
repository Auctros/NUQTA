async function extractPlaylistFromPage() {
  const playlistId = new URL(location.href).searchParams.get('list');
  if (!playlistId) return { diagnostic: 'No list= playlist ID found in page URL: ' + location.href };
  const cfg = window.ytcfg?.get;
  const apiKey = cfg?.('INNERTUBE_API_KEY');
  const context = cfg?.('INNERTUBE_CONTEXT');
  if (!apiKey || !context) throw new Error('YouTube config is not ready. Reload the playlist page and try again.');
  const endpoint = new URL('/youtubei/v1/browse', location.origin);
  endpoint.searchParams.set('key', apiKey);
  endpoint.searchParams.set('prettyPrint', 'false');
  const headers = {
    'Content-Type': 'application/json',
    'X-Origin': location.origin,
    'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') || 1),
    'X-Youtube-Client-Version': String(cfg('INNERTUBE_CLIENT_VERSION') || ''),
    'X-Goog-AuthUser': String(cfg('SESSION_INDEX') || 0)
  };
  const browse = async payload => {
    const res = await fetch(endpoint.href, { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context, ...payload }) });
    if (!res.ok) throw new Error('YouTube playlist request failed (' + res.status + ').');
    return res.json();
  };
  const walk = (node, fn) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(item => walk(item, fn)); return; }
    fn(node);
    Object.values(node).forEach(value => { if (value && typeof value === 'object') walk(value, fn); });
  };
  const text = v => v?.simpleText || v?.runs?.map(r => r.text || '').join('') || v?.content || '';
  const durationToSeconds = value => { if (!value) return 0; const parts = value.trim().split(':').map(Number); if (parts.some(n => !Number.isFinite(n))) return 0; return parts.reduce((total, n) => total * 60 + n, 0); };
  const videos = [], seen = new Set();
  // Only extract renderers from YouTube's playlist-video containers. Walking the entire
  // browse response for playlistVideoRenderer also captures recommendation/sidebar rows,
  // which can silently mix unrelated videos into the user's course.
  const absorb = data => {
    const containers = [];
    walk(data, node => {
      if (node.playlistVideoListRenderer?.contents) containers.push(node.playlistVideoListRenderer.contents);
      if (node.playlistVideoListContinuation?.contents) containers.push(node.playlistVideoListContinuation.contents);
    });
    for (const contents of containers) walk(contents, node => {
      const r = node.playlistVideoRenderer;
      if (!r?.videoId || seen.has(r.videoId)) return;
      // The renderer is scoped to YouTube's playlist-video list container.
      // YouTube omits playlistSetVideoId in some playlist page/client variants.
      // Reject only rows whose endpoint explicitly points at another playlist.
      const watchEndpoint = r.navigationEndpoint?.watchEndpoint;
      if (watchEndpoint?.playlistId && watchEndpoint.playlistId !== playlistId) return;
      seen.add(r.videoId);
      const durationText = text(r.lengthText);
      const parts = durationText.split(':').map(Number);
      const durationSeconds = parts.length && parts.every(Number.isFinite) ? parts.reduce((acc,n)=>acc*60+n,0) : 0;
      videos.push({ videoId:r.videoId, title:text(r.title)||'Untitled video', position:Number(text(r.index))||videos.length+1,
        durationSeconds:durationSeconds||undefined, thumbnailUrl:r.thumbnail?.thumbnails?.slice(-1)[0]?.url||'https://i.ytimg.com/vi/'+r.videoId+'/hqdefault.jpg',
        channelTitle:text(r.shortBylineText), unavailable:r.isPlayable===false });
    });
  };
  const getToken = data => { let token=''; walk(data,node=>{if(!token&&typeof node.continuationCommand?.token==='string')token=node.continuationCommand.token;}); return token||null; };
  let data = await browse({ browseId:'VL'+playlistId });
  // Keep the first browse response: YouTube puts playlist-owner metadata in
  // the header/sidebar there, while continuation responses may omit it.
  const initialData = data;
  absorb(data);
  // YouTube sometimes changes the browse response tree. As a guarded fallback,
  // collect renderers anywhere in the response only when they explicitly identify
  // this playlist (playlistSetVideoId or watchEndpoint.playlistId).
  const absorbExplicitPlaylistMatches = response => walk(response, node => {
    const r = node.playlistVideoRenderer;
    if (!r?.videoId || seen.has(r.videoId)) return;
    const endpointPlaylistId = r.navigationEndpoint?.watchEndpoint?.playlistId;
    if (r.playlistSetVideoId !== playlistId && endpointPlaylistId !== playlistId) return;
    seen.add(r.videoId);
    const durationText = text(r.lengthText);
    const parts = durationText.split(':').map(Number);
    const durationSeconds = parts.length && parts.every(Number.isFinite) ? parts.reduce((acc,n)=>acc*60+n,0) : 0;
    videos.push({ videoId:r.videoId, title:text(r.title)||'Untitled video', position:Number(text(r.index))||videos.length+1,
      durationSeconds:durationSeconds||undefined, thumbnailUrl:r.thumbnail?.thumbnails?.slice(-1)[0]?.url||'https://i.ytimg.com/vi/'+r.videoId+'/hqdefault.jpg',
      channelTitle:text(r.shortBylineText), unavailable:r.isPlayable===false });
  });
  let token=getToken(data), pages=1;
  while(token && pages<200) {
    await new Promise(resolve=>setTimeout(resolve,650));
    data=await browse({continuation:token});
    const previous=videos.length; absorb(data); token=getToken(data); pages++;
    if(videos.length===previous && token) throw new Error('YouTube returned a continuation page without new playlist videos.');
  }
  if (!videos.length) {
    absorbExplicitPlaylistMatches(initialData);
    if (data !== initialData) absorbExplicitPlaylistMatches(data);
  }
  // InnerTube is the source of truth: it returned correctly ordered, titled videos
  // in the verified 2026-12-06 export. Do not overwrite good records with arbitrary
  // page descendants (thumbnail badges and Watch later controls are inside each row).
  const isBadVideoTitle = value => {
    const title = (value || '').replace(/\s+/g, ' ').trim();
    return !title || title === 'Untitled video' || /^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(title) || /^(watch later|add to queue|share|download)$/i.test(title);
  };
  const durationFrom = value => {
    const raw = (value || '').trim();
    const clock = raw.match(/(?:\d{1,2}:)?\d{1,2}:\d{2}$/);
    if (clock) return clock[0].split(':').map(Number).reduce((total, part) => total * 60 + part, 0);
    let seconds = 0;
    for (const part of raw.matchAll(/(\d+)\s+(hours?|minutes?|seconds?)/gi)) {
      const unit = part[2].toLowerCase();
      seconds += Number(part[1]) * (unit.startsWith('hour') ? 3600 : unit.startsWith('minute') ? 60 : 1);
    }
    return seconds;
  };
  if (videos.length) {
    // Reconcile only against a complete matching DOM list; partial DOM is never
    // allowed to replace or reorder InnerTube's complete playlist data.
    // Read only the actual heading, never generic [title]/aria-label controls.
    const rows = [...document.querySelectorAll('yt-lockup-view-model, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer')];
    const domVideos = [];
    const domSeen = new Set();
    for (const row of rows) {
      const links = [...row.querySelectorAll('a[href*="watch?v="]')];
      const link = links.find(anchor => {
        try {
          const url = new URL(anchor.href, location.origin);
          const linkedPlaylist = url.searchParams.get('list');
          return url.searchParams.has('v') && (linkedPlaylist === playlistId || (!linkedPlaylist && url.searchParams.has('index')));
        } catch { return false; }
      });
      if (!link) continue;
      let url;
      try { url = new URL(link.href, location.origin); } catch { continue; }
      const videoId = url.searchParams.get('v');
      if (!videoId || domSeen.has(videoId)) continue;
      const heading = row.querySelector('h3.ytLockupMetadataViewModelHeadingReset, h3#video-title, h3, #video-title');
      const headingLink = heading?.querySelector('a');
      const title = [heading?.getAttribute('title'), headingLink?.getAttribute('title'), heading?.innerText, heading?.textContent]
        .map(value => (value || '').replace(/\\s+/g, ' ').trim())
        .find(value => !isBadVideoTitle(value)) || '';
      if (!title) continue;
      const durationLabel = row.querySelector('badge-shape[aria-label]')?.getAttribute('aria-label') ||
        row.querySelector('.ytBadgeShapeText, #text.ytd-thumbnail-overlay-time-status-renderer, ytd-thumbnail-overlay-time-status-renderer')?.textContent || '';
      const durationSeconds = durationFrom(durationLabel);
      domSeen.add(videoId);
      domVideos.push({
        videoId, title, position: domVideos.length + 1,
        durationSeconds: durationSeconds || undefined,
        thumbnailUrl: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
        channelTitle: '', unavailable: false
      });
    }
    const innerTubeIds = new Set(videos.map(video => video.videoId));
    const domIsExactMatch = domVideos.length === videos.length && domVideos.every(video => innerTubeIds.has(video.videoId));
    if (domIsExactMatch) {
      // Only when both sources contain the exact same complete set do we trust
      // the rendered DOM order and its heading text as a coherent replacement.
      const innerTubeById = new Map(videos.map(video => [video.videoId, video]));
      videos.splice(0, videos.length, ...domVideos.map((domVideo, index) => ({
        ...innerTubeById.get(domVideo.videoId),
        title: domVideo.title,
        position: index + 1,
        durationSeconds: domVideo.durationSeconds || innerTubeById.get(domVideo.videoId).durationSeconds
      })));
    } else {
      // Partial DOM: repair invalid titles by video ID only; preserve all InnerTube
      // records and positions rather than dropping videos or reordering a partial list.
      const domById = new Map(domVideos.map(video => [video.videoId, video]));
      for (const video of videos) {
        const domVideo = domById.get(video.videoId);
        if (isBadVideoTitle(video.title) && domVideo) video.title = domVideo.title;
      }
    }
  }
  const titledCount = videos.filter(video => video.title && video.title !== 'Untitled video' && !/^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(video.title.trim())).length;
  if (titledCount < Math.ceil(videos.length * 0.8)) {
    throw new Error('Playlist capture is incomplete: only ' + titledCount + ' of ' + videos.length + ' video titles were detected. Scroll through the playlist until its titles load, then capture again.');
  }
  videos.sort((a,b)=>a.position-b.position);
  videos.forEach((v,i)=>v.position=i+1);
  let metadata=null, header=null, sidebarOwner=null;
  // Search both the original playlist response and the last continuation page.
  for (const response of [initialData, data]) {
    walk(response,node=>{
      if(!metadata&&node.playlistMetadataRenderer) metadata=node.playlistMetadataRenderer;
      if(!header&&node.playlistHeaderRenderer) header=node.playlistHeaderRenderer;
      if(!sidebarOwner&&node.playlistSidebarSecondaryInfoRenderer?.videoOwner?.videoOwnerRenderer) {
        sidebarOwner=node.playlistSidebarSecondaryInfoRenderer.videoOwner.videoOwnerRenderer;
      }
    });
  }
  const first=videos[0];
  // Resolve the title from a currently visible playlist header element. YouTube is an SPA:
  // document.title and hidden/retained renderers can belong to the playlist visited previously.
  const titleSelectors = [
    'ytd-playlist-header-renderer #title',
    'ytd-playlist-header-renderer yt-dynamic-text-view-model h1',
    'ytd-playlist-header-renderer h1',
    'yt-page-header-renderer #title',
    'yt-dynamic-text-view-model h1'
  ];
  const pagePlaylistTitle = titleSelectors
    .flatMap(selector => [...document.querySelectorAll(selector)])
    .filter(node => node.getClientRects().length && node.closest('[hidden], [aria-hidden="true"]') === null)
    .map(node => (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim())
    .find(value => value && value.length < 180 && !/^(home|shorts|subscriptions)$/i.test(value)) || '';
  const documentPlaylistTitle = document.title.replace(/\s+-\s+YouTube$/, '').trim();
  const title = pagePlaylistTitle || text(header?.title) || text(metadata?.title) || documentPlaylistTitle || playlistId;
  const ownerFromPage = [
    text(header?.ownerText),
    text(header?.byline),
    text(sidebarOwner?.title),
    text(sidebarOwner?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl),
    document.querySelector('ytd-playlist-header-renderer #owner-text a')?.textContent,
    document.querySelector('ytd-playlist-header-renderer #owner #channel-name a')?.textContent,
    document.querySelector('ytd-playlist-header-renderer ytd-channel-name a')?.textContent,
    document.querySelector('ytd-playlist-sidebar-primary-info-renderer #owner-text a')?.textContent,
    document.querySelector('ytd-playlist-header-renderer #owner a')?.textContent
  ].map(value => (value || '').replace(/\s+/g,' ').trim()).find(Boolean);
  const channelTitle=ownerFromPage||text(metadata?.owner)||first.channelTitle||'';
  const description=text(metadata?.description)||text(header?.description)||document.querySelector('ytd-playlist-header-renderer #description')?.textContent?.trim()||'';
  const playlistThumbnail = metadata?.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
    header?.playlistHeaderBanner?.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
    document.querySelector('ytd-playlist-header-renderer img')?.src || first.thumbnailUrl;
  return {playlistId,title,channelTitle,description,thumbnailUrl:playlistThumbnail,itemCount:videos.length,videos,truncated:Boolean(token)};
}