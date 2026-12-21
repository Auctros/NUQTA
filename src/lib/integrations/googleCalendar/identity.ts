import { GOOGLE_CALENDAR_SCOPE } from './model';
import { GOOGLE_IDENTITY_SCRIPT } from './config';

/**
 * Google Identity Services token model.
 *
 * The access token lives in this module only. It is never written to localStorage,
 * IndexedDB, a URL, or a log. A reload therefore starts with no authorization, and the
 * UI asks the user to reconnect. That is an honest limitation of a browser-only token
 * flow; a future backend can move to the authorization-code flow with refresh tokens.
 */
export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleTokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
}

export interface GoogleIdentityApi {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: GoogleTokenResponse) => void;
        error_callback?: (error: unknown) => void;
      }) => GoogleTokenClient;
    };
  };
}

export interface GoogleAccessToken {
  accessToken: string;
  expiresAt: number;
  scope: string;
}

export type GoogleAuthErrorCode =
  | 'denied'
  | 'unavailable'
  | 'invalid_config'
  | 'timeout'
  | 'unknown';

export class GoogleAuthError extends Error {
  readonly code: GoogleAuthErrorCode;

  constructor(code: GoogleAuthErrorCode, message: string) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

export function isGoogleAuthError(error: unknown): error is GoogleAuthError {
  return error instanceof GoogleAuthError;
}

declare global {
  interface Window {
    google?: GoogleIdentityApi;
  }
}

let currentToken: GoogleAccessToken | null = null;
let identityPromise: Promise<GoogleIdentityApi> | null = null;

export function getLoadedGoogleIdentity(): GoogleIdentityApi | null {
  if (typeof window === 'undefined') return null;
  return window.google?.accounts?.oauth2 ? window.google : null;
}

export function isGoogleIdentityReady(): boolean {
  return getLoadedGoogleIdentity() !== null;
}

export function loadGoogleIdentity(): Promise<GoogleIdentityApi> {
  const loaded = getLoadedGoogleIdentity();
  if (loaded) return Promise.resolve(loaded);
  if (identityPromise) return identityPromise;
  if (typeof document === 'undefined') {
    return Promise.reject(new GoogleAuthError('unavailable', 'Google sign-in is not available in this environment.'));
  }

  identityPromise = new Promise<GoogleIdentityApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.id = 'nuqta-google-identity';
    script.src = GOOGLE_IDENTITY_SCRIPT;
    script.async = true;
    script.defer = true;
    const timeout = window.setTimeout(() => {
      identityPromise = null;
      reject(new GoogleAuthError('unavailable', 'Google sign-in did not load. Check your connection.'));
    }, 15_000);
    script.onload = () => {
      window.clearTimeout(timeout);
      const api = getLoadedGoogleIdentity();
      if (!api) {
        identityPromise = null;
        reject(new GoogleAuthError('unavailable', 'Google sign-in loaded but is unavailable.'));
        return;
      }
      resolve(api);
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      identityPromise = null;
      reject(
        new GoogleAuthError(
          'unavailable',
          'Could not load Google sign-in. Check your connection or the Content Security Policy.'
        )
      );
    };
    document.head.appendChild(script);
  });

  return identityPromise;
}

/** Warm the library when the integration UI opens, so Connect runs inside the click. */
export function preloadGoogleIdentity(): void {
  void loadGoogleIdentity().catch(() => {
    /* the Connect action reports the failure in context */
  });
}

export function isGoogleTokenUsable(token: GoogleAccessToken | null, now = Date.now()): boolean {
  return Boolean(token?.accessToken) && token!.expiresAt - 30_000 > now;
}

export function getGoogleAccessToken(now = Date.now()): string | null {
  if (!currentToken) return null;
  if (!isGoogleTokenUsable(currentToken, now)) {
    currentToken = null;
    return null;
  }
  return currentToken.accessToken;
}

export function clearGoogleAccessToken(): void {
  currentToken = null;
}

export interface RequestGoogleTokenOptions {
  clientId: string;
  loadIdentity?: () => Promise<GoogleIdentityApi>;
  timeoutMs?: number;
}

export async function requestGoogleAccessToken({
  clientId,
  loadIdentity = loadGoogleIdentity,
  timeoutMs = 120_000
}: RequestGoogleTokenOptions): Promise<GoogleAccessToken> {
  const existing = getGoogleAccessToken();
  if (existing && currentToken) return currentToken;
  if (!clientId) {
    throw new GoogleAuthError('invalid_config', 'Google OAuth client ID is not configured.');
  }

  let identity: GoogleIdentityApi;
  try {
    identity = await loadIdentity();
  } catch (error) {
    throw error instanceof GoogleAuthError
      ? error
      : new GoogleAuthError('unavailable', 'Google sign-in could not be loaded.');
  }

  return new Promise<GoogleAccessToken>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      fn();
    };
    const timeout = window.setTimeout(() => {
      finish(() => reject(new GoogleAuthError('timeout', 'Google sign-in timed out. Try again.')));
    }, timeoutMs);

    let client: GoogleTokenClient;
    try {
      client = identity.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_CALENDAR_SCOPE,
        callback: (response) => {
          if (response.error) {
            finish(() =>
              reject(
                new GoogleAuthError(
                  response.error === 'access_denied' ? 'denied' : 'unknown',
                  response.error === 'access_denied'
                    ? 'Google Calendar access was not granted.'
                    : 'Google sign-in did not complete.'
                )
              )
            );
            return;
          }
          const accessToken = response.access_token;
          if (!accessToken) {
            finish(() => reject(new GoogleAuthError('unknown', 'Google did not return an access token.')));
            return;
          }
          const expiresIn = Number(response.expires_in);
          const token: GoogleAccessToken = {
            accessToken,
            expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
            scope: response.scope ?? GOOGLE_CALENDAR_SCOPE
          };
          currentToken = token;
          finish(() => resolve(token));
        },
        error_callback: (error) => {
          const record = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {};
          const type = String(record.type ?? '');
          finish(() =>
            reject(
              new GoogleAuthError(
                type === 'popup_closed' || type === 'access_denied' ? 'denied' : 'unknown',
                type === 'popup_closed'
                  ? 'Google sign-in was closed before it finished.'
                  : 'Google sign-in did not complete.'
              )
            )
          );
        }
      });
    } catch {
      finish(() => reject(new GoogleAuthError('invalid_config', 'Google OAuth client configuration is invalid.')));
      return;
    }

    try {
      // An empty prompt lets Google reuse an existing session when possible, while a
      // first-time user still sees the official consent screen.
      client.requestAccessToken({ prompt: '' });
    } catch {
      finish(() => reject(new GoogleAuthError('unknown', 'Google sign-in could not start.')));
    }
  });
}
