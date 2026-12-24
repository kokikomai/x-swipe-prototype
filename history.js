'use strict';

/*
 * v25 自分の過去の投稿（学習用の履歴）: 取り込み・保存・一覧の管理だけを受け持つ。
 * 公開: window.YHistory.list() / owner() / mount() / open() / applyMetrics()。データや選択が変わると window に "yhistorychange" を送る。
 *   list(): 選んだ履歴のうち、除外していない自分の投稿（返信・リポスト・引用なし）を新しい順に返す。
 *     { id, text, createdAt（ISO 8601。不明は ""）, impressions, likes, reposts, replies（数。不明は null） }
 *   owner(): Xの履歴は @ なしのアカウント名か、/api/history が返した数字だけのXのID（19桁まで）、Yの採用記録は "y-local"、選んでいなければ ""。
 *   applyMetrics(ownerId, rows): cloud.js 用（同期）。選んでいるXの履歴の owner と文字列で完全に同じXのIDのときだけ、
 *     id が完全に同じ保存済みの投稿の数を新しくする。rows: [{ id, impressions, likes, reposts, replies }]。
 *     0以上の整数だけを使い、ない数では上書きしない。投稿は増やさない。数が変わった投稿の件数を返す。
 * 保存先: localStorage「xswipe_history_v1」（この端末だけ）。アカウントごとに別の履歴にして混ぜない。
 * 取り込みは自分で選んだときだけ: Xアーカイブの tweets.js（account.js）、JSON、テキスト、貼り付け。
 *   決まった項目だけを読み（eval なし）、表示はすべて textContent。接続キーは扱わない。
 * Xの履歴の投稿は、Xで確かめた反応の数を1件ずつ入力・修正できる（空欄は不明、0は0件）。
 * Yで採用した投稿（app.js の state.posted）は「採用記録を使う」を押したときだけ、別の履歴として取り込む。
 * クラウド取得は <html data-cloud="1"> のときだけ。料金の確認を押した1回につき最大50件（自動では取得しない）。
 *   「最新50件の数値を更新」は、続きの取得位置を変えずに最新の50件で反応の数を新しくする（新しい投稿は追加）。
 * 履歴を削除したら window.YWriter.forget(owner)、保存データをすべて消したら window.YWriter.reset() を呼ぶ（あれば）。
 */
