'use strict';

// Display theme (端末の設定 / ライト / ダーク) and the "local only" note on posting toasts.
// Loaded without defer in <head> so the saved theme is applied before the first paint.
(() => {
  const storageKey = 'xswipe_theme';
  const modes = ['system', 'light', 'dark'];
  const labels = { system: '端末の設定', light: 'ライト', dark: 'ダーク' };
  const barColors = { light: '#ffffff', dark: '#000000' };
  const localNote = 'この端末に記録・Xには送信していません';
  const postedMessage = /^(?:投稿しました|リプしました|引用しました|\d{1,2}:\d{2}に予約しました)$/;
  const root = document.documentElement;
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)');

  function storedMode() {
    try {
      const value = localStorage.getItem(storageKey);
      return modes.includes(value) ? value : 'system';
    } catch {
      return 'system';
    }
  }

  let mode = storedMode();

  function apply() {
    const theme = mode === 'system' ? (systemDark?.matches ? 'dark' : 'light') : mode;
    root.dataset.theme = theme;
    root.dataset.themeMode = mode;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColors[theme]);
    const button = document.getElementById('theme-toggle');
    if (!button) return;
    const next = modes[(modes.indexOf(mode) + 1) % modes.length];
    const label = '表示テーマ：' + labels[mode] + '（押すと' + labels[next] + '）';
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function cycle() {
    mode = modes[(modes.indexOf(mode) + 1) % modes.length];
    try {
      if (mode === 'system') localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, mode);
    } catch { /* The choice still applies until the page is reloaded. */ }
    apply();
    const status = document.getElementById('theme-status');
    if (status) status.textContent = '表示テーマを' + labels[mode] + 'にしました';
  }

  function watchToast() {
    const notice = document.getElementById('notice');
    const note = document.getElementById('toast-local');
    if (!notice || !note) return;
    const sync = () => {
      const text = postedMessage.test(notice.textContent.trim()) ? localNote : '';
      if (note.textContent !== text) note.textContent = text;
    };
    new MutationObserver(sync).observe(notice, { childList: true, characterData: true, subtree: true });
    sync();
  }

  apply();

  const followSystem = () => { if (mode === 'system') apply(); };
  if (systemDark?.addEventListener) systemDark.addEventListener('change', followSystem);
  else systemDark?.addListener?.(followSystem);

  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== storageKey) return;
    mode = storedMode();
    apply();
  });

  // Capture on window so the theme can change even while the app briefly ignores clicks.
  window.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('#theme-toggle')) cycle();
  }, true);

  // Lets iOS Safari show :active feedback on taps.
  document.addEventListener('touchstart', () => {}, { passive: true });

  function ready() {
    apply();
    watchToast();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
})();
