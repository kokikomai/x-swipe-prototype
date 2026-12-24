'use strict';

// The X document runs in a separate origin. It receives one public status ID, never a
// draft, imported URL, account, local key or the page URL. Only built-in posts load automatically.
(() => {
  const origin = 'https://platform.twitter.com';
  const preference = 'xswipe_show_originals_v1';
  const bundled = new Set(window.ROJIN_FEED?.items || []);
  const active = new Map();
  const root = document.documentElement;
  let observer;
  let enabled = true;
  try { enabled = localStorage.getItem(preference) !== 'off'; } catch { /* session only */ }

  function statusId(value) {
    try {
      const u = new URL(value);
      if (u.protocol !== 'https:' || u.username || u.password || u.port ||
          !/^(?:(?:www|mobile)\.)?(?:twitter|x)\.com$/.test(u.hostname)) return '';
      return u.pathname.match(/^\/(?:[a-z0-9_]{1,15}|i\/web)\/status\/(\d{1,20})(?:\/|$)/i)?.[1] || '';
    } catch { return ''; }
  }

  function stop(entry) {
    clearTimeout(entry.timer);
    if (entry.frame) {
      active.delete(entry.frame.contentWindow);
      entry.frame.remove();
      entry.frame = null;
    }
  }

  function clear() {
    observer?.disconnect();
    observer = null;
    for (const entry of active.values()) stop(entry);
    active.clear();
  }

  function fallback(entry, message) {
    stop(entry);
    entry.box.style.removeProperty('min-height');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'xp-retry';
    retry.textContent = message || '元投稿をここで表示';
    retry.onclick = () => load(entry);
    entry.box.replaceChildren(retry);
    entry.box.classList.remove('xp-loading');
    entry.box.removeAttribute('aria-busy');
  }

  function load(entry) {
    const { box, id } = entry;
    if (!box.isConnected || entry.frame) return;
    if (!navigator.onLine) return fallback(entry, 'オンラインで元投稿を再読み込み');
    const frame = entry.frame = document.createElement('iframe');
    frame.title = 'Xの元投稿 ' + entry.handle;
    frame.referrerPolicy = 'no-referrer';
    frame.sandbox = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox';
    const query = new URLSearchParams({ id, lang: 'ja', dnt: 'true', theme: root.dataset.theme || 'light',
      conversation: 'none' });
    frame.src = origin + '/embed/Tweet.html?' + query;
    frame.height = entry.height || '220';
    box.classList.add('xp-loading');
    box.setAttribute('aria-busy', 'true');
    box.replaceChildren(frame);
    active.set(frame.contentWindow, entry);
    entry.timer = setTimeout(() => fallback(entry, '元投稿を再読み込み'), 12000);
  }

  window.addEventListener('message', event => {
    if (event.origin !== origin) return;
    const entry = active.get(event.source);
    const msg = event.data?.['twttr.embed'];
    const data = msg?.params?.[0];
    if (!entry || !entry.box.isConnected || String(data?.data?.tweet_id) !== entry.id) return;
    if (msg.method === 'twttr.private.resize' && Number.isFinite(data.height) && data.height >= 80) {
      entry.height = Math.min(4000, Math.ceil(data.height));
      entry.frame.height = entry.height;
      entry.box.style.removeProperty('min-height');
    } else if (msg.method === 'twttr.private.rendered') {
      clearTimeout(entry.timer);
      entry.box.classList.remove('xp-loading');
      entry.box.removeAttribute('aria-busy');
    } else if (msg.method === 'twttr.private.noResults' || msg.method === 'twttr.private.error') {
      fallback(entry, '元投稿を再読み込み');
    }
  });

  new MutationObserver(() => {
    for (const entry of [...active.values()]) {
      stop(entry);
      load(entry);
    }
  }).observe(root, { attributeFilter: ['data-theme'] });

  function render(results, items) {
    clear();
    const entries = new Map();
    const cards = results.querySelectorAll('.research-card');
    items.forEach((item, i) => {
      const box = cards[i]?.querySelector('.research-preview');
      if (!box) return;
      box.replaceChildren();
      box.style.removeProperty('min-height');
      box.classList.remove('xp-loading');
      box.removeAttribute('aria-busy');
      const id = statusId(item.url);
      if (!id || item.originalText) return;
      const entry = { id, box, handle: item.handle || '' };
      if (!bundled.has(item)) return fallback(entry);
      if (enabled) entries.set(box, entry);
    });
    const toggle = document.getElementById('research-originals');
    if (toggle) {
      toggle.hidden = !items.some(item => bundled.has(item) && !item.originalText && statusId(item.url));
      toggle.setAttribute('aria-checked', String(enabled));
      toggle.onclick = () => {
        enabled = !enabled;
        try { localStorage.setItem(preference, enabled ? 'on' : 'off'); } catch { /* session only */ }
        render(results, items);
      };
    }
    if (!entries.size) return;
    if (!('IntersectionObserver' in window)) return entries.forEach(entry => fallback(entry));
    observer = new IntersectionObserver(changes => {
      for (const change of changes) {
        const entry = entries.get(change.target);
        if (!entry || !entry.box.isConnected) continue;
        if (change.isIntersecting) load(entry);
        else if (entry.frame && entry.height) {
          // Keep the scroll position but release distant embeds on long feeds.
          stop(entry);
          entry.box.classList.add('xp-loading');
          entry.box.style.minHeight = entry.height + 'px';
        }
      }
    }, { rootMargin: '360px 0px' });
    for (const box of entries.keys()) {
      box.classList.add('xp-loading');
      observer.observe(box);
    }
  }
  window.YPreview = Object.freeze({ render, clear });
})();