(() => {
  if (window.YHistory) return;

  const STORE = 'xswipe_history_v1';
  const LOCAL = 'y-local';
  const MAX_PROFILES = 10;
  const MAX_POSTS = 3000;
  const MAX_CHARS = 1500000; // アプリ本体の保存容量を残すための上限（文字数）
  const MAX_TEXT = 25000;
  const MAX_FILE = 60 * 1024 * 1024;
  const MAX_FILES = 20;
  const MAX_ITEMS = 200000;
  const MAX_PASTE = 300000;
  const MAX_RESPONSE = 5000000;
  const MAX_COUNT = 1e12; // 反応の数の上限
  const PAGE = 20;
  const TIMEOUT = 30000;
  const MIN_DATE = Date.UTC(2006, 2, 21);
  const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
  const USER_ID = /^\d{1,19}$/; // XのアカウントのID（数字だけ）
  const ID =/^[A-Za-z0-9_.:-]{1,80}$/;
  const X_DATE = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2}) (\d{4})$/;
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
  const METRICS = ['impressions', 'likes', 'reposts', 'replies'];
  const SKIPS = { reply: '返信', repost: 'リポスト', quote: '引用', other: '別のアカウントの投稿', invalid: '本文のない項目' };
  const ACCEPT = '.js,.json,.txt,application/json,text/javascript,application/javascript,text/plain';
  const FREE = new Set(['cancel', 'filter', 'more', 'metric-edit', 'metric-cancel']);
  const SVG = 'http://www.w3.org/2000/svg';
  const METRIC_VIEW = [
    ['replies', '返信', 'M20 11a8 8 0 0 1-8 8H5l1.5-3.5A8 8 0 1 1 20 11Z'],
    ['reposts', 'リポスト', 'M17 2.5 20.5 6 17 9.5M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5M7 21.5 3.5 18 7 14.5M20.5 13v1.5a3.5 3.5 0 0 1-3.5 3.5H3.5'],
    ['likes', 'いいね', 'M12 20s-7.5-4.4-9-9.2C2 7.6 4 5 6.9 5c2.1 0 3.6 1.2 5.1 3 1.5-1.8 3-3 5.1-3C20 5 22 7.6 21 10.8 19.5 15.6 12 20 12 20Z'],
    ['impressions', '閲覧', 'M4 20h16M7 16.5V12M12 16.5V6M17 16.5V9'],
  ];
  const METRIC_TEXT = Object.fromEntries(METRIC_VIEW.map(([name, text]) => [name, text]));
  const compact = new Intl.NumberFormat('ja-JP', { notation: 'compact', maximumFractionDigits: 1 });

  class HistoryError extends Error {}

  const obj = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const arr = value => (Array.isArray(value) ? value : []);
  const norm = text => text.replace(/\s+/g, ' ').trim().toLowerCase();
  const clip = (text, size) => Array.from(text).slice(0, size).join('');
  const real = id => /^\d{1,25}$/.test(id);
  // @ なしで数字だけなら、XのID（/api/history の owner）として19桁まで通す。それ以外は15文字までのアカウント名だけ。
  const handle = value => {
    const text = typeof value === 'string' ? value.trim() : '';
    const name = text.replace(/^[@＠]/, '');
    return HANDLE.test(name) || (name === text && USER_ID.test(name)) ? name : '';
  };
  const longId = name => !HANDLE.test(name) && USER_ID.test(name); // アカウント名にはなれない16〜19桁の数字（XのID）
  const ownerLabel = name => (longId(name) ? 'X ID ' : '@') + name;
  const cursorOf = value => (typeof value === 'string' && /^[\x21-\x7e]{1,512}$/.test(value) ? value : null);
  const label = profile => (profile.kind === 'local' ? 'Yの採用記録' : ownerLabel(profile.owner));
  const cloud = () => document.documentElement.dataset.cloud === '1';
  const isQuota = error => ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error?.name) || error?.code === 22;
  const isX = raw => ['id_str', 'full_text', 'public_metrics', 'edit_history_tweet_ids', 'favorite_count'].some(name => Object.hasOwn(raw, name));
  const decode = text => text.replace(/&(amp|lt|gt|quot|apos|#39);/g, (match, name) => ENTITIES[name]);

  // ---- 読み取り（決まった項目だけを使う） ----

  function hash(text) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  function cleanText(value) {
    if (typeof value !== 'string') return '';
    let text = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    if (typeof text.toWellFormed === 'function') text = text.toWellFormed();
    text = text.trim();
    return text.length > MAX_TEXT ? clip(text, MAX_TEXT) : text;
  }

  // Xの "Wed Oct 10 20:19:24 +0000 2018" はSafariの Date.parse で読めないため自分で読む。
  function isoDate(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    let ms = NaN;
    if (typeof value === 'number' || /^\d{10,13}$/.test(text)) {
      const number = Number(value);
      ms = number < 1e11 ? number * 1000 : number;
    } else if (X_DATE.test(text)) {
      const [, month, day, hour, minute, second, sign, offsetHour, offsetMinute, year] = X_DATE.exec(text);
      const offset = (sign === '-' ? -1 : 1) * (Number(offsetHour) * 60 + Number(offsetMinute)) * 60000;
      if (MONTHS.includes(month)) {
        ms = Date.UTC(Number(year), MONTHS.indexOf(month), Number(day), Number(hour), Number(minute), Number(second)) - offset;
      }
    } else if (ISO_DATE.test(text)) {
      ms = Date.parse(text.replace(' ', 'T').replace(/\.(\d+)/, (match, digits) => '.' + (digits + '00').slice(0, 3))
        .replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    }
    return Number.isFinite(ms) && ms >= MIN_DATE && ms <= Date.now() + 864e5 ? new Date(ms).toISOString() : '';
  }

  function metric(...values) {
    for (const value of values) {
      const number = typeof value === 'number' ? value
        : typeof value === 'string' && /^\d[\d,]*$/.test(value.trim()) ? Number(value.trim().replace(/,/g, '')) : NaN;
      if (Number.isFinite(number) && number >= 0) return Math.min(Math.round(number), MAX_COUNT);
    }
    return null;
  }

  // t.co の短縮リンクは元のURLに戻し、画像のリンクは消す。
  function expandLinks(text, raw) {
    const links = new Map();
    const entities = obj(raw.entities);
    for (const url of arr(entities.urls)) {
      const { url: short, expanded_url: long, media_key: media } = obj(url);
      if (typeof short !== 'string') continue;
      if (media) links.set(short, '');
      else if (typeof long === 'string' && long.length <= 2048 && /^https?:\/\/\S+$/.test(long)) links.set(short, long);
    }
    for (const media of [...arr(entities.media), ...arr(obj(raw.extended_entities).media)]) {
      if (typeof obj(media).url === 'string') links.set(media.url, '');
    }
    return links.size ? text.replace(/https:\/\/t\.co\/[A-Za-z0-9]+/g, link => (links.has(link) ? links.get(link) : link)) : text;
  }

  function kindOf(raw, text) {
    const refs = arr(raw.referenced_tweets).map(ref => obj(ref).type);
    const tag = typeof raw.kind === 'string' ? raw.kind : typeof raw.type === 'string' ? raw.type : '';
    if (raw.retweeted_status || raw.isRetweet === true || tag === 'retweet' || tag === 'repost'
      || refs.includes('retweeted') || /^RT [@＠]\w/.test(text)) return 'repost';
    if (raw.in_reply_to_status_id_str || raw.in_reply_to_status_id || raw.in_reply_to_user_id_str || raw.in_reply_to_user_id
      || raw.in_reply_to_screen_name || raw.isReply === true || tag === 'reply' || refs.includes('replied_to')
      || /^[@＠]\w/.test(text)) return 'reply';
    if (raw.quoted_status || raw.quoted_status_id_str || raw.is_quote_status === true || raw.isQuote === true
      || tag === 'quote' || refs.includes('quoted')) return 'quote';
    return '';
  }

  function postId(raw, text, createdAt) {
    for (const value of [raw.id_str, raw.id, raw.tweet_id, raw.rest_id]) {
      if (typeof value === 'string' && ID.test(value)) return value;
      if (Number.isSafeInteger(value) && value >= 0) return String(value);
    }
    return 't-' + hash(norm(text) + '|' + createdAt);
  }

  // ownerKey があるとき、投稿に書かれたアカウント名が違えば別のアカウントとして除く。
  function normalize(input, ownerKey = '') {
    const raw = typeof input === 'string' ? { text: input } : input;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { skip: 'invalid' };
    const author = obj(raw.user).screen_name ?? raw.screen_name ?? raw.username ?? raw.owner;
    if (ownerKey && author !== undefined && author !== null && handle(author).toLowerCase() !== ownerKey) return { skip: 'other' };
    let text = [obj(raw.note_tweet).text, raw.full_text, raw.text].find(value => typeof value === 'string' && value.trim()) || '';
    if (isX(raw)) text = expandLinks(decode(text), raw);
    text = cleanText(text);
    if (!text) return { skip: 'invalid' };
    const kind = kindOf(raw, text);
    if (kind) return { skip: kind };
    const createdAt = isoDate(raw.createdAt ?? raw.created_at);
    const pm = obj(raw.public_metrics);
    return {
      post: {
        id: postId(raw, text, createdAt),
        text,
        createdAt,
        impressions: metric(raw.impressions, raw.impression_count, pm.impression_count,
          obj(raw.non_public_metrics).impression_count, obj(raw.organic_metrics).impression_count),
        likes: metric(raw.likes, raw.like_count, raw.favorite_count, pm.like_count),
        reposts: metric(raw.reposts, raw.retweet_count, raw.repost_count, pm.retweet_count),
        replies: metric(raw.replies, raw.reply_count, pm.reply_count),
      },
    };
  }

  function unwrap(item) {
    if (typeof item === 'string') return { text: item };
    const tweet = obj(item).tweet;
    return tweet && typeof tweet === 'object' ? tweet : item;
  }

  // 「---」だけの行で区切る。区切りがなければ空行で区切る。
  function splitPlain(text) {
    const body = String(text).replace(/\r\n?/g, '\n');
    const line = /^[ \t]*[-ー―=]{3,}[ \t]*$/m;
    return body.split(line.test(body) ? line : /\n[ \t]*\n/).map(part => part.trim()).filter(Boolean).map(part => ({ text: part }));
  }

  function parseJSON(text, name) {
    try {
      return JSON.parse(text);
    } catch {
      throw new HistoryError(`「${name}」を読み取れませんでした（形式が正しくありません）`);
    }
  }

  function accountOwner(list, name) {
    const owners = [...new Set(list.map(item => handle(obj(obj(item).account).username)).filter(Boolean))];
    if (owners.length !== 1) throw new HistoryError(`「${name}」のアカウント名を読み取れませんでした`);
    return owners[0];
  }

  function fromJSON(value, name) {
    if (Array.isArray(value)) {
      return value.some(item => obj(item).account) ? { owner: accountOwner(value, name), items: [] } : { owner: '', items: value.map(unwrap) };
    }
    const root = obj(value);
    const items = [root.posts, root.data, root.tweets].find(Array.isArray);
    if (!items) throw new HistoryError(`「${name}」に投稿の一覧が見つかりませんでした`);
    let owner = '';
    if (root.owner !== undefined && root.owner !== null && root.owner !== '') {
      owner = handle(root.owner);
      if (!owner) throw new HistoryError(`「${name}」のアカウント名を読み取れませんでした`);
    }
    if (items === root.data) { // X API v2 の形
      const authors = new Set(items.map(item => obj(item).author_id).filter(id => typeof id === 'string' && id));
      if (authors.size > 1) throw new HistoryError(`「${name}」には複数のアカウントの投稿が含まれています`);
      const author = handle(obj(arr(obj(root.includes).users).find(user => authors.has(obj(user).id))).username);
      if (author && owner && author.toLowerCase() !== owner.toLowerCase()) throw new HistoryError(`「${name}」のアカウント名が一致しません`);
      owner ||= author;
    }
    return { owner, items: items.map(unwrap) };
  }

  // Xアーカイブの "window.YTD.tweets.part0 = [...]" は代入の右側だけを JSON として読む。対応外の種類は null。
  function parseSource(input, name = '') {
    const text = String(input).replace(/^﻿/, '');
    const ytd = /^\s*window\.YTD\.(\w+)\.part\d+\s*=\s*/.exec(text);
    if (ytd) {
      const value = parseJSON(text.slice(ytd[0].length).replace(/;\s*$/, ''), name);
      if (!Array.isArray(value)) throw new HistoryError(`「${name}」の中身を読み取れませんでした`);
      if (ytd[1] === 'account') return { owner: accountOwner(value, name), items: [] };
      return ytd[1] === 'tweets' || ytd[1] === 'tweet' ? { owner: '', items: value.map(unwrap) } : null;
    }
    return /^\s*[[{]/.test(text) ? fromJSON(parseJSON(text, name), name) : { owner: '', items: splitPlain(text) };
  }

  // 同じID、または同じ本文で日時が食い違わないものを1件にまとめる。数は大きい方（新しい方）を残す。
  // fresh: Xから今取得した数なので、小さくなっていてもそのまま使う（ない数では上書きしない）。
  function merge(existing, incoming, fresh = false) {
    const posts = existing.map(post => ({ ...post }));
    const byId = new Map();
    const byText = new Map();
    const index = post => {
      byId.set(post.id, post);
      const key = norm(post.text);
      if (byText.has(key)) byText.get(key).push(post);
      else byText.set(key, [post]);
    };
    posts.forEach(index);
    let added = 0;
    let updated = 0;
    let same = 0;
    for (const post of incoming) {
      const hit = byId.get(post.id) || byText.get(norm(post.text))?.find(other => !(real(other.id) && real(post.id))
        && (!other.createdAt || !post.createdAt || other.createdAt === post.createdAt));
      if (!hit) {
        posts.push(post);
        index(post);
        added++;
        continue;
      }
      let changed = false;
      if (real(post.id) && !real(hit.id)) {
        byId.delete(hit.id);
        hit.id = post.id;
        byId.set(hit.id, hit);
        changed = true;
      }
      if (!hit.createdAt && post.createdAt) {
        hit.createdAt = post.createdAt;
        changed = true;
      }
      for (const name of METRICS) {
        const value = post[name] === null ? hit[name] : fresh ? post[name] : Math.max(post[name], hit[name] ?? 0);
        if (value !== hit[name]) {
          hit[name] = value;
          changed = true;
        }
      }
      if (changed) updated++;
      else same++;
    }
    posts.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return { posts, added, updated, same };
  }

  // ---- 保存（この端末の localStorage だけ） ----

  function storePost(post) {
    const out = { id: post.id, text: post.text };
    if (post.createdAt) out.createdAt = post.createdAt;
    for (const name of METRICS) if (post[name] !== null) out[name] = post[name];
    if (post.excluded) out.excluded = true;
    return out;
  }

  function fromStore(raw) {
    const { post } = normalize(raw);
    if (post && raw.excluded === true) post.excluded = true;
    return post || null;
  }

  // 読めない保存データ（壊れている・新しい版の形式）は上書きせずに残す。
  function load() {
    const next = { selected: '', profiles: new Map() };
    let raw = null;
    try { raw = localStorage.getItem(STORE); } catch { /* 保存できない環境では空で始める */ }
    if (raw === null) return { data: next, locked: false };
    let value = null;
    try { value = JSON.parse(raw); } catch { /* 下で読めないデータとして扱う */ }
    if (obj(value).v !== 1 || !Array.isArray(value.profiles)) return { data: next, locked: true };
    for (const item of value.profiles) {
      const saved = obj(item);
      const kind = saved.kind === 'local' ? 'local' : 'x';
      const owner = kind === 'local' ? LOCAL : handle(saved.owner);
      const key = owner.toLowerCase();
      if (!owner || next.profiles.has(key) || next.profiles.size >= MAX_PROFILES) continue;
      next.profiles.set(key, {
        key, kind, owner,
        updatedAt: isoDate(saved.updatedAt),
        cursor: kind === 'x' ? cursorOf(saved.cursor) : null,
        posts: merge([], arr(saved.posts).map(fromStore).filter(Boolean)).posts.slice(0, MAX_POSTS),
      });
    }
    if (next.profiles.has(value.selected)) next.selected = value.selected;
    return { data: next, locked: false };
  }

  let { data, locked } = load();

  function serialize() {
    return {
      v: 1,
      selected: data.selected,
      profiles: [...data.profiles.values()].map(({ kind, owner, updatedAt, cursor, posts }) =>
        ({ kind, owner, updatedAt, ...(cursor ? { cursor } : {}), posts: posts.map(storePost) })),
    };
  }

  // 保存の上限を超える分は、その履歴の古い投稿から減らす。減らした件数を返す。
  function fit(profile) {
    let size = JSON.stringify(serialize()).length;
    let dropped = 0;
    while (size > MAX_CHARS && profile.posts.length) {
      size -= JSON.stringify(storePost(profile.posts.pop())).length + 1;
      dropped++;
    }
    return dropped;
  }

  // 失敗したら、保存済みの内容に戻してから知らせる。
  function persist() {
    if (locked) throw new HistoryError('保存データを読み取れないため、変更できません');
    const body = JSON.stringify(serialize());
    let problem = body.length > MAX_CHARS ? 'full' : '';
    if (!problem) {
      try { localStorage.setItem(STORE, body); } catch (error) { problem = isQuota(error) ? 'full' : 'fail'; }
    }
    if (problem) {
      ({ data, locked } = load());
      throw new HistoryError(problem === 'full'
        ? '保存できる量を超えました。使わない履歴や投稿を削除してから、もう一度お試しください'
        : 'この端末に保存できませんでした');
    }
    emit();
  }

  // ---- 公開API ----

  const current = () => data.profiles.get(data.selected) || null;

  function list() {
    const profile = current();
    return profile ? profile.posts.filter(post => !post.excluded).map(({ id, text, createdAt, impressions, likes, reposts, replies }) =>
      ({ id, text, createdAt, impressions, likes, reposts, replies })) : [];
  }

  function owner() {
    return current()?.owner || '';
  }

  function emit() {
    window.dispatchEvent(new CustomEvent('yhistorychange', { detail: { owner: owner(), count: list().length } }));
  }

  // app.js のグローバルは遅れて読む。名前が変わってもこの機能が止まるだけにする。
  function appState() {
    try { return typeof state === 'object' && state ? state : null; } catch { return null; }
  }

  // ---- 画面 ----

  const ui = { open: false, groups: {}, owner: undefined, paste: '', filter: 'all', query: '', shown: PAGE, confirm: '', status: null, undo: null, focus: null, edit: null };
  let busy = '';
  let panel = null;
  let summaryNode = null;
  let bodyNode = null;
  let liveNode = null;
  let resultsNode = null;
  let textIds = 0;

  const PROPS = new Set(['hidden', 'disabled', 'multiple', 'value']);
  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (name === 'text') node.textContent = value;
      else if (name === 'class') node.className = value;
      else if (PROPS.has(name)) node[name] = value;
      else node.setAttribute(name, value === true ? '' : String(value));
    }
    node.append(...children.flat().filter(child => child !== undefined && child !== null && child !== false && child !== ''));
    return node;
  }

  function icon(d) {
    const svg = document.createElementNS(SVG, 'svg');
    const path = document.createElementNS(SVG, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }

  const button = (text, className, yh, id, describedBy) => h('button', {
    type: 'button', class: className, 'data-yh': yh, 'data-id': id, 'aria-describedby': describedBy, text,
    disabled: Boolean(busy) && !FREE.has(yh),
  });

  const confirmBox = (text, primary, paid = false) => h('div', { class: 'yh-confirm' + (paid ? ' is-paid' : '') },
    h('p', { text }), h('div', { class: 'yh-actions' }, primary, button('やめる', 'edit', 'cancel')));

  // 一覧の操作（place "live"）は読み上げだけにして、失敗したときだけ画面にも出す。
  function status(place) {
    const note = ui.status?.place === place && (place !== 'live' || ui.status.error) ? ui.status : null;
    return h('p', { class: 'yh-status' + (note?.error ? ' is-error' : '') + (busy === place ? ' is-busy' : ''), text: note?.text || '' });
  }

  function announce(text) {
    if (!liveNode) return;
    liveNode.textContent = '';
    setTimeout(() => { if (liveNode) liveNode.textContent = text; }, 60);
  }

  function dateLabel(iso, withTime = false) {
    const date = new Date(iso);
    const options = { month: 'long', day: 'numeric' };
    if (date.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
    if (withTime) Object.assign(options, { hour: '2-digit', minute: '2-digit' });
    return date.toLocaleString('ja-JP', options);
  }

  function countLabel(profile) {
    if (locked) return '読み取れないデータがあります';
    if (!profile) return data.profiles.size ? '学習に使っていません' : '未設定';
    return `${label(profile)}・${profile.posts.filter(post => !post.excluded).length}件を使用中`;
  }

  function group(name, title, note, children) {
    ui.groups[name] ??= name === 'add' && !data.profiles.size;
    const node = h('details', { class: 'yh-group' }, h('summary', {}, h('span', { text: title }), note && h('span', { class: 'yh-count', text: note })), ...children);
    node.open = ui.groups[name];
    node.addEventListener('toggle', () => { ui.groups[name] = node.open; });
    return node;
  }

  function profileView(profile) {
    const profiles = [...data.profiles.values()].sort((a, b) => (a.kind === 'local') - (b.kind === 'local') || a.owner.localeCompare(b.owner));
    if (!profiles.length) {
      return h('section', { class: 'yh-section' },
        h('p', { class: 'yh-note', text: 'まだ取り込んだ履歴はありません。「履歴を追加」から取り込めます。' }), status('profile'));
    }
    const select = h('select', { class: 'yh-select', 'data-yh': 'select', disabled: Boolean(busy) },
      h('option', { value: '', text: '使わない' }),
      ...profiles.map(item => h('option', { value: item.key, text: `${label(item)}（${item.posts.length}件）` })));
    select.value = data.selected;
    const off = profile ? profile.posts.filter(post => post.excluded).length : 0;
    const local = profile?.kind === 'local';
    return h('section', { class: 'yh-section' },
      h('label', { class: 'yh-field' }, h('span', { text: '学習に使う履歴' }), select),
      profile && h('p', { class: 'yh-meta', text: [profile.updatedAt && '更新 ' + dateLabel(profile.updatedAt, true),
        `使用中 ${profile.posts.length - off}件`, off && `除外 ${off}件`].filter(Boolean).join('・') }),
      local && h('p', { class: 'yh-note', text: 'この端末で採用した記録です。Xに送信された投稿ではありません。' }),
      profile && (ui.confirm === 'delete'
        ? confirmBox(local
          ? `「Yの採用記録」の履歴${profile.posts.length}件を削除します。投稿済みタブの記録は消えません。`
          : `${label(profile)}の過去の投稿${profile.posts.length}件を、この端末から削除します。元に戻せません。`,
        button('削除する', 'publish yh-danger', 'delete-go'))
        : h('div', { class: 'yh-actions' }, button('この履歴を削除', 'edit yh-danger', 'delete-ask'))),
      status('profile'));
  }

  function addView(profile) {
    const next = profile?.kind === 'x' && profile.cursor;
    return [
      h('section', { class: 'yh-section' },
        h('label', { class: 'yh-field' }, h('span', { text: '取り込み先のアカウント' }),
          h('input', {
            type: 'text', class: 'yh-input', 'data-yh': 'owner', value: ui.owner ?? (profile?.kind === 'x' && !longId(profile.owner) ? profile.owner : ''),
            placeholder: '例: example（@は不要）', maxlength: '16', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off',
            spellcheck: 'false', enterkeyhint: 'done',
          })),
        h('p', { class: 'yh-note', text: 'ファイルにアカウント名があるときは、同じアカウントかを確かめます。別のアカウントの投稿は混ぜません。' }),
        h('h3', { text: 'ファイルから' }),
        h('p', { class: 'yh-note', text: 'Xのアーカイブの tweets.js（account.js も一緒に選べます）、JSON、テキストに対応しています。' }),
        h('div', { class: 'yh-actions' }, button('ファイルを選ぶ', 'edit', 'file')),
        h('input', { type: 'file', 'data-yh': 'file-input', accept: ACCEPT, multiple: true, hidden: true }),
        status('file'),
        h('h3', { text: '文章を貼り付けて' }),
        h('textarea', {
          class: 'yh-textarea', 'data-yh': 'paste-text', rows: '4', maxlength: String(MAX_PASTE), value: ui.paste,
          placeholder: '過去の投稿の本文を貼り付けます', 'aria-label': '貼り付ける投稿の本文',
        }),
        h('p', { class: 'yh-note', text: '投稿どうしは「---」だけの行で区切ります（ないときは空行で区切ります）。日時と反応の数は空欄になります。' }),
        h('div', { class: 'yh-actions' }, button('貼り付けた文章を取り込む', 'edit', 'paste')),
        status('paste')),
      h('section', { class: 'yh-section' },
        h('h3', { text: 'Yで採用した投稿' }),
        h('p', { class: 'yh-note', text: 'この端末で「ポストする」にした記録です。Xに送信された投稿ではないため、Xの履歴とは分けて保存し、自分で選んだときだけ使います。' }),
        h('div', { class: 'yh-actions' }, button(data.profiles.has(LOCAL) ? '採用記録を読み込み直す' : '採用記録を使う', 'edit', 'local')),
        status('local')),
      cloud() && h('section', { class: 'yh-section' },
        h('h3', {}, 'Xから取得', h('span', { class: 'yh-paid', text: '有料' })),
        h('p', { class: 'yh-note', text: '押したときだけ、連携したアカウントの投稿を最大50件ずつ取得し、この端末に保存します。X APIの利用料金がかかる場合があります。' }),
        ui.confirm === 'cloud'
          ? confirmBox('X APIの利用料金がかかる場合があります。最大50件を取得しますか？', button('料金を確認して取得', 'publish', 'cloud-go'), true)
          : ui.confirm === 'refresh'
            ? confirmBox('X APIの利用料金がかかる場合があります。最新の50件を取得して、反応の数を新しくしますか？新しい投稿は追加します。'
              + (next ? '「続きの50件を取得」の位置は変わりません。' : ''), button('料金を確認して更新', 'publish', 'refresh-go'), true)
            : h('div', { class: 'yh-actions' }, button(next ? '続きの50件を取得' : '最新の50件を取得', 'edit', 'cloud-ask'),
              profile?.kind === 'x' && profile.posts.length > 0 && button('最新50件の数値を更新', 'edit', 'refresh-ask')),
        status('cloud')),
    ];
  }

  function postsView(profile) {
    const off = profile.posts.filter(post => post.excluded).length;
    const counts = { all: profile.posts.length, on: profile.posts.length - off, off };
    resultsNode = h('div', { class: 'yh-results' });
    fillResults(profile);
    return [h('div', { class: 'yh-section' },
      status('live'),
      h('div', { class: 'yh-chips', role: 'group', 'aria-label': '表示する投稿' },
        ...[['all', 'すべて'], ['on', '使用中'], ['off', '除外中']].map(([id, text]) => h('button', {
          type: 'button', 'data-yh': 'filter', 'data-id': id, 'aria-pressed': String(ui.filter === id), text: `${text} ${counts[id]}`,
        }))),
      h('input', {
        type: 'search', class: 'yh-input', 'data-yh': 'search', value: ui.query, placeholder: '本文で検索',
        'aria-label': '本文で検索', autocomplete: 'off', enterkeyhint: 'search',
      }),
      resultsNode)];
  }

  // Xの履歴の投稿には「数値を入力」を付ける（Yの採用記録にはXの数がないので付けない）。開いている投稿は操作の代わりに入力欄を出す。
  function item(post, profile) {
    const textId = 'yh-text-' + ++textIds;
    const x = profile.kind === 'x';
    return h('li', { class: 'yh-item' + (post.excluded ? ' is-off' : '') },
      h('p', { class: 'yh-text', id: textId, text: post.text }),
      h('p', { class: 'yh-meta' },
        post.excluded && h('span', { class: 'yh-badge', text: '除外中' }),
        post.createdAt ? h('time', { datetime: post.createdAt, text: dateLabel(post.createdAt) }) : h('span', { text: '日時不明' }),
        ...METRIC_VIEW.filter(([name]) => post[name] !== null).map(([name, text, d]) =>
          h('span', { class: 'yh-metric' }, icon(d), h('span', { class: 'visually-hidden', text }), compact.format(post[name])))),
      x && ui.edit?.key === profile.key && ui.edit.id === post.id ? metricsForm(post, textId) : h('div', { class: 'yh-actions' },
        x && button(METRICS.some(name => post[name] !== null) ? '数値を編集' : '数値を入力', 'edit', 'metric-edit', post.id, textId),
        button(post.excluded ? '戻す' : '除外', 'edit', 'toggle', post.id, textId),
        button('削除', 'edit yh-danger', 'remove', post.id, textId)));
  }

  // Xで確かめた反応の数の入力欄（同時に開くのは1件）。空欄は不明（null）、0は0件として保存する。
  function metricsForm(post, textId) {
    const edit = ui.edit;
    // 開いている間に保存済みの数が変わったら（取得・ほかのタブ）、まだ触っていない欄だけ新しい数に合わせる。
    for (const name of METRICS) {
      const saved = post[name] === null ? '' : String(post[name]);
      if (edit.values[name] === edit.from[name]) edit.values[name] = saved;
      edit.from[name] = saved;
    }
    const note = status('metric');
    note.id = 'yh-metric-status';
    return h('div', { class: 'yh-edit', role: 'group', 'aria-label': 'Xで確かめた反応の数' },
      h('div', { class: 'yh-edit-grid' }, ...METRICS.map((name, index) => h('label', { class: 'yh-field' },
        h('span', { text: METRIC_TEXT[name] }),
        h('input', {
          type: 'text', class: 'yh-input', inputmode: 'numeric', 'data-yh': 'metric', 'data-id': name, value: edit.values[name],
          placeholder: '不明', maxlength: '20', autocomplete: 'off', enterkeyhint: index < METRICS.length - 1 ? 'next' : 'done',
          'aria-invalid': edit.bad === name && 'true', 'aria-describedby': edit.bad === name && note.id,
        })))),
      h('p', { class: 'yh-note', text: 'Xでこの投稿を開いて確かめた数を入れます。わからない数は空欄のまま、0件なら0にします。' + (cloud()
        ? '同じIDの投稿を含むファイルの取り込み直しや「最新50件の数値を更新」でも更新できます。'
        : '同じIDの投稿を含むファイルを取り込み直しても更新できます。') }),
      note,
      h('div', { class: 'yh-actions' },
        button('保存する', 'publish', 'metric-save', post.id, textId),
        button('やめる', 'edit', 'metric-cancel', post.id, textId)));
  }

  // 削除した投稿は、その場所に「元に戻す」を残す（次の削除や別の操作まで）。
  function fillResults(profile = current()) {
    if (!resultsNode || !profile) return;
    const query = norm(ui.query);
    const undo = ui.undo?.key === profile.key ? ui.undo : null;
    const posts = profile.posts.slice();
    if (undo) posts.splice(Math.min(undo.index, posts.length), 0, undo.post);
    const view = posts.filter(post => post === undo?.post || ((ui.filter === 'all' || (ui.filter === 'off') === Boolean(post.excluded))
      && (!query || norm(post.text).includes(query))));
    const shown = view.slice(0, ui.shown);
    resultsNode.replaceChildren(...[
      shown.length
        ? h('ul', { class: 'yh-list' }, ...shown.map(post => (post === undo?.post
          ? h('li', { class: 'yh-item yh-removed' }, h('p', { text: 'この投稿を削除しました' }), button('元に戻す', 'yh-link', 'undo', post.id))
          : item(post, profile))))
        : h('p', { class: 'yh-empty', text: query || ui.filter !== 'all' ? '該当する投稿はありません' : '投稿はありません' }),
      view.length > shown.length && button(`さらに表示（残り${view.length - shown.length}件）`, 'edit yh-more', 'more'),
    ].filter(Boolean));
  }

  function lockedView() {
    return [h('section', { class: 'yh-section' },
      h('p', { class: 'yh-note', text: 'この端末に保存された過去の投稿のデータを読み取れなかったため、変更せずに残しています。' }),
      ui.confirm === 'reset'
        ? confirmBox('読み取れないデータを削除して、空の状態から始めます。元に戻せません。', button('削除して始める', 'publish yh-danger', 'reset-go'))
        : h('div', { class: 'yh-actions' }, button('データを削除して始める', 'edit yh-danger', 'reset-ask')),
      status('profile'))];
  }

  function focusKey() {
    const node = document.activeElement;
    if (!panel?.contains(node) || !node.dataset?.yh) return null;
    let start = null;
    let end = null;
    try { ({ selectionStart: start, selectionEnd: end } = node); } catch { /* 選択範囲のない入力欄 */ }
    return { yh: node.dataset.yh, id: node.dataset.id || '', start: start ?? null, end: end ?? null };
  }

  function restoreFocus(key) {
    if (!key) return;
    const node = [...panel.querySelectorAll('[data-yh]')].find(item => item.dataset.yh === key.yh && (item.dataset.id || '') === (key.id || ''));
    if (!node) return;
    if (node.disabled) {
      ui.focus = key;
      return;
    }
    node.focus({ preventScroll: true });
    if (typeof key.start === 'number' && typeof node.setSelectionRange === 'function') {
      try { node.setSelectionRange(key.start, key.end ?? key.start); } catch { /* 選択範囲のない入力欄 */ }
    }
  }

  // 中身を作り直し、フォーカスと入力中の位置を戻す。
  function render() {
    if (!panel?.isConnected) return;
    const focus = ui.focus || focusKey();
    ui.focus = null;
    const profile = current();
    resultsNode = null;
    summaryNode.replaceChildren(h('span', { text: '自分の過去の投稿' }), h('span', { class: 'yh-count', text: countLabel(profile) }));
    bodyNode.replaceChildren(...(locked ? lockedView() : [
      h('p', { class: 'yh-lead', text: '自分の過去の投稿を取り込むと、学習に使えます。保存はこの端末の中だけで、返信・リポスト・引用は使いません。' }),
      profileView(profile),
      group('add', '履歴を追加', '', addView(profile)),
      profile && group('posts', '投稿を確認・除外', profile.posts.length + '件', postsView(profile)),
    ].filter(Boolean)));
    restoreFocus(focus);
  }

  // ---- 操作 ----

  async function run(place, work, busyText = '') {
    if (busy) return;
    ui.confirm = '';
    ui.focus = focusKey();
    if (busyText) {
      busy = place;
      ui.status = { place, text: busyText };
      render();
    }
    try {
      const text = await work();
      ui.status = text ? { place, text } : null;
      if (text) announce(text);
    } catch (error) {
      const text = error instanceof HistoryError ? error.message : '処理できませんでした。もう一度お試しください';
      if (!(error instanceof HistoryError)) console.error(error);
      ui.status = { place, text, error: true };
      announce(text);
    } finally {
      busy = '';
      render();
    }
  }

  function report(name, { added, updated, same, skipped, dropped }) {
    const parts = Object.entries(skipped).map(([reason, count]) => `${SKIPS[reason]}${count}件`);
    if (same) parts.push(`重複${same}件`);
    return (added || updated ? `${name}に${added}件を追加${updated ? `し、${updated}件を更新` : ''}しました。` : `${name}に新しい投稿はありませんでした。`)
      + (parts.length ? `${parts.join('・')}は除きました。` : '')
      + (dropped ? `保存できる上限を超えたため、古い${dropped}件は保存していません。` : '');
  }

  // cursor が undefined なら続きの位置はそのまま。fresh: Xから今取得した数で上書きする（「最新50件の数値を更新」）。
  function mergeInto(name, items, cursor, fresh = false) {
    const key = name.toLowerCase();
    const skipped = {};
    const incoming = [];
    for (const raw of items) {
      const { post, skip } = normalize(raw, key);
      if (post) incoming.push(post);
      else skipped[skip] = (skipped[skip] || 0) + 1;
    }
    const before = data.profiles.get(key);
    if (!before && data.profiles.size >= MAX_PROFILES) throw new HistoryError(`保存できる履歴は${MAX_PROFILES}件までです。使わない履歴を削除してください`);
    const { posts, added, updated, same } = merge(before?.posts || [], incoming, fresh);
    const switched = data.selected !== key;
    const profile = {
      key, kind: 'x', owner: before?.owner || name, updatedAt: new Date().toISOString(),
      cursor: cursor === undefined ? before?.cursor ?? null : cursor, posts: posts.slice(0, MAX_POSTS),
    };
    data.profiles.set(key, profile);
    data.selected = key;
    const dropped = Math.max(0, posts.length - MAX_POSTS) + fit(profile);
    Object.assign(ui, { undo: null, filter: 'all', query: '', shown: PAGE });
    persist();
    const text = fresh
      ? `${label(profile)}の最新の投稿を確かめ、${updated ? `${updated}件の数値を更新しました。` : '数値に変化はありませんでした。'}`
        + (added ? `新しい投稿${added}件を追加しました。` : '') + (dropped ? `保存できる上限を超えたため、古い${dropped}件は保存していません。` : '')
      : report(label(profile), { added, updated, same, skipped, dropped });
    return text + (switched ? `学習に使う履歴を${label(profile)}にしました。` : '');
  }

  // 取り込み先: ファイルに書かれたアカウント名 > 入力欄。食い違えば混ぜずに止める。
  function importSources(sources) {
    const owners = [...new Set(sources.map(source => source.owner).filter(Boolean))];
    if (new Set(owners.map(name => name.toLowerCase())).size > 1) throw new HistoryError('複数のアカウントのデータが含まれています。アカウントごとに取り込んでください');
    // XのIDは入力欄に入れておかない（addView と同じ）。手入力は15文字までのアカウント名だけ。
    const typed = String(ui.owner ?? (current()?.kind === 'x' && !longId(current().owner) ? current().owner : '')).trim();
    const input = handle(typed);
    if (typed && !HANDLE.test(input)) throw new HistoryError('アカウント名は半角英数字と「_」の15文字以内で入力してください');
    const declared = owners[0] || '';
    if (declared && input && declared.toLowerCase() !== input.toLowerCase()) {
      throw new HistoryError(`ファイルは ${ownerLabel(declared)} のデータで、取り込み先の @${input} と違います。混ぜないため取り込みを止めました`);
    }
    const name = declared || input;
    if (!name) throw new HistoryError('取り込み先のアカウント名を入力してください');
    const items = sources.flatMap(source => source.items);
    if (!items.length) throw new HistoryError('投稿が見つかりませんでした（tweets.js などを選んでください）');
    if (items.length > MAX_ITEMS) throw new HistoryError(`一度に取り込めるのは${MAX_ITEMS}件までです`);
    const text = mergeInto(name, items);
    ui.owner = undefined;
    return text;
  }

  function importFiles(files) {
    if (!files.length) return;
    run('file', async () => {
      if (files.length > MAX_FILES) throw new HistoryError(`一度に選べるのは${MAX_FILES}ファイルまでです`);
      const sources = [];
      let ignored = 0;
      for (const file of files) {
        const name = clip(String(file.name || 'ファイル'), 40);
        if (file.size > MAX_FILE) throw new HistoryError(`「${name}」は大きすぎます（${MAX_FILE / 1048576}MBまで）`);
        let text;
        try { text = await file.text(); } catch { throw new HistoryError(`「${name}」を読み込めませんでした`); }
        const source = parseSource(text, name);
        if (source) sources.push(source);
        else ignored++;
      }
      if (!sources.length) throw new HistoryError('対応しているファイルがありませんでした。tweets.js などを選んでください');
      return importSources(sources) + (ignored ? `対応していない${ignored}ファイルは読み飛ばしました。` : '');
    }, '読み込み中…');
  }

  function importPaste() {
    run('paste', () => {
      const text = String(ui.paste || '').slice(0, MAX_PASTE);
      if (!text.trim()) throw new HistoryError('本文を貼り付けてください');
      const result = importSources([{ owner: '', items: splitPlain(text) }]);
      ui.paste = '';
      return result;
    });
  }

  // Yの採用記録: 送信予定（未来の時刻）・返信・引用を除いた state.posted を、別の履歴として読み込み直す。除外の印は残す。
  function importLocal() {
    run('local', () => {
      const posted = appState()?.posted;
      if (!Array.isArray(posted)) throw new HistoryError('Yの記録をまだ読み込めていません。少し待ってからもう一度お試しください');
      const now = Date.now();
      const incoming = [];
      for (const entry of posted) {
        if (!entry || typeof entry !== 'object' || entry.kind || !(entry.at <= now)) continue;
        const post = obj(entry.post);
        const text = cleanText(post.text);
        if (post.kind || !text || kindOf({}, text)) continue;
        const createdAt = isoDate(entry.at);
        const id = (typeof post.id === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(post.id)) || Number.isSafeInteger(post.id)
          ? 'y-' + post.id : 't-' + hash(norm(text) + '|' + createdAt);
        incoming.push({ id, text, createdAt, impressions: null, likes: null, reposts: null, replies: null });
      }
      const before = data.profiles.get(LOCAL);
      if (!before && data.profiles.size >= MAX_PROFILES) throw new HistoryError(`保存できる履歴は${MAX_PROFILES}件までです。使わない履歴を削除してください`);
      const off = new Set(before?.posts.filter(post => post.excluded).map(post => post.id));
      const posts = merge([], incoming).posts.slice(0, MAX_POSTS);
      for (const post of posts) if (off.has(post.id)) post.excluded = true;
      const profile = { key: LOCAL, kind: 'local', owner: LOCAL, updatedAt: new Date().toISOString(), cursor: null, posts };
      data.profiles.set(LOCAL, profile);
      data.selected = LOCAL;
      fit(profile);
      Object.assign(ui, { undo: null, filter: 'all', query: '', shown: PAGE });
      persist();
      return `Yで採用した投稿${profile.posts.length}件を読み込み、学習に使う履歴を「Yの採用記録」にしました。`;
    });
  }

  function httpError(code, body) {
    const message = typeof obj(body).error === 'string' ? clip(body.error.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim(), 80) : '';
    const detail = message ? '：' + message : '';
    if (code === 401 || code === 403) return `Xとの連携を確認してください（${code}）${detail}`;
    if (code === 402) return `利用料金の上限などで取得できませんでした（402）${detail}`;
    if (code === 429) return '取得の回数が上限に達しました。時間をおいてからお試しください';
    return `取得できませんでした（${code}）${detail}`;
  }

  // 料金の確認を押したときだけ呼ぶ。保存先は返ってきたアカウントの履歴（選んでいる履歴と違えば、そちらに分ける）。
  // latest: 続きの位置を使わずに最新の50件を取得し、今の数で更新する（続きの位置はそのまま残す）。
  function fetchCloud(latest = false) {
    if (!cloud()) return;
    const selected = current();
    const cursor = !latest && selected?.kind === 'x' ? selected.cursor : null;
    run('cloud', async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT);
      let response;
      let text = '';
      try {
        response = await fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(cursor ? { confirmed: true, cursor } : { confirmed: true }),
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        text = await response.text();
      } catch {
        throw new HistoryError(controller.signal.aborted ? '時間がかかりすぎたため中止しました。もう一度お試しください' : '通信できませんでした。電波を確認してください');
      } finally {
        clearTimeout(timer);
      }
      let body = null;
      if (text.length <= MAX_RESPONSE) {
        try { body = JSON.parse(text); } catch { /* 下で読めない結果として扱う */ }
      }
      if (!response.ok) throw new HistoryError(httpError(response.status, body));
      const name = handle(obj(body).owner);
      if (!name || !Array.isArray(body.posts)) throw new HistoryError('取得結果を読み取れませんでした');
      if (latest) return mergeInto(name, body.posts.slice(0, 50), undefined, true);
      const next = cursorOf(body.cursor);
      return mergeInto(name, body.posts.slice(0, 50), next)
        + (next ? '続きは「続きの50件を取得」で取得できます。' : 'これ以上古い投稿はありません。');
    }, latest ? '更新中…' : '取得中…');
  }

  function selectProfile(key) {
    if (key && !data.profiles.has(key)) return;
    run('profile', () => {
      data.selected = key;
      Object.assign(ui, { undo: null, filter: 'all', query: '', shown: PAGE });
      persist();
      return key ? `学習に使う履歴を${label(current())}にしました` : '過去の投稿を学習に使わないようにしました';
    });
  }

  // 削除したあとは、ほかの履歴を勝手に選ばない（「使わない」に戻す）。
  function removeProfile() {
    const profile = current();
    if (!profile) return;
    run('profile', () => {
      data.profiles.delete(profile.key);
      data.selected = '';
      Object.assign(ui, { undo: null, edit: null, filter: 'all', query: '', shown: PAGE, owner: undefined });
      persist();
      // 保存できてから、この履歴に結び付いた好み（writer.js）も消してもらう。失敗しても削除は取り消さない。
      try { window.YWriter?.forget?.(profile.owner); } catch (error) { console.error(error); }
      return `${label(profile)}の履歴を削除しました`;
    });
  }

  function reset() {
    run('profile', () => {
      try { localStorage.removeItem(STORE); } catch { throw new HistoryError('この端末の保存データを削除できませんでした'); }
      ({ data, locked } = load());
      ui.edit = null;
      emit();
      try { window.YWriter?.reset?.(); } catch (error) { console.error(error); }
      return '空の状態から始めます';
    });
  }

  function toggle(id) {
    const post = current()?.posts.find(item => item.id === id);
    if (!post) return;
    run('live', () => {
      if (post.excluded) delete post.excluded;
      else post.excluded = true;
      persist();
      return post.excluded ? '除外しました。学習には使いません' : '学習に使うように戻しました';
    });
  }

  function removePost(id) {
    const profile = current();
    const index = profile ? profile.posts.findIndex(item => item.id === id) : -1;
    if (index < 0) return;
    run('live', () => {
      const [post] = profile.posts.splice(index, 1);
      persist();
      ui.undo = { key: profile.key, post, index };
      ui.focus = { yh: 'undo', id: post.id };
      return 'この投稿を削除しました';
    });
  }

  function undoRemove() {
    const undo = ui.undo;
    const profile = undo && data.profiles.get(undo.key);
    if (!profile) return;
    run('live', () => {
      if (!profile.posts.some(item => item.id === undo.post.id)) profile.posts.splice(Math.min(undo.index, profile.posts.length), 0, undo.post);
      persist();
      ui.undo = null;
      ui.focus = { yh: 'toggle', id: undo.post.id };
      return '元に戻しました';
    });
  }

  // ---- 反応の数（Xで確かめた数の手入力と、cloud.js からの更新） ----

  // 入力欄を開く。from は開いたときの保存済みの数（文字）で、保存するときに触った欄だけを見分けるのに使う。
  function editMetrics(id) {
    const profile = current();
    const post = profile?.kind === 'x' ? profile.posts.find(item => item.id === id) : null;
    if (!post) return;
    const from = Object.fromEntries(METRICS.map(name => [name, post[name] === null ? '' : String(post[name])]));
    if (ui.status?.place === 'metric') ui.status = null;
    Object.assign(ui, { edit: { key: profile.key, id, from, values: { ...from }, bad: '' }, focus: { yh: 'metric', id: METRICS[0] } });
    render();
  }

  function cancelMetrics() {
    if (!ui.edit) return;
    if (ui.status?.place === 'metric') ui.status = null;
    Object.assign(ui, { focus: { yh: 'metric-edit', id: ui.edit.id }, edit: null });
    render();
  }

  // 全角の数字は半角にし、桁区切りの「,」と空白は除いて読む。
  const digits = value => String(value ?? '').replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
    .replace(/[\s,，]/g, '');

  // 保存する時点の履歴と投稿を探し直し、触った欄だけを書く（取得やほかのタブで入れ替わった古いデータには書かない）。
  function saveMetrics() {
    const edit = ui.edit;
    if (!edit) return;
    run('metric', () => {
      const profile = data.profiles.get(edit.key);
      const post = profile?.kind === 'x' ? profile.posts.find(item => item.id === edit.id) : null;
      if (!post) throw new HistoryError('この投稿が見つかりませんでした');
      const next = {};
      for (const name of METRICS) {
        if (edit.values[name] === edit.from[name]) continue;
        const text = digits(edit.values[name]);
        const value = text ? Number(text) : null;
        if (text && !(/^\d+$/.test(text) && value <= MAX_COUNT)) {
          edit.bad = name;
          ui.focus = { yh: 'metric', id: name };
          throw new HistoryError(/^\d+$/.test(text) ? `「${METRIC_TEXT[name]}」の数が大きすぎます`
            : `「${METRIC_TEXT[name]}」は0以上の整数で入力してください（わからないときは空欄）`);
        }
        if (value !== post[name]) next[name] = value;
      }
      edit.bad = '';
      const changed = Object.keys(next).length > 0;
      if (changed) {
        Object.assign(post, next);
        persist();
      }
      ui.edit = null;
      ui.focus = { yh: 'metric-edit', id: post.id };
      return changed ? '反応の数を保存しました' : '変更はありませんでした';
    });
  }

  // cloud.js から呼ぶ（同期）。選んでいるXの履歴の owner が ownerId（数字だけのXのIDの文字列）と完全に同じときだけ、
  // id が完全に同じ保存済みの投稿の数を新しくする。0以上の整数だけを使い、ない数では上書きしない。投稿は増やさない。
  // 数が変わった投稿の件数を返す。変わったときだけ保存して "yhistorychange" を送り、画面を描き直す。
  function applyMetrics(ownerId, rows) {
    let count = 0;
    try {
      const profile = current();
      if (locked || profile?.kind !== 'x' || typeof ownerId !== 'string' || !USER_ID.test(ownerId) || profile.owner !== ownerId
        || !Array.isArray(rows)) return 0;
      const byId = new Map(profile.posts.map(post => [post.id, post]));
      const updates = new Map();
      for (const row of rows.slice(0, MAX_ITEMS)) {
        const fields = obj(row);
        const post = typeof fields.id === 'string' ? byId.get(fields.id) : undefined;
        if (!post) continue;
        const counts = updates.get(post) || {};
        for (const name of METRICS) {
          const value = fields[name];
          if (Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT) counts[name] = value;
        }
        updates.set(post, counts);
      }
      // 読み終えてから書く（途中で止まっても半端に変わらないように）。
      for (const [post, counts] of updates) {
        const names = Object.keys(counts).filter(name => post[name] !== counts[name]);
        for (const name of names) post[name] = counts[name];
        if (names.length) count++;
      }
      if (!count) return 0;
      profile.updatedAt = new Date().toISOString();
      persist();
      if (!busy) ui.status = { place: 'profile', text: `Xの最新の数値で${count}件の投稿を更新しました` };
    } catch (error) {
      count = 0;
      if (!(error instanceof HistoryError)) console.error(error);
      else if (!busy) ui.status = { place: 'profile', text: error.message, error: true };
    }
    try { render(); } catch (error) { console.error(error); }
    return count;
  }

  function onClick(event) {
    const node = event.target.closest('button[data-yh]');
    if (!node || node.disabled || !event.currentTarget.contains(node)) return;
    const { yh, id = '' } = node.dataset;
    if (yh === 'file') event.currentTarget.querySelector('[data-yh="file-input"]')?.click();
    else if (yh === 'paste') importPaste();
    else if (yh === 'local') importLocal();
    else if (yh === 'cloud-go') fetchCloud();
    else if (yh === 'refresh-go') fetchCloud(true);
    else if (yh === 'delete-go') removeProfile();
    else if (yh === 'reset-go') reset();
    else if (yh === 'toggle') toggle(id);
    else if (yh === 'remove') removePost(id);
    else if (yh === 'undo') undoRemove();
    else if (yh === 'metric-edit') editMetrics(id);
    else if (yh === 'metric-save') saveMetrics();
    else if (yh === 'metric-cancel') cancelMetrics();
    else if (yh.endsWith('-ask')) {
      Object.assign(ui, { confirm: yh.slice(0, -4), status: null, focus: { yh: 'cancel' } });
      render();
    } else if (yh === 'cancel') {
      Object.assign(ui, { focus: { yh: ui.confirm + '-ask' }, confirm: '' });
      render();
    } else if (yh === 'filter') {
      Object.assign(ui, { filter: ['all', 'on', 'off'].includes(id) ? id : 'all', shown: PAGE });
      render();
    } else if (yh === 'more') {
      const first = ui.shown;
      ui.shown += PAGE * 2;
      fillResults();
      resultsNode?.querySelectorAll('.yh-item')[first]?.querySelector('button')?.focus({ preventScroll: true });
    }
  }

  function onChange(event) {
    const node = event.target;
    if (node.dataset.yh === 'select') selectProfile(node.value);
    else if (node.dataset.yh === 'file-input') {
      const files = [...node.files];
      node.value = '';
      importFiles(files);
    }
  }

  // 入力欄は作り直さない（日本語入力の変換中でも崩れないように、一覧だけ更新する）。
  function onInput(event) {
    const node = event.target;
    if (node.dataset.yh === 'owner') ui.owner = node.value;
    else if (node.dataset.yh === 'paste-text') ui.paste = node.value;
    else if (node.dataset.yh === 'metric' && ui.edit && METRICS.includes(node.dataset.id)) ui.edit.values[node.dataset.id] = node.value;
    else if (node.dataset.yh === 'search') {
      Object.assign(ui, { query: node.value.slice(0, 200), shown: PAGE });
      fillResults();
    }
  }

  // 数の入力欄: Enter で次の欄へ（最後の欄なら保存）、Esc でやめる。日本語入力の変換中は何もしない。
  function onKeydown(event) {
    const node = event.target;
    if (node.dataset?.yh !== 'metric' || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      const next = METRICS[METRICS.indexOf(node.dataset.id) + 1];
      const field = next && panel?.querySelector(`[data-yh="metric"][data-id="${next}"]`);
      if (field) field.focus();
      else saveMetrics();
    } else if (event.key === 'Escape') cancelMetrics();
    else return;
    event.preventDefault();
  }

  // ---- 学習タブへの取り付け ----

  // 何度呼んでも1つだけ。app.js が学習タブを描き直したときは、.learn の直後に作り直す。
  function mount() {
    try {
      const learn = document.querySelector('#main .learn');
      if (!learn) return null;
      if (panel?.isConnected && panel.parentNode === learn.parentNode) return panel;
      for (const old of document.querySelectorAll('#yhistory')) old.remove();
      const node = h('details', { id: 'yhistory', class: 'yh' });
      summaryNode = h('summary');
      bodyNode = h('div', { class: 'yh-body' });
      liveNode = h('p', { class: 'visually-hidden', role: 'status' });
      node.append(summaryNode, bodyNode, liveNode);
      node.open = ui.open;
      node.addEventListener('toggle', () => { ui.open = node.open; });
      node.addEventListener('click', onClick);
      node.addEventListener('change', onChange);
      node.addEventListener('input', onInput);
      node.addEventListener('keydown', onKeydown);
      panel = node;
      learn.after(node);
      render();
      return node;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  function open() {
    try {
      if (!appState()) return false;
      ui.open = true;
      window.showLearnView?.('import'); // 学習タブは目的別に切り替わるので、先にこの欄がある「取り込み」にする
      if (typeof window.switchTab === 'function') window.switchTab('learn');
      else document.querySelector('#nav [data-tab="learn"]')?.click();
      const node = mount();
      if (!node) return false;
      node.open = true;
      requestAnimationFrame(() => {
        if (!node.isConnected) return;
        node.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        node.querySelector('summary')?.focus({ preventScroll: true });
      });
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  // ほかのタブで変わったときも、この画面と list() を合わせる。
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== STORE) return;
    ({ data, locked } = load());
    Object.assign(ui, { undo: null, confirm: '' });
    emit();
    render();
  });

  window.YHistory = Object.freeze({
    list, owner, mount, open, applyMetrics,
    test: Object.freeze({ parseSource, normalize, merge, splitPlain, isoDate }),
  });

  if (document.querySelector('#main .learn')) mount();
})();
