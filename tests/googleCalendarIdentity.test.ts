import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CLIENT_ID = '123.apps.googleusercontent.com';

function removeIdentityScript() {
  document.querySelectorAll('script#nuqta-google-identity').forEach((script) => script.remove());
  delete (window as unknown as { google?: unknown }).google;
}

describe('Google Identity Services adapter', () => {
  beforeEach(() => {
    vi.resetModules();
    removeIdentityScript();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeIdentityScript();
  });

  it('loads the official script once and resolves a token from the callback', async () => {
    const identity = await import('../src/lib/integrations/googleCalendar/identity');
    const pending = identity.requestGoogleAccessToken({ clientId: CLIENT_ID });
    await Promise.resolve();
    const script = document.querySelector<HTMLScriptElement>('script#nuqta-google-identity');
    expect(script).not.toBeNull();

    const requestAccessToken = vi.fn();
    (window as unknown as { google: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn(() => ({ requestAccessToken }))
        }
      }
    };
    requestAccessToken.mockImplementation(() => {
      const config = (window as unknown as {
        google: { accounts: { oauth2: { initTokenClient: ReturnType<typeof vi.fn> } } };
      }).google.accounts.oauth2.initTokenClient.mock.calls[0][0];
      config.callback({ access_token: 'token-1', expires_in: 3600, scope: 'calendar.readonly' });
    });
    script!.onload!(new Event('load'));

    await expect(pending).resolves.toMatchObject({
      accessToken: 'token-1',
      scope: 'calendar.readonly'
    });
    expect(identity.getGoogleAccessToken()).toBe('token-1');
    expect(document.querySelectorAll('script#nuqta-google-identity')).toHaveLength(1);
  });

  it('maps a denied consent to a denied auth error', async () => {
    const identity = await import('../src/lib/integrations/googleCalendar/identity');
    const pending = identity.requestGoogleAccessToken({ clientId: CLIENT_ID });
    await Promise.resolve();
    const script = document.querySelector<HTMLScriptElement>('script#nuqta-google-identity')!;
    (window as unknown as { google: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn(() => ({
            requestAccessToken: () => {
              const config = (window as unknown as {
                google: { accounts: { oauth2: { initTokenClient: ReturnType<typeof vi.fn> } } };
              }).google.accounts.oauth2.initTokenClient.mock.calls[0][0];
              config.callback({ error: 'access_denied' });
            }
          }))
        }
      }
    };
    script.onload!(new Event('load'));

    try {
      await pending;
      throw new Error('expected a denied consent');
    } catch (error) {
      expect(identity.isGoogleAuthError(error)).toBe(true);
      expect((error as { code: string }).code).toBe('denied');
    }
    expect(identity.getGoogleAccessToken()).toBeNull();
  });

  it('maps a script load failure without leaving a pending token', async () => {
    const identity = await import('../src/lib/integrations/googleCalendar/identity');
    const pending = identity.requestGoogleAccessToken({ clientId: CLIENT_ID });
    await Promise.resolve();
    const script = document.querySelector<HTMLScriptElement>('script#nuqta-google-identity')!;
    script.onerror!(new Event('error'));
    await expect(pending).rejects.toMatchObject({ code: 'unavailable' });
    expect(identity.getGoogleAccessToken()).toBeNull();
  });

  it('never returns a token that is already expired', async () => {
    const identity = await import('../src/lib/integrations/googleCalendar/identity');
    const pending = identity.requestGoogleAccessToken({ clientId: CLIENT_ID });
    await Promise.resolve();
    const script = document.querySelector<HTMLScriptElement>('script#nuqta-google-identity')!;
    (window as unknown as { google: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn(() => ({
            requestAccessToken: () => {
              const config = (window as unknown as {
                google: { accounts: { oauth2: { initTokenClient: ReturnType<typeof vi.fn> } } };
              }).google.accounts.oauth2.initTokenClient.mock.calls[0][0];
              config.callback({ access_token: 'expired-token', expires_in: 0 });
            }
          }))
        }
      }
    };
    script.onload!(new Event('load'));
    await expect(pending).resolves.toMatchObject({ accessToken: 'expired-token' });
    expect(identity.getGoogleAccessToken(Date.now() + 2 * 60 * 60 * 1000)).toBeNull();
  });

  it('clears the in-memory token explicitly', async () => {
    const identity = await import('../src/lib/integrations/googleCalendar/identity');
    const pending = identity.requestGoogleAccessToken({ clientId: CLIENT_ID });
    await Promise.resolve();
    const script = document.querySelector<HTMLScriptElement>('script#nuqta-google-identity')!;
    (window as unknown as { google: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn(() => ({
            requestAccessToken: () => {
              const config = (window as unknown as {
                google: { accounts: { oauth2: { initTokenClient: ReturnType<typeof vi.fn> } } };
              }).google.accounts.oauth2.initTokenClient.mock.calls[0][0];
              config.callback({ access_token: 'token-2', expires_in: 3600 });
            }
          }))
        }
      }
    };
    script.onload!(new Event('load'));
    await pending;
    identity.clearGoogleAccessToken();
    expect(identity.getGoogleAccessToken()).toBeNull();
  });
});
