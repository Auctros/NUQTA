# Google Calendar (read-only import)

NUQTA can import events from Google Calendar into the local Calendar view. The
integration is optional and read-only: NUQTA never creates, edits, or deletes
anything in a Google account.

## What is stored

- The last event snapshot and calendar list live in `nuqta_google_calendar_v1`
  (localStorage) with an IndexedDB mirror.
- The OAuth access token lives in JavaScript memory only. It is never written to
  localStorage, IndexedDB, a URL, a log line, or a backup.
- The snapshot is excluded from NUQTA backups and from the sync server. Google
  events are a refreshable cache, not native NUQTA records.
- A page reload therefore asks the user to reconnect. That is deliberate: the
  browser-only token flow has no refresh token.

## Google Cloud setup

1. Create or select a project in the Google Cloud Console.
2. Enable **Google Calendar API**.
3. Configure the OAuth consent screen. The scope NUQTA requests is
   `https://www.googleapis.com/auth/calendar.readonly`.
4. Create an OAuth client of type **Web application**. Do not create a client
   secret; the browser flow does not need one.
5. Add every origin that serves NUQTA under **Authorized JavaScript origins**:
   - `http://localhost:5173` for Vite development
   - the GitHub Pages origin, for example `https://auctros.github.io`
6. Copy the client ID (it ends in `.apps.googleusercontent.com`).

## Configure the build

The client ID is public and is compiled into the bundle:

```bash
VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com npm run build
```

For the GitHub Pages demo, add the same value as a repository **variable**
named `VITE_GOOGLE_CLIENT_ID` (Settings → Secrets and variables → Actions →
Variables). The `demo` workflow passes it to `npm run build`. Leave it unset to
ship the integration disabled; the rest of NUQTA remains fully local.

## Behaviour

- On first connect, NUQTA reads the calendar list and selects the primary
  calendar. Other calendars can be toggled in Profile → Productivity
  Connections.
- A full refresh reads a bounded window (six months back, thirteen months
  forward). Later refreshes use Google's `syncToken`; unchanged events are kept,
  changed events are replaced, and cancelled events are removed.
- A failed calendar keeps its previous snapshot. A failed authorization never
  erases cached events.
- Disconnect revokes the token and offers to keep or remove the local snapshot.
- The Calendar view shows Google events beside native tasks. Google events open
  a read-only detail sheet with an optional link back to Google Calendar.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `Needs setup` in Profile | `VITE_GOOGLE_CLIENT_ID` was present at build time. |
| `origin_mismatch` or `redirect_uri_mismatch` | The exact page origin is in Authorized JavaScript origins, including scheme and port. |
| `Access blocked` | The OAuth consent screen is in testing mode and the signed-in account is not a test user, or the Calendar API is not enabled. |
| `Google Calendar API is not enabled` | Enable the Calendar API in the same Google Cloud project as the client ID. |
| Sign-in does not load | A content blocker or the CSP is blocking `accounts.google.com`. NUQTA pins only the Google origins it needs in `index.html`. |

## Security boundaries

- Network access is limited to `www.googleapis.com` (Calendar API) and
  `oauth2.googleapis.com` (token revocation). Identity Services loads from
  `accounts.google.com`; the consent frame uses the same origin.
- Only `src/lib/integrations/googleCalendar/client.ts` may call Google. It sends
  the token in an `Authorization` header, never in a query string.
- Event links are accepted only when they are HTTPS. Restored snapshots are
  re-validated on read.
- No server, no refresh token, and no AI service is involved.
