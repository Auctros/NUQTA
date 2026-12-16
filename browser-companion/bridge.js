if (!globalThis.__nuqtaCompanionBridgeInstalled) {
  globalThis.__nuqtaCompanionBridgeInstalled = true;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'NUQTA_COMPANION_IMPORT') return false;

  const requestId = globalThis.crypto?.randomUUID?.() ||
    ('nuqta-' + Date.now() + '-' + Math.random().toString(36).slice(2));

  let settled = false;
  const finish = (result) => {
    if (settled) return;
    settled = true;
    window.removeEventListener('nuqta:companion-import-result', onResult);
    clearTimeout(timeout);
    sendResponse(result);
  };

  const onResult = (event) => {
    let response;
    try {
      response = JSON.parse(event.detail || '');
    } catch {
      return;
    }
    if (response.requestId === requestId) finish(response);
  };

  const timeout = setTimeout(() => finish({
    ok: false,
    error: 'NUQTA did not respond. Make sure the app is open and fully loaded, then try again.'
  }), 12000);

  window.addEventListener('nuqta:companion-import-result', onResult);
  window.dispatchEvent(new CustomEvent('nuqta:companion-import', {
    detail: JSON.stringify({ requestId, payload: message.payload })
  }));

  return true;
});

}
