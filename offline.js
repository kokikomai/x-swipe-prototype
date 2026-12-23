'use strict';

// オフラインでも下書きを書けるようにする（キャッシュの中身と決まりは sw.js）。
// 登録するのは GitHub Pages（*.github.io）と手元の静的テストサーバー（localhost など。API サーバーの :3200 は除く）だけ。
// ほかのホスト（独自ドメイン、AWS など）では何もキャッシュせず、以前の ./sw.js の登録が残っていれば外す。
// 新しい版にはページを読み込み直さずに裏で切り替え、次に開いたときから使う（書きかけの下書きはそのまま）。
// 端末がオフラインの間だけ、ヘッダーの下に小さく状態を出す（AI など通信が要る機能が使えない理由と、下書きが残ることを伝える）。
(() => {
  const { hostname, port } = location;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const allowed = hostname.endsWith('.github.io') || (local && port !== '3200');
  const script = new URL('./sw.js', document.baseURI).href;
  const scope = new URL('./', document.baseURI).href;
  const checkEvery = 30 * 60 * 1000;
  const offlineMessage = 'オフラインです。下書きはこの端末に保存されます';
  let note;

  // ---------- オフライン表示 ----------
  function createNote() {
    const element = document.createElement('p');
    element.id = 'offline-note';
    element.className = 'header-note';
    element.setAttribute('role', 'status');
    element.hidden = true;
    element.style.display = 'flex'; // .header-note は最初は表示しない決まり。オンライン中は [hidden] が優先される
    element.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">'
      + '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg><span></span>';
    const anchor = document.getElementById('posted-note');
    if (anchor) anchor.after(element);
    else document.querySelector('header')?.append(element);
    return element;
  }

  function showStatus() {
    const offline = navigator.onLine === false;
    if (!note && !offline) return;
    note ||= createNote();
    if (note.hidden === !offline) return;
    note.hidden = !offline;
    // 表示してから文言を入れると、読み上げにも伝わる
    requestAnimationFrame(() => { note.lastChild.textContent = note.hidden ? '' : offlineMessage; });
  }

  window.addEventListener('online', showStatus);
  window.addEventListener('offline', showStatus);
  showStatus();

  // ---------- Service Worker ----------
  if (!('serviceWorker' in navigator)) return;

  if (!allowed) {
    navigator.serviceWorker.getRegistrations().then(registrations => {
      for (const registration of registrations) {
        const worker = registration.active || registration.waiting || registration.installing;
        if (registration.scope === scope && worker?.scriptURL === script) registration.unregister();
      }
    }).catch(() => {});
    return;
  }

  function watch(registration) {
    // ここに来るのはこのページの読み込みが終わったあと。準備のできた新しい版に切り替えてもらう。
    // このページは今の版のまま動き続け、次に開いたとき（再読み込みを含む）から新しい版を丸ごと使う。
    const activate = () => registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
    const track = worker => worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') activate();
    });
    activate();
    track(registration.installing);
    registration.addEventListener('updatefound', () => track(registration.installing));

    // 開いたままのホーム画面アプリでも、前面に戻ったときや通信が戻ったときに再デプロイを見つける
    let checked = Date.now();
    const check = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false || Date.now() - checked < checkEvery) return;
      checked = Date.now();
      registration.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);

    if (local) navigator.serviceWorker.ready.then(reportUncached).catch(() => {});
  }

  // 手元のテストサーバーだけ: このページが読んだのに sw.js の ASSETS にないファイルをコンソールに出す
  async function reportUncached() {
    const missing = [];
    for (const entry of performance.getEntriesByType('resource')) {
      if (!['script', 'link', 'css', 'img'].includes(entry.initiatorType) || !entry.name.startsWith(scope)) continue;
      if (!await caches.match(entry.name)) missing.push(entry.name);
    }
    if (missing.length) console.warn('[offline] sw.js の ASSETS にないため、オフラインでは読み込めません:', missing);
  }

  function register() {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then(watch)
      .catch(error => console.warn('[offline] オフライン用の準備ができませんでした', error));
  }

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
})();
