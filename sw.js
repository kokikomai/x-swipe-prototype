'use strict';
/*
 * オフラインでも下書きを書けるように、アプリの静的ファイル（アプリシェル）だけをキャッシュする。登録は offline.js。
 *
 * 動くホスト: GitHub Pages（*.github.io）と手元の静的テストサーバー（localhost / 127.0.0.1 / [::1]、
 *   API サーバーの :3200 は除く）だけ。ほか（独自ドメイン、AWS など）ではインストールを失敗させ、登録も外す。
 * キャッシュするもの: 下の ASSETS（このフォルダ ./ の公開ファイル）だけ。版ごとにブラウザや CDN に残った
 *   古い写しを避けて取り直し、全部そろったときだけ使う。ページは毎回1つの版から丸ごと読むので、HTML・JS・CSS の版が混ざらない。
 * キャッシュしないもの: ASSETS 以外のすべて（/api、AI の API などほかのオリジン、GET 以外、ログインが要るもの）。
 *   ページはクエリ付きで開いても、クエリなしで保存した1つを返すだけ（URL ごとには保存しない）。?reset 付きはキャッシュから開かない。
 *   アプリの保存データ（localStorage / IndexedDB）には触れない。
 *
 * デプロイのたびに（手動）: ASSETS のファイルを変えたら VERSION を上げる。index.html・app.js・manifest.webmanifest の
 *   ?v= を変えたり、読み込むファイルを増やしたりしたら ASSETS も合わせる。新しい版は裏で準備され、
 *   開いているページは読み込み直さずにそのまま動き、次に開いたとき（再読み込みを含む）から新しい版になる。
 */
const VERSION = '2026-12-24.4';

const ASSETS = [
  './',
  './manifest.webmanifest',
  './favicon.svg?v=16',
  './favicon-32x32.png?v=16',
  './favicon.ico?v=16',
  './apple-touch-icon.png?v=16',
  './icon-192.png?v=16',
  './icon-512.png?v=16',
  './appearance.js',
  './style.css',
  './vault.css',
  './coach.css',
  './planner.css',
  './history.css',
  './writer.css',
  './blend.css',
  './research-preview.css',
  './rejections.css',
  './gestures.css?v=17',
  './brain-data.js',
  './sample-profile.js',
  './rules.js',
  './rojin-data.js',
  './research-preview.js',
  './planner.js',
  './app.js',
  './vault.js',
  './coach.js',
  './history.js',
  './signals.js',
  './writer.js',
  './rejections.js',
  './blend-engine.js',
  './blend.js',
  './offline.js',
];

const { hostname, port } = self.location;
const ALLOWED = hostname.endsWith('.github.io')
  || (['localhost', '127.0.0.1', '[::1]'].includes(hostname) && port !== '3200');
// 同じオリジンのほかのアプリのキャッシュに触れないよう、名前にスコープを入れる（この形は版をまたいで変えない）
const PREFIX = 'y-offline:' + new URL(self.registration.scope).pathname + ':';
const CACHE = PREFIX + VERSION;
const SHELL = new URL('./', self.location.href).href;
const PAGES = new Set([SHELL, SHELL + 'index.html']);
const URLS = ASSETS.map(path => new URL(path, self.location.href).href);
const CACHED = new Set(URLS);
const networkPages = new Set(); // ?reset で開いたページ。そのページのファイルもネットワークから読み、版を混ぜない
let healing;

self.addEventListener('install', event => {
  event.waitUntil(ALLOWED ? precache() : retire());
});

async function precache() {
  const controller = new AbortController();
  try {
    const responses = await Promise.all(URLS.map(url => download(url, controller.signal)));
    const cache = await caches.open(CACHE);
    await Promise.all(URLS.map((url, index) => cache.put(url, responses[index])));
  } catch (error) {
    controller.abort();
    throw error; // 1つでも欠けたらこの版は使わない（今の版がそのまま動く）
  }
}

async function download(url, signal) {
  const fresh = new URL(url);
  fresh.searchParams.set('__sw', VERSION); // 版ごとに別の URL にして、ブラウザや CDN に残った古いファイルを避ける
  const response = await fetch(fresh, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal });
  const html = /^text\/html\b/i.test(response.headers.get('content-type') || '');
  // 公開ファイルそのものだけを入れる（転送＝ログイン画面、エラー、見つからないファイルの代わりの HTML は不可）
  if (response.status !== 200 || response.type !== 'basic' || html !== (url === SHELL)) {
    throw new Error('[offline] ' + url + ' をキャッシュできません');
  }
  const headers = new Headers(response.headers);
  for (const name of ['content-encoding', 'content-length', 'vary']) headers.delete(name);
  // 作り直した Response は URL を持たないので、開いたページの URL（クエリを含む）がそのまま使われる
  return new Response(await response.blob(), { statusText: response.statusText, headers });
}

async function retire() {
  await removeCaches(() => true);
  await self.registration.unregister();
  throw new Error('[offline] このホストではオフライン用キャッシュを使いません');
}

async function removeCaches(match) {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith(PREFIX) && match(name)).map(name => caches.delete(name)));
}

self.addEventListener('activate', event => {
  event.waitUntil(removeCaches(name => name !== CACHE));
});

// offline.js が、自分のページを読み込み終えてから送る。版をまたいで同じ形を保つこと。
self.addEventListener('message', event => {
  if (ALLOWED && event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (!ALLOWED || request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    if (!PAGES.has(url.origin + url.pathname)) return;
    if (url.searchParams.has('reset')) {
      // ?reset は端末のデータを初期化するので、キャッシュからは開かない（オフラインなら開けないだけで、何も消えない）
      if (event.resultingClientId) networkPages.add(event.resultingClientId);
      return;
    }
    // 転送せずにその場で返すので、開いた URL も画面の状態もそのまま
    event.respondWith(fromCache(SHELL, event));
  } else if (CACHED.has(url.href) && !networkPages.has(event.clientId)) {
    event.respondWith(fromCache(url.href, event));
  }
});

async function fromCache(url, event) {
  const cached = await caches.match(url, { cacheName: CACHE });
  if (cached) return cached;
  // キャッシュが消されていた（容量の整理など）ときはネットワークで開き、裏で同じ版を取り直す
  if (url === SHELL) {
    try { event.waitUntil(heal()); } catch { /* 取り直しは続く。だめなら次の機会に */ }
  }
  return fetch(event.request);
}

function heal() {
  healing ||= precache().catch(() => {}).finally(() => { healing = undefined; });
  return healing;
}
