// Host side of the MCP Apps bridge for the local harness. Query: fixture=<name>, theme=light|dark,
// mode=legacy (no bridge answer, nothing is injected: checks the fallback message), tools=off (host without serverTools),
// fullscreen=off (host that only offers inline).
(async () => {
  const q = new URLSearchParams(location.search);
  const theme = q.get('theme') === 'dark' ? 'dark' : 'light';
  const frame = document.getElementById('frame');
  const log = [];
  window.__host = { log, ready: false, displayMode: 'inline' };
  document.body.classList.toggle('dark', theme === 'dark');
  const fixture = await (await fetch(`/fixtures/${q.get('fixture') || 'shopify-profit'}.json`)).json();
  document.getElementById('prompt').textContent = fixture.prompt ?? '';
  const modes = q.get('fullscreen') === 'off' ? ['inline'] : ['inline', 'fullscreen'];
  const post = (m) => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...m }, '*');
  const context = () => ({ theme, displayMode: window.__host.displayMode, availableDisplayModes: modes, locale: 'en-US', platform: 'web',
    containerDimensions: { maxHeight: 900, width: frame.clientWidth } });

  window.addEventListener('message', async (event) => {
    if (event.source !== frame.contentWindow) return;
    const m = event.data;
    if (!m || m.jsonrpc !== '2.0' || !m.method) return;
    log.push({ method: m.method, params: m.params });
    if (q.get('mode') === 'legacy') return;
    const reply = (result) => post({ id: m.id, result });
    switch (m.method) {
      case 'ui/initialize':
        return reply({ protocolVersion: '2026-01-26', hostInfo: { name: 'local-harness', version: '1.0.0' },
          hostCapabilities: { openLinks: {}, ...(q.get('tools') === 'off' ? {} : { serverTools: {} }), updateModelContext: { text: {} } }, hostContext: context() });
      case 'ui/notifications/initialized':
        if (fixture.arguments) post({ method: 'ui/notifications/tool-input', params: { arguments: fixture.arguments } });
        post({ method: 'ui/notifications/tool-result', params: fixture.result });
        window.__host.ready = true; return;
      case 'ui/notifications/size-changed':
        if (window.__host.displayMode === 'inline') frame.style.height = `${Math.max(60, m.params.height)}px`; return;
      case 'tools/call': {
        const r = await (await fetch('/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m.params) })).json();
        return r.error ? post({ id: m.id, error: r.error }) : reply(r.result);
      }
      case 'ui/request-display-mode': {
        const mode = modes.includes(m.params?.mode) ? m.params.mode : window.__host.displayMode;
        window.__host.displayMode = mode; document.body.classList.toggle('fullscreen', mode === 'fullscreen');
        if (mode === 'fullscreen') frame.style.height = '';
        reply({ mode }); post({ method: 'ui/notifications/host-context-changed', params: { displayMode: mode } }); return;
      }
      case 'ui/open-link': case 'ui/update-model-context': case 'ui/message': return reply({});
      default: if (m.id !== undefined) post({ id: m.id, error: { code: -32601, message: 'Method not found' } });
    }
  });
  frame.src = '/widget';
})();
