# NUQTA Browser Companion

A Manifest V3 Chrome/Edge extension for capturing a public YouTube playlist and sending it directly to an open NUQTA app tab.

## Install for local testing

1. Open edge://extensions or chrome://extensions.
2. Enable Developer mode.
3. Choose Load unpacked.
4. Select this browser-companion folder.
5. Keep NUQTA open in another tab. The preferred target is https://ali.tail7da1d8.ts.net/. The extension also supports http://localhost:3000 and http://127.0.0.1:3000. The published GitHub Pages app is also recognized.
6. Open a public YouTube playlist page (youtube.com/playlist?list=...).
7. Click NUQTA Companion, then choose Send playlist to NUQTA.

## Scope and current limitations

- No Google API key or NUQTA backend endpoint is used. Capture reads YouTube page data and the page's same-origin InnerTube playlist response.
- The extension requires a user click, reads the active YouTube tab with activeTab, and sends the captured payload to an open NUQTA tab.
- When multiple NUQTA tabs are open, the sync-enabled ali.tail7da1d8.ts.net instance is preferred, followed by localhost, then GitHub Pages.
- YouTube may lazy-load/virtualize playlist rows; large playlists can be incomplete. Pagination/lazy-loading support is not implemented yet.
- This uses page-rendered YouTube data, not a documented YouTube API. Treat it as an experimental personal prototype.

## Files

- manifest.json: MV3 permissions and popup registration
- popup.html, popup.css: popup UI
- popup.js: capture, direct NUQTA delivery, and transfer status