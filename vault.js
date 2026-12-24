'use strict';
/*
 * v18.1 下書きの自動保存・ゴミ箱（30日）・バックアップ・自動バックアップ
 *
 * 組み込み: index.html で style.css のあとに vault.css、app.js のあとに
 *   <script defer src="./vault.js"></script> を置くだけ（app.js の変更は不要）。
 * しくみ: app.js のグローバル関数 openComposer / decide / render / renderImageEditor を包み、
 *   編集画面とボツの流れに相乗りする。包んだ関数は元の処理をそのまま呼ぶ。
 * 保存先: localStorage「xswipe_vault_v1」に文字、IndexedDB「xswipe_vault_v1」に画像。
 *   app.js の cleanMedia は xswipe_media_v1 しか消さないので、下書きとゴミ箱の画像は残る。
 *   自動バックアップは専用の IndexedDB「xswipe_vault_snapshots_v1」に最大3件。オンオフは localStorage
 *   「xswipe_vault_auto_v1」（端末だけの設定。初めはオフで、バックアップには含めず、読み込みでも変えない）。
 * バックアップ（format xswipe-backup / version 1）: v18.1 で extensions（保存したリサーチ・学習した書き方・
 *   文章のモデル・表示テーマ）を足した。v18 は extensions を無視して読め、extensions のない v18 のファイルを
 *   読み込んだときはこれらを今のまま残す。null の項目は「元の端末では空」なので消す。
 * 守ること: xswipe_ai（AIの接続キー）には触れない（読まない・書き出さない・変えない）。読めない形式の保存データは上書きしない。
 */
(() => {
  const STORE = 'xswipe_vault_v1';
  const FORMAT = 'xswipe-backup';
  const NOTICE = 'xswipe_vault_notice';
  const KEEP_DAYS = 30;
  const DAY = 86400000;
  const KEEP = KEEP_DAYS * DAY;
  const MAX_FILE = 60 * 1024 * 1024;
  const AUTO = 'xswipe_vault_auto_v1';          // 'on' / 'off'（一度も使っていなければ無し＝オフ）
  const SNAP_DB = 'xswipe_vault_snapshots_v1';  // meta: 一覧、data: 中身（バックアップのJSON）
  const SNAP_MAX = 3;
  const SNAP_CHECK = 30 * 60000;                // 開いている間に確かめる間隔（作るのは1日1回まで）
  const replyKinds = ['reply', 'quote'];
  const peek = read => { try { return read(); } catch { return undefined; } };
  const safely = run => { try { run(); } catch (error) { console.error(error); } };
  if (!peek(() => sheet && editor && copy && main) || typeof window.openComposer !== 'function') return;

  // ---------- 小さな道具 ----------
  function h(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (name === 'text') element.textContent = value;
      else if (name === 'class') element.className = value;
      else if (/^(data|aria)-|^role$/.test(name)) element.setAttribute(name, value);
      else element[name] = value;
    }
    element.append(...children.filter(child => child !== null && child !== undefined && child !== false));
    return element;
  }
  const uid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  const imageKey = list => (list || []).map(image => image.id).join('|');
  const listOf = place => place === 'replies' ? state.replies : state.candidates;
  const liveIds = () => new Set([...(state?.candidates || []), ...(state?.replies || [])].map(post => post.id));
  const postedIds = () => new Set((state?.posted || []).map(entry => entry?.post?.id));
  const handleOf = post => post.handle ? '@' + post.handle.replace(/^@+/, '') + 'へ' : '';
  const preview = text => [...text.trim()].slice(0, 240).join('') || '（本文なし）';
  const clip = (text, size) => [...text].slice(0, size).join('');
  const oneLine = text => text.replace(/\s+/g, ' ').trim();
  const dateTime = new Intl.DateTimeFormat('ja-JP', {
    month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  function ago(at) {
    const minutes = Math.floor((Date.now() - at) / 60000);
    if (minutes < 1) return 'たった今';
    if (minutes < 60) return minutes + '分前';
    if (minutes < 1440) return Math.floor(minutes / 60) + '時間前';
    return Math.floor(minutes / 1440) + '日前';
  }
  function stamp() {
    const date = new Date();
    const pad = value => String(value).padStart(2, '0');
    return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-' + pad(date.getHours()) + pad(date.getMinutes());
  }

  // ---------- 取り込むデータの検査 ----------
  // app.js がHTMLにそのまま入れる値（カテゴリー・返し方・予約時刻・巡回の件数など）は決まった形だけ通し、
  // それ以外はエラーにする。本文などのふつうの文字は app.js が必ずエスケープするので、記号を含んでも通す。
  class Invalid extends Error {}
  const fail = where => { throw new Invalid(where); };
  const need = (ok, where) => ok || fail(where);
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const str = (value, where, max = 200000) => typeof value === 'string' && value.length <= max ? value : fail(where);
  const ident = (value, where) => typeof value === 'string' && value.length > 0 && value.length <= 300 ? value : fail(where);
  const arr = (value, where, max = 100000) => Array.isArray(value) && value.length <= max ? value : fail(where);
  const oneOf = (value, allowed, where) => allowed.includes(value) ? value : fail(where);
  const int = (value, where, min = -Infinity) => Number.isSafeInteger(value) && value >= min ? value : fail(where);
  const num = (value, where) => Number.isFinite(value) ? value : fail(where);
  const slotValue = (value, where) => value === '' || (typeof value === 'string' && slotTime.test(value)) ? value : fail(where);
  const originFields = ['type', 'id', 'url', 'handle', 'summaryJa', 'sourceName', 'author', 'body', 'target'];

  function strings(value, fields, where) {
    need(isObject(value), where);
    const out = {};
    for (const field of fields) if (value[field] != null) out[field] = str(value[field], where, 20000);
    return out;
  }

  function cleanOrigin(value, where) {
    const origin = strings(value, originFields, where);
    if (origin.url) need(researchURL(origin.url), where + 'のURL');
    return origin;
  }

  function cleanImages(value, where, needData) {
    return arr(value, where + 'の画像', MAX_IMAGES).map(image => {
      need(isObject(image), where + 'の画像');
      const out = { id: ident(image.id, where + 'の画像'), source: oneOf(image.source, ['upload', 'ai'], where + 'の画像') };
      if (image.prompt != null) out.prompt = str(image.prompt, where + 'の画像', 5000);
      if (needData || image.dataUrl !== undefined) {
        out.dataUrl = typeof image.dataUrl === 'string' && imageURL.test(image.dataUrl) ? image.dataUrl : fail(where + 'の画像');
      }
      return out;
    });
  }

  function cleanPost(value, where, needData) {
    need(isObject(value), where);
    const out = { id: ident(value.id, where), text: str(value.text, where) };
    if (value.theme != null) out.theme = int(value.theme, where);
    if (value.category != null) out.category = oneOf(value.category, categories, where + 'のカテゴリー');
    if (value.slot != null) out.slot = slotValue(value.slot, where + 'の予約時刻');
    if (value.images != null) out.images = cleanImages(value.images, where, needData);
    for (const field of ['kind', 'mode']) if (value[field] != null) out[field] = oneOf(value[field], replyKinds, where);
    for (const field of ['author', 'handle', 'body', 'target']) if (value[field] != null) out[field] = str(value[field], where, 20000);
    if (value.source != null) out.source = strings(value.source, ['id', 'label'], where);
    if (value.quote != null) out.quote = arr(value.quote, where, 3).map(part => str(part, where, 20000));
    if (value.origin != null) out.origin = cleanOrigin(value.origin, where);
    return out;
  }

  function cleanReply(value, where, needData) {
    const post = cleanPost(value, where, needData);
    need(post.kind && ['author', 'handle', 'body', 'target'].every(field => field in post), where);
    return post;
  }

  function cleanEntry(value, where) {
    need(isObject(value), where);
    const out = { post: cleanPost(value.post, where, true), at: num(value.at, where) };
    if (value.kind != null) out.kind = oneOf(value.kind, replyKinds, where);
    if (value.origin != null) out.origin = cleanOrigin(value.origin, where);
    return out;
  }

  function cleanEdit(value, where) {
    need(isObject(value) && isObject(value.endings), where);
    const out = {
      length: int(value.length, where, 0),
      delta: int(value.delta, where),
      endings: Object.fromEntries(Object.entries(value.endings).map(([term, count]) =>
        [oneOf(term, endings, where), int(count, where, 0)])),
      removed: arr(value.removed ?? [], where, endings.length).map(term => oneOf(term, endings, where)),
    };
    if (value.theme != null) out.theme = int(value.theme, where);
    return out;
  }

  function cleanTarget(value, where) {
    need(isObject(value) && value.custom === true, where);
    const out = {
      id: ident(value.id, where),
      label: str(value.label, where, 300),
      type: oneOf(value.type, Object.keys(watchTypes), where),
      enabled: value.enabled == null ? true : typeof value.enabled === 'boolean' ? value.enabled : fail(where),
      custom: true,
    };
    if (value.url != null) {
      out.url = str(value.url, where, 2000);
      need(researchURL(out.url), where);
    }
    return out;
  }

  function cleanBrain(value, where) {
    const base = initialBrain();
    if (value == null) return base;
    need(isObject(value), where);
    const flags = map => {
      if (map == null) return {};
      need(isObject(map), where);
      return Object.fromEntries(Object.entries(map).map(([name, on]) => [name, typeof on === 'boolean' ? on : fail(where)]));
    };
    const check = value.lastCheck;
    if (check != null) need(isObject(check), where);
    return {
      ...base,
      frequency: value.frequency == null ? base.frequency : oneOf(value.frequency, frequencies, where),
      watch: flags(value.watch),
      sources: flags(value.sources),
      custom: value.custom == null ? [] : arr(value.custom, where, 500).map(target => cleanTarget(target, where)),
      used: value.used == null ? [] : arr(value.used, where).map(item => str(item, where, 300)),
      lastCheck: check == null ? null
        : { at: num(check.at, where), found: int(check.found, where, 0), added: int(check.added, where, 0) },
    };
  }

  function cleanRules(value, where) {
    if (value === undefined) return normalizeRules(undefined);
    need(isObject(value), where);
    const { slots } = value;
    need(slots == null || (Array.isArray(slots) && slots.length <= 12
      && slots.every(slot => typeof slot === 'string' && slotTime.test(slot))), where + 'の予約時刻');
    return normalizeRules(value);
  }

  function cleanState(value) {
    need(isObject(value) && value.version === 2 && Number.isSafeInteger(value.serial) && value.serial >= 0, '投稿データ');
    const out = {
      version: 2,
      serial: value.serial,
      candidates: arr(value.candidates, '候補').map(post => cleanPost(post, '候補', true)),
      brain: cleanBrain(value.brain, '思考インプット'),
      rules: cleanRules(value.rules, '投稿ルール'),
      posted: arr(value.posted, '投稿済み').map(entry => cleanEntry(entry, '投稿済み')),
      edits: arr(value.edits, '学習データ').map(edit => cleanEdit(edit, '学習データ')),
    };
    if (value.replies !== undefined) {
      out.replies = arr(value.replies, '返信・引用').map(post => cleanReply(post, '返信・引用', true));
    }
    if (value.brainVersion !== undefined) out.brainVersion = int(value.brainVersion, '思考インプット', 0);
    const ids = new Set();
    for (const post of [...out.candidates, ...(out.replies || [])]) {
      need(!ids.has(post.id), '投稿のID');
      ids.add(post.id);
    }
    return out;
  }

  function cleanDraft(value, strict) {
    const where = '下書き';
    need(isObject(value), where);
    const list = oneOf(value.list, ['candidates', 'replies', 'new'], where);
    return {
      list,
      post: (list === 'replies' ? cleanReply : cleanPost)(value.post, where, false),
      text: str(value.text, where),
      slot: slotValue(value.slot ?? '', where),
      mode: value.mode ? oneOf(value.mode, replyKinds, where) : '',
      images: cleanImages(value.images ?? [], where, strict),
      at: num(value.at, where),
      open: value.open === true,
    };
  }

  // 理由は投稿本体と分ける。ゴミ箱と一緒にバックアップ・復元・期限切れにする。
  // owner が空なら履歴未選択。Xアカウントや Y の採用記録には引き継がない。
  const validOwner = name => typeof name === 'string' && /^(?:[a-z0-9_]{1,15}|[0-9]{16,19}|y-local|)$/.test(name);
  function ownerNow() {
    const name = peek(() => window.YHistory.owner().trim().replace(/^@/, '').toLowerCase());
    return validOwner(name) ? name : null;
  }

  function cleanDecision(value) {
    const where = 'ボツの理由';
    need(isObject(value) && validOwner(value.owner), where);
    const token = ident(value.token, where);
    const kind = oneOf(value.kind, ['', 'timing', 'genre', 'other'], where);
    const note = str(value.note, where, 140).trim();
    need(kind === 'other' ? note !== '' : kind !== '' || note === '', where);
    return { token, owner: value.owner, kind, note };
  }

  function cleanTrash(value, strict) {
    const where = 'ゴミ箱';
    need(isObject(value), where);
    const list = oneOf(value.list, ['candidates', 'replies'], where);
    const entry = { list, post: (list === 'replies' ? cleanReply : cleanPost)(value.post, where, strict), at: num(value.at, where) };
    if (value.decision !== undefined) {
      // 端末の理由だけが壊れても、ゴミ箱の投稿は捨てない。
      const decision = strict ? cleanDecision(value.decision) : peek(() => cleanDecision(value.decision));
      if (decision) entry.decision = decision;
    }
    return entry;
  }

  // strict: バックアップの読み込み（1つでもおかしければ全体を断る）。
  // そうでなければ端末内の保存データ（壊れた1件だけを捨てる）。同じ投稿は新しい方だけ残す。
  function cleanVault(value, strict) {
    need(isObject(value) && value.version === 1, '下書き・ゴミ箱');
    const pick = (items, clean) => {
      const latest = new Map();
      for (const item of arr(items ?? [], '下書き・ゴミ箱')) {
        let entry;
        try { entry = clean(item, strict); } catch (error) { if (strict) throw error; continue; }
        const previous = latest.get(entry.post.id);
        if (!previous || previous.at <= entry.at) latest.set(entry.post.id, entry);
      }
      return [...latest.values()];
    };
    return { version: 1, drafts: pick(value.drafts, cleanDraft), trash: pick(value.trash, cleanTrash) };
  }

  // ---------- v18.1 で足した設定（保存したリサーチ・学習した書き方・文章のモデル・表示テーマ） ----------
  // planner.js / coach.js / appearance.js が読む項目だけを型を確かめて通し、知らない項目は捨てる（接続キーを運ばないため）。
  // strict: バックアップの読み込み（おかしな値があれば全体を断る）。そうでなければ書き出し用（おかしな所だけ捨てる）。
  const checker = (strict, where) => ok => Boolean(ok) || (strict ? fail(where) : false);
  const presetIds = ['self', 'hook', 'shorten', 'concrete', 'angle', 'natural'];
  const modelId = /^[a-zA-Z0-9._-]{1,100}$/;
  // 接続キーらしい文字（sk-… / AIza… / 長いランダムな部分）はモデル名として扱わない。
  const keyLike = text => /^(?:sk-|AIza)/.test(text) || text.split(/[._-]/).some(part => part.length >= 24);
  const themeLabels = { light: 'ライト', dark: 'ダーク' };

  function cleanSaved(value, strict) {
    const ok = checker(strict, '保存したリサーチ');
    if (!ok(isObject(value) && (!strict || value.version === 1) && Array.isArray(value.items))) return null;
    const text = (item, max = 1000) => item == null ? ''
      : ok((typeof item === 'string' || Number.isFinite(item)) && String(item).length <= max) ? String(item) : '';
    const items = value.items.flatMap(record => {
      const item = record?.item;
      if (!ok(isObject(record) && isObject(item))) return [];
      const out = {
        id: text(item.id, 300), summaryJa: text(item.summaryJa, 20000), category: text(item.category),
        period: text(item.period), handle: text(item.handle), impressions: 0, url: text(item.url, 2000),
        fetchedAt: text(item.fetchedAt), sourceName: text(item.sourceName),
      };
      if (item.originalText) out.originalText = text(item.originalText, 100000);
      if (!ok(out.id.trim() && out.summaryJa.trim())) return [];
      if (out.url && !ok(researchURL(out.url))) out.url = '';
      const views = item.impressions;
      if (views != null && ok(Number.isSafeInteger(views) && views >= 0)) out.impressions = views;
      const meta = {};
      if (item.meta != null && ok(isObject(item.meta))) {
        const { postedAt, followers } = item.meta;
        if (postedAt != null && ok(typeof postedAt === 'string' && postedAt.length <= 40 && Number.isFinite(Date.parse(postedAt)))) {
          meta.postedAt = postedAt;
        }
        if (followers != null && ok(Number.isSafeInteger(followers) && followers >= 1)) meta.followers = followers;
      }
      if (Object.keys(meta).length) out.meta = meta;
      const savedAt = record.savedAt ?? 0;
      return [{
        ...(typeof record.key === 'string' && record.key.length <= 2200 ? { key: record.key } : {}),
        savedAt: ok(Number.isFinite(savedAt) && savedAt >= 0) ? savedAt : 0, item: out,
      }];
    });
    const kept = ok(items.length <= 500) ? items : items.slice(0, 500);
    return kept.length ? { version: 1, items: kept } : null;
  }

  function cleanStyle(value, strict) {
    const ok = checker(strict, '学習した書き方');
    if (!ok(isObject(value) && (!strict || value.version === 1))) return null;
    const flag = item => item == null || typeof item === 'boolean';
    const list = (items, max, valid) => {
      const kept = items == null ? [] : ok(Array.isArray(items)) ? items.filter(item => ok(valid(item))) : [];
      return ok(kept.length <= max) ? kept : kept.slice(0, max);
    };
    const prefs = list(value.prefs, 12, pref => isObject(pref) && typeof pref.text === 'string' && oneLine(pref.text)
      && ((typeof pref.id === 'string' && pref.id) || !strict) && flag(pref.on) && flag(pref.edited)
      && (pref.learned == null || typeof pref.learned === 'string'));
    const accepted = {};
    if (value.accepted != null && ok(isObject(value.accepted))) {
      for (const id of presetIds) {
        const total = value.accepted[id];
        if (total != null && ok(Number.isSafeInteger(total) && total >= 0) && total > 0) accepted[id] = Math.min(total, 9999);
      }
    }
    ok(flag(value.enabled));
    return {
      version: 1,
      enabled: value.enabled === true,
      prefs: prefs.map(pref => ({
        id: typeof pref.id === 'string' && pref.id ? clip(pref.id, 80) : 'pref-' + uid(),
        text: clip(oneLine(pref.text), 60),
        on: pref.on !== false,
        ...(pref.learned ? { learned: clip(pref.learned, 40) } : {}),
        ...(pref.edited === true ? { edited: true } : {}),
      })),
      dismissed: list(value.dismissed, 50, item => typeof item === 'string' && item.length <= 100),
      accepted,
    };
  }

  // 文章のモデルだけ（xswipe_ai_text_v1）。画像のモデルと接続キーは xswipe_ai にあり、ここでは扱わない。
  function cleanTextModels(value, strict) {
    const ok = checker(strict, '文章のモデル');
    if (!ok(isObject(value) && (!strict || value.version === 1) && isObject(value.models))) return null;
    const models = {};
    for (const provider of ['openai', 'gemini']) {
      const raw = value.models[provider];
      const model = typeof raw === 'string' ? raw.trim().replace(/^models\//, '') : '';
      if (raw != null && ok(modelId.test(model)) && !keyLike(model)) models[provider] = model;
    }
    return Object.keys(models).length ? { version: 1, models } : null;
  }

  // 表示テーマ: 'light' / 'dark'。null は「端末の設定」（appearance.js と同じくキーを消す）。
  function cleanTheme(value, strict) {
    if (Object.hasOwn(themeLabels, value)) return value;
    return value === 'system' || !strict ? null : fail('表示テーマ');
  }

  // 項目名 → 保存先。読み込み・元に戻す処理はこの表の保存先だけを書き換える。
  const extras = {
    savedResearch: { storage: 'xswipe_research_saved_v1', label: '保存したリサーチ', clean: cleanSaved,
      text: value => '保存したリサーチ' + (value ? value.items.length : 0) + '件' },
    style: { storage: 'xswipe_style_v1', label: '学習した書き方', clean: cleanStyle,
      text: value => '学習した書き方' + (value ? value.prefs.length + '件（AIに使う：' + (value.enabled ? 'オン' : 'オフ') + '）' : 'なし') },
    textModels: { storage: 'xswipe_ai_text_v1', label: '文章のモデル', clean: cleanTextModels,
      text: value => '文章のモデル' + (value ? '：' + Object.values(value.models).join('、') : 'は標準') },
    theme: { storage: 'xswipe_theme', label: '表示テーマ', clean: cleanTheme, raw: true,
      text: value => '表示テーマ：' + (themeLabels[value] || '端末の設定') },
  };

  // 含まれない項目（undefined）は今のまま残し、null は消す。extensions がない v18 のファイルは null を返す。
  function parseExtras(value) {
    if (value == null) return null;
    need(isObject(value), '追加の設定');
    const out = {};
    for (const [name, { clean }] of Object.entries(extras)) {
      if (value[name] !== undefined) out[name] = value[name] === null ? null : clean(value[name], true);
    }
    return out;
  }

  function readExtras() {
    const out = {};
    for (const [name, { storage, clean, raw }] of Object.entries(extras)) {
      let value = null;
      try {
        const text = localStorage.getItem(storage);
        value = raw ? text : JSON.parse(text);
      } catch { /* 読めないものは各機能と同じく空として扱う */ }
      out[name] = clean(value, false);
    }
    return out;
  }

  function parseBackup(input) {
    need(isObject(input) && input.format === FORMAT && input.version === 1, 'ファイル');
    const data = cleanState(input.state);
    let research = null;
    if (input.research != null) {
      try { research = normalizeResearchImport(input.research); } catch { fail('リサーチデータ'); }
    }
    need(input.vault == null || isObject(input.vault), '下書き・ゴミ箱');
    const vault = cleanVault({ drafts: [], trash: [], ...input.vault, version: 1 }, true);
    const live = new Set([...data.candidates, ...(data.replies || [])].map(post => post.id));
    vault.trash = vault.trash.filter(entry => !live.has(entry.post.id));
    for (const draft of vault.drafts) draft.open = false;
    const seen = new Map();
    const images = [...statePosts(data).flatMap(post => post.images || []),
      ...vault.drafts.flatMap(draft => draft.images), ...vault.trash.flatMap(entry => entry.post.images || [])];
    for (const image of images) {
      need(!seen.has(image.id) || seen.get(image.id) === image.dataUrl, '画像');
      seen.set(image.id, image.dataUrl);
    }
    const extensions = parseExtras(input.extensions);
    return {
      state: data, research, vault, extensions,
      stats: {
        candidates: data.candidates.length, replies: data.replies?.length ?? 0, posted: data.posted.length,
        images: seen.size, drafts: vault.drafts.length, trash: vault.trash.length, research: research ? research.items.length : null,
        settings: extensions && Object.keys(extensions).map(name => extras[name].text(extensions[name])),
      },
    };
  }

  // ---------- 保存（文字は localStorage、画像は IndexedDB） ----------
  const blankVault = () => ({ version: 1, drafts: [], trash: [] });
  const cache = new Map();   // 画像ID → dataUrl
  const stored = new Set();  // 自分の IndexedDB に入っている画像ID
  let locked = false;        // 読めない形式の保存データがある（上書きしない）
  let inline = false;        // IndexedDB が使えないときは画像も localStorage に入れる
  let database;
  let queue = Promise.resolve();

  const vaultImages = value => [...value.drafts.flatMap(draft => [...draft.images, ...(draft.post.images || [])]),
    ...value.trash.flatMap(entry => entry.post.images || [])];

  function readVault() {
    let raw;
    try { raw = localStorage.getItem(STORE); } catch { locked = true; return blankVault(); }
    locked = false;
    if (raw === null) return blankVault();
    try {
      const value = cleanVault(JSON.parse(raw), false);
      remember(vaultImages(value));
      return value;
    } catch {
      locked = true;
      return blankVault();
    }
  }

  function imageMeta(image, withData) {
    const meta = { id: image.id, source: image.source };
    if (typeof image.prompt === 'string') meta.prompt = image.prompt;
    const dataUrl = cache.get(image.id) || image.dataUrl;
    if (withData && dataUrl) meta.dataUrl = dataUrl;
    return meta;
  }

  function writeVault(value) {
    if (locked) return false;
    const body = withData => JSON.stringify(value, (name, item) =>
      name === 'images' && Array.isArray(item) ? item.map(image => imageMeta(image, withData)) : item);
    try {
      localStorage.setItem(STORE, body(inline));
      return true;
    } catch {
      if (!inline) return false;
      try {
        localStorage.setItem(STORE, body(false));
        return true;
      } catch { return false; }
    }
  }

  function mutate(change) {
    const value = readVault();
    if (locked) return null;
    change(value);
    if (!writeVault(value)) return null;
    refreshSoon();
    return value;
  }

  const draftOf = (value, id) => value.drafts.find(draft => draft.post.id === id);
  function removeDraft(id) {
    if (draftOf(readVault(), id)) mutate(value => { value.drafts = value.drafts.filter(draft => draft.post.id !== id); });
  }

  function remember(list) {
    for (const image of list || []) if (typeof image?.dataUrl === 'string') cache.set(image.id, image.dataUrl);
  }

  function openDatabase() {
    database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(STORE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = request.onblocked = () => reject(request.error);
    }).catch(() => null).then(db => {
      if (!db && !inline) {
        inline = true;
        mutate(() => {});
      }
      return db;
    });
    return database;
  }

  // 自分の画像DBへの読み書きは1本の列に並べ、片付けが書き込みを追い越さないようにする。
  function withImages(mode, run) {
    const job = queue.then(openDatabase).then(db => db && new Promise((resolve, reject) => {
      const transaction = db.transaction('images', mode);
      transaction.oncomplete = () => resolve(true);
      transaction.onabort = () => reject(transaction.error);
      run(transaction.objectStore('images'));
    }));
    queue = job.catch(() => {});
    return job;
  }

  // 文字の記録を先に書いてから画像を入れる（片付けが「記録にない画像」と見なさないため）。
  function storeImages(list = []) {
    remember(list);
    const fresh = list.filter(image => !stored.has(image?.id) && typeof image?.dataUrl === 'string' && imageURL.test(image.dataUrl));
    if (!fresh.length) return Promise.resolve(true);
    return withImages('readwrite', store => {
      for (const { id, dataUrl } of fresh) store.put({ id, dataUrl });
    }).then(done => {
      if (done) for (const { id } of fresh) stored.add(id);
      else mutate(() => {});
      return Boolean(done);
    }, () => false);
  }

  async function loadImages(list = []) {
    const known = new Map();
    for (const post of peek(() => statePosts(state)) || []) {
      for (const image of post.images || []) if (image?.dataUrl) known.set(image.id, image.dataUrl);
    }
    const lookup = image => image.dataUrl || cache.get(image.id) || known.get(image.id);
    const missing = list.filter(image => !lookup(image)).map(image => image.id);
    if (missing.length) {
      await withImages('readonly', store => {
        for (const id of missing) {
          const request = store.get(id);
          request.onsuccess = () => {
            if (typeof request.result?.dataUrl !== 'string') return;
            cache.set(id, request.result.dataUrl);
            stored.add(id);
          };
        }
      }).catch(() => {});
    }
    return list.flatMap(image => {
      const dataUrl = lookup(image);
      if (typeof dataUrl !== 'string' || !imageURL.test(dataUrl)) return [];
      cache.set(image.id, dataUrl);
      return [{ id: image.id, dataUrl, source: image.source, ...(typeof image.prompt === 'string' ? { prompt: image.prompt } : {}) }];
    });
  }

  function collectGarbage() {
    const value = readVault();
    if (locked) return;
    const keep = new Set([...vaultImages(value), ...(peek(() => imageDraft?.images) || [])].map(image => image.id));
    withImages('readwrite', store => {
      const request = store.openKeyCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (!keep.has(cursor.primaryKey)) {
          store.delete(cursor.primaryKey);
          stored.delete(cursor.primaryKey);
        }
        cursor.continue();
      };
    }).catch(() => {});
  }

  function snapshot(post) {
    const { images, media, ...rest } = post;
    const clone = JSON.parse(JSON.stringify(rest));
    if (Array.isArray(images)) clone.images = images.filter(image => typeof image?.id === 'string').map(image => imageMeta(image, false));
    return clone;
  }

  // ---------- 編集画面の自動保存と復元 ----------
  let session = null;     // いま開いている編集画面 { id, list, post, base, saved, loading }
  let opening = false;
  let pendingNew = null;  // リサーチ以外の新規ポストとして開く投稿
  let recovered = false;  // 再読み込み後の自動復元
  let timer = 0;
  let barAction = null;
  let barKind = '';
  let barTimer = 0;
  const bar = h('div', { class: 'vault-restore', role: 'status', hidden: true }, h('span'), h('button', { type: 'button' }));
  editor.querySelector('.composer-scroll')?.prepend(bar);
  bar.lastChild.addEventListener('click', () => barAction?.());

  function showBar(message, label, action, kind = 'info', ttl = 0) {
    clearTimeout(barTimer);
    bar.firstChild.textContent = message;
    bar.lastChild.textContent = label;
    barAction = action;
    barKind = kind;
    bar.hidden = false;
    if (ttl) barTimer = setTimeout(hideBar, ttl);
  }

  function hideBar() {
    clearTimeout(barTimer);
    bar.hidden = true;
    barAction = null;
    barKind = '';
  }

  const contentOf = (post, place) => ({
    text: typeof post.text === 'string' ? post.text : '',
    slot: post.slot || '',
    mode: place === 'replies' ? post.mode ?? post.kind ?? '' : '',
    images: post.images || [],
  });
  const sameContent = (a, b) => a.text.trim() === b.text.trim() && (a.slot || '') === (b.slot || '')
    && (a.mode || '') === (b.mode || '') && imageKey(a.images) === imageKey(b.images);

  function readComposer() {
    const fields = editor.elements;
    return {
      text: copy.value,
      slot: fields.slot?.value || '',
      mode: session?.list === 'replies' ? fields.replyMode?.value || '' : '',
      images: (peek(() => imageDraft?.images) || []).filter(image => typeof image?.id === 'string'),
    };
  }

  function refreshComposer() {
    copy.setCustomValidity('');
    updateComposer();
    resizeCopy();
    updateCharacterRing();
    pendingPublish = null;
    renderPostCheck(editing?.origin);
  }

  // 本文・予約・返し方はすぐ戻し、画像は読み出してから戻す。見つからなかった枚数を返す。
  function apply(content) {
    const s = session;
    copy.value = content.text;
    renderSlots(content.slot || '');
    if (s.list === 'replies' && content.mode) editor.elements.replyMode.value = content.mode;
    refreshComposer();
    const target = imageDraft;
    const want = content.images || [];
    const before = imageKey(target.images);
    if (imageKey(want) === before) return Promise.resolve(0);
    const token = {};
    s.loading = token;
    return loadImages(want).then(found => {
      if (session !== s || imageDraft !== target || imageKey(target.images) !== before) return 0;
      target.images = found;
      renderImageEditor();
      return want.length - found.length;
    }).finally(() => { if (s.loading === token) s.loading = null; });
  }

  function adoptResearchDraft(post) {
    // YBlendの案（blend-）は案ごとに独立した下書きにする。同じ話題の古い下書きを引き継ぐと、
    // 取り消した別の案の本文が開いたり、手直ししていない差分を学習したりするため。
    if (String(post.id).startsWith('blend-')) return null;
    const { origin } = post;
    // 通常のリサーチ側でも、YBlendの下書きを自分の下書きとして取り込まない（別の案や別アカウントの混入を防ぐ）。
    const old = readVault().drafts.find(draft => draft.list === 'new' && draft.post.id !== post.id
      && !String(draft.post.id).startsWith('blend-')
      && draft.post.origin?.type === 'research' && draft.post.origin.id === origin.id
      && draft.post.origin.summaryJa === origin.summaryJa);
    if (!old) return null;
    const edited = !sameContent(old, contentOf(old.post, 'new'));
    const value = mutate(next => {
      next.drafts = next.drafts.filter(draft => draft.post.id !== old.post.id);
      if (edited) next.drafts.push({ ...old, post: snapshot(post) });
    });
    return edited && value ? draftOf(value, post.id) : null;
  }

  function begin(post, isReply) {
    const current = editing;
    if (!current || !post || current.id !== post.id) return;
    if (pendingNew === post) {
      current.newPost = post;
      document.querySelector('#edit-label').textContent = '新規ポスト';
    }
    const auto = recovered;
    recovered = false;
    const place = isReply ? 'replies' : current.newPost ? 'new' : 'candidates';
    const s = { id: post.id, list: place, post, base: contentOf(post, place), saved: '', loading: null };
    session = s;
    hideBar();
    // 投稿データがまだ保存されていない（初回起動）と返信・引用のIDが読み込み直すたびに変わるので、下書きと結びつくよう先に保存する。
    if (isReply && peek(() => localStorage.getItem(key)) === null) save(false);
    if (locked) return;
    let draft = draftOf(readVault(), post.id);
    if (!draft && place === 'new' && post.origin?.type === 'research') draft = adoptResearchDraft(post);
    if (draft && !sameContent(draft, s.base)) {
      const label = auto ? '前回の続きを復元しました' : '保存していない編集を復元しました';
      showBar(label, '編集を破棄', discardEdits, 'restored');
      apply(draft).then(missing => {
        if (missing && session === s && barKind === 'restored') {
          showBar(label + '（画像' + missing + '枚は見つかりませんでした）', '編集を破棄', discardEdits, 'restored');
        }
      });
      mutate(value => { const record = draftOf(value, post.id); if (record) record.open = true; });
      return;
    }
    if (draft && place !== 'new') removeDraft(post.id);
    if (auto) showBar('前回の続きを開きました', '閉じる', hideBar);
    if (place === 'new') persist(true);
  }

  function queueDraft() {
    if (!session || opening) return;
    clearTimeout(timer);
    timer = setTimeout(() => safely(() => persist()), 400);
  }

  // 保存済みの内容と違うときだけ下書きを残す（新規ポストは保存先がないので開いている間ずっと残す）。
  function persist(force = false) {
    clearTimeout(timer);
    timer = 0;
    const s = session;
    if (!s || s.loading || locked || !peek(() => imageDraft)) return;
    const content = readComposer();
    const signature = JSON.stringify([content.text, content.slot, content.mode, imageKey(content.images)]);
    if (!force && signature === s.saved) return;
    s.saved = signature;
    if (s.list !== 'new' && sameContent(content, s.base)) {
      removeDraft(s.id);
      return;
    }
    remember(content.images);
    const record = {
      list: s.list, post: snapshot(s.post), text: content.text, slot: content.slot, mode: content.mode,
      images: content.images.map(image => imageMeta(image, false)), at: Date.now(), open: true,
    };
    if (!mutate(value => { value.drafts = [...value.drafts.filter(draft => draft.post.id !== s.id), record]; })) {
      s.saved = '';
      showBar('下書きを自動保存できませんでした。端末の空き容量を確認してください', '閉じる', hideBar);
      return;
    }
    storeImages(content.images);
  }

  function discardEdits() {
    const s = session;
    if (!s || !peek(() => imageDraft)) return;
    const edits = { ...readComposer(), images: [...imageDraft.images] };
    removeDraft(s.id);
    s.saved = '';
    apply(s.base).then(() => { if (session === s && s.list === 'new') persist(true); });
    showBar('編集を破棄しました', '元に戻す', () => {
      if (session !== s) return;
      apply(edits).then(() => { if (session === s) persist(true); });
      showBar('編集を元に戻しました', '編集を破棄', discardEdits, 'restored');
    }, 'undo', 8000);
  }

  function savedInState(s, content) {
    if (postedIds().has(s.id)) return true;
    const saved = listOf(s.list).find(post => post.id === s.id);
    return Boolean(saved) && sameContent(contentOf(saved, s.list), content);
  }

  // 保存や投稿に成功して閉じたときは消し、キャンセルで閉じたときは残す。
  function onClose(event) {
    if (event.target !== sheet || sheet.open || !session) return;
    persist();
    const s = session;
    session = null;
    clearTimeout(timer);
    hideBar();
    const draft = draftOf(readVault(), s.id);
    if (!draft) return;
    if (savedInState(s, draft)) {
      removeDraft(s.id);
      return;
    }
    mutate(value => { const record = draftOf(value, s.id); if (record) record.open = false; });
    showToast('編集中の内容を下書きに残しました', '破棄', () => {
      removeDraft(s.id);
      showToast('下書きを破棄しました');
    });
  }

  async function openDraft(draft, auto = false) {
    if (sheet.open) return;
    const id = draft.post.id;
    if (draft.list !== 'new') {
      const post = listOf(draft.list).find(item => item.id === id);
      if (!post) return auto ? undefined : openAsNew(draft);
      recovered = auto;
      try { openComposer(post, draft.list === 'replies'); } finally { recovered = false; }
      return;
    }
    const post = { ...structuredClone(draft.post), images: await loadImages(draft.post.images || []) };
    if (sheet.open) return;
    const research = post.origin?.type === 'research';
    recovered = auto;
    pendingNew = research ? null : post;
    try { openComposer(post, false, research ? { notice: '' } : undefined); } finally {
      pendingNew = null;
      recovered = false;
    }
  }

  // 元の投稿がもうない下書きは、新しい候補として開いて続きを書けるようにする。
  async function openAsNew(draft) {
    const images = await loadImages(draft.images);
    if (sheet.open) return;
    const category = categories.includes(draft.post.category) ? draft.post.category : inferCategory({ id: '', text: draft.text });
    const post = {
      id: 'restored-' + uid(), theme: themeCategories.indexOf(category), category,
      text: draft.text, slot: draft.slot, images,
    };
    pendingNew = post;
    try { openComposer(post, false); } finally { pendingNew = null; }
    if (session?.id === post.id) removeDraft(draft.post.id);
  }

  // ---------- ゴミ箱 ----------
  const requestedReset = new URL(location.href).searchParams.get('reset') === '1'
    || peek(() => new URL(performance.getEntriesByType('navigation')[0].name).searchParams.get('reset')) === '1';

  function decisions(value = readVault()) {
    const owner = ownerNow();
    const live = liveIds();
    const now = Date.now();
    return value.trash.filter(({ decision, post, at }) => decision && decision.owner === owner
      && !live.has(post.id) && now - at < KEEP);
  }

  // 同じ案をもう一度ボツにしても、古い編集画面から書き込めないようにする。
  function updateDecision(row, kind, note) {
    if (busy || savingPost || !ready) return false;
    const value = readVault();
    const entry = decisions(value).find(item => item.post.id === row.id
      && item.decision.token === row.token && item.decision.owner === row.owner
      && item.decision.kind === row.kind && item.decision.note === row.note);
    if (!entry) return false;
    const next = peek(() => cleanDecision({ ...entry.decision, kind, note }));
    if (!next) return false;
    entry.decision = next;
    if (!writeVault(value)) return false;
    refreshSoon();
    return true;
  }

  function forgetDecisions(owner) {
    const value = readVault();
    let changed = false;
    for (const entry of value.trash) {
      if (!entry.decision || (owner !== undefined && entry.decision.owner !== owner)) continue;
      delete entry.decision;
      changed = true;
    }
    if (!changed) return true;
    if (!writeVault(value)) return false;
    refreshSoon();
    return true;
  }

  function addTrash(post, place, at = Date.now(), decision) {
    remember(post.images);
    const entry = { list: place, post: snapshot(post), at, decision };
    if (!mutate(value => { value.trash = [entry, ...value.trash.filter(item => item.post.id !== post.id)]; })) return false;
    storeImages(post.images);
    return true;
  }

  // 一覧に戻った投稿（「元に戻す」など）はゴミ箱から外し、二重にしない。
  function pruneTrash() {
    const live = liveIds();
    if (!readVault().trash.some(entry => live.has(entry.post.id))) return;
    mutate(value => { value.trash = value.trash.filter(entry => !live.has(entry.post.id)); });
  }

  async function restoreTrash(id) {
    const entry = readVault().trash.find(item => item.post.id === id);
    if (!entry || sheet.open || peek(() => savingPost)) return;
    if (liveIds().has(id)) {
      pruneTrash();
      return;
    }
    savingPost = true;
    try {
      const images = await loadImages(entry.post.images || []);
      const post = structuredClone(entry.post);
      if (post.images) post.images = images;
      const list = listOf(entry.list);
      list.unshift(post);
      if (!await save()) {
        list.splice(list.indexOf(post), 1);
        return;
      }
      mutate(value => { value.trash = value.trash.filter(item => item.post.id !== id); });
      window.YRejections?.dismiss?.(id);
      render();
      const lost = (entry.post.images?.length || 0) - images.length;
      showToast((entry.list === 'replies' ? '返信・引用' : '候補') + 'に戻しました'
        + (lost > 0 ? '（画像' + lost + '枚は見つかりませんでした）' : ''), '取り消す', async () => {
        const current = listOf(entry.list);
        const index = current.findIndex(item => item.id === id);
        if (index < 0) return;
        const [removed] = current.splice(index, 1);
        if (await save()) {
          if (!addTrash(removed, entry.list, entry.at, entry.decision)) showToast('ゴミ箱に保存できませんでした');
          else if (entry.decision?.kind) window.dispatchEvent(new Event('yrejectionschange'));
        } else current.splice(index, 0, removed);
        render();
      });
    } finally {
      savingPost = false;
    }
  }

  // ---------- 学習タブの「下書き・ゴミ箱・バックアップ」 ----------
  let panelOpen = false;
  let pendingImport = null;
  let busy = false;
  let backupStatus = { text: '', error: false, place: 'file' };  // place: 'file'（バックアップ）/ 'auto'（自動バックアップ）
  let frame = 0;

  function refreshSoon() {
    if (frame || !main.querySelector('#vault')) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const panel = main.querySelector('#vault');
      if (panel) safely(() => fillPanel(panel));
    });
  }

  function setStatus(text, error = false, place = backupStatus.place) {
    backupStatus = { text, error, place };
    refreshSoon();
  }

  function mountPanel() {
    const anchor = main.querySelector('.learn');
    if (!anchor) return;
    pruneTrash();
    main.querySelector('#vault')?.remove();
    const panel = h('details', { id: 'vault', class: 'vault', open: panelOpen });
    panel.addEventListener('toggle', () => { panelOpen = panel.open; });
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('change', onPanelChange);
    fillPanel(panel);
    anchor.after(panel);
    window.YRejections?.mount?.();
  }

  function fillPanel(panel) {
    const active = panel.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active && [active.dataset.vault, active.dataset.id];
    const value = readVault();
    const live = liveIds();
    const now = Date.now();
    const inTrash = new Set(value.trash.map(entry => entry.post.id));
    const withDraft = new Set(value.drafts.map(draft => draft.post.id));
    const drafts = value.drafts.filter(draft => live.has(draft.post.id) || !inTrash.has(draft.post.id))
      .sort((a, b) => b.at - a.at);
    const trash = value.trash.filter(entry => !live.has(entry.post.id) && now - entry.at < KEEP)
      .sort((a, b) => b.at - a.at);
    panel.replaceChildren(
      h('summary', {}, h('span', { text: '下書き・ゴミ箱・バックアップ' }),
        h('span', { class: 'vault-count', text: '下書き' + drafts.length + '・ゴミ箱' + trash.length })),
      ...(locked ? [h('p', { class: 'vault-section vault-note', text: 'この端末の下書き・ゴミ箱のデータは別の版の形式のため、変更せずに残しています' })] : []),
      listSection('下書き', drafts, '保存していない編集は自動で残り、同じ投稿を開くと復元されます', draftItem),
      listSection('ゴミ箱', trash, 'ボツにした投稿は' + KEEP_DAYS + '日間ここに残り、元に戻せます',
        entry => trashItem(entry, withDraft.has(entry.post.id))),
      backupSection(),
      autoSection(),
    );
    if (!active) return;
    const match = focusKey[0] && [...panel.querySelectorAll('[data-vault]')]
      .find(element => element.dataset.vault === focusKey[0] && element.dataset.id === focusKey[1]);
    (match || panel.querySelector('summary')).focus({ preventScroll: true });
  }

  function listSection(title, items, note, renderItem) {
    return h('section', { class: 'vault-section' },
      h('h3', {}, title, h('small', { text: items.length + '件' })),
      h('p', { class: 'vault-note', text: note }),
      items.length ? h('ul', { class: 'vault-list' }, ...items.map(renderItem)) : null);
  }

  const itemMeta = (label, meta) => h('p', { class: 'vault-meta' },
    h('span', { class: 'vault-kind', text: label }), ...meta.filter(Boolean).map(text => h('span', { text })));
  const actionButton = (className, action, id, text, label) =>
    h('button', { type: 'button', class: className, 'data-vault': action, 'data-id': id, text, disabled: busy, 'aria-label': label });

  function draftItem(draft) {
    const id = draft.post.id;
    const isReply = draft.list === 'replies';
    const home = draft.list === 'new' || listOf(draft.list).some(post => post.id === id);
    const label = draft.list === 'new' ? (draft.post.origin?.type === 'research' ? 'リサーチから' : '新規')
      : !home ? (postedIds().has(id) ? '投稿済み' : '元の投稿なし')
        : isReply ? replyLabels[draft.mode || draft.post.kind] || '返信' : '候補';
    return h('li', { class: 'vault-item' },
      itemMeta(label, [ago(draft.at), isReply && handleOf(draft.post),
        draft.images.length && '画像' + draft.images.length + '枚', draft.slot && draft.slot + 'に予約']),
      h('p', { class: 'vault-text', text: preview(draft.text) }),
      h('div', { class: 'vault-actions' },
        actionButton('publish', 'resume', id, home ? '続きを書く' : '新規で開く'),
        actionButton('edit', 'discard', id, '破棄')));
  }

  function trashItem(entry, hasDraft) {
    const { post } = entry;
    const days = Math.max(1, Math.ceil((entry.at + KEEP - Date.now()) / DAY));
    const isReply = entry.list === 'replies';
    return h('li', { class: 'vault-item' },
      itemMeta(isReply ? replyLabels[post.kind] || '返信' : '候補', ['あと' + days + '日で削除',
        isReply && handleOf(post), post.images?.length && '画像' + post.images.length + '枚', hasDraft && '下書きあり']),
      h('p', { class: 'vault-text', text: preview(post.text) }),
      h('div', { class: 'vault-actions' }, actionButton('publish', 'restore', post.id, '元に戻す')));
  }

  function describe(stats) {
    return ['候補' + stats.candidates + '件', '返信・引用' + stats.replies + '件', '投稿済み' + stats.posted + '件',
      '画像' + stats.images + '枚', '下書き' + stats.drafts + '件', 'ゴミ箱' + stats.trash + '件',
      stats.research === null ? 'リサーチは最初のデータ' : 'リサーチ' + stats.research + '件', ...(stats.settings || [])].join('・');
  }

  // ファイルからでも自動バックアップからでも、同じ確認（置き換える／やめる）を通して applyBackup で読み込む。
  function confirmBox() {
    const kept = Object.keys(extras).filter(name => pendingImport.extensions?.[name] === undefined);
    return h('div', { class: 'vault-confirm', role: 'group', 'aria-label': '読み込みの確認' },
      h('p', { text: '「' + pendingImport.name + '」の内容で、この端末のデータを置き換えますか？' }),
      h('p', { class: 'vault-note', text: describe(pendingImport.stats) }),
      kept.length ? h('p', { class: 'vault-note', text: kept.map(name => extras[name].label).join('・')
        + 'はこのバックアップに含まれないため、今のまま残します' }) : null,
      h('p', { class: 'vault-note', text: '今のデータは消えます（AIの接続キーと自動バックアップはそのまま残ります）。心配なときは先に「書き出す」で保存してください' }),
      h('div', { class: 'vault-actions' },
        actionButton('reject', 'confirm', undefined, '置き換える'),
        actionButton('edit vault-safe', 'cancel', undefined, 'やめる')));
  }

  const statusLine = place => h('p', { class: 'vault-status' + (backupStatus.error ? ' is-error' : ''), role: 'status',
    text: backupStatus.place === place ? backupStatus.text : '' });

  function backupSection() {
    return h('section', { class: 'vault-section' },
      h('h3', {}, 'バックアップ'),
      h('p', { class: 'vault-note', text: '投稿・画像・ルール・学習・リサーチ・下書き・ゴミ箱（全アカウントのボツ理由とメモを含む）と、保存したリサーチ・学習した書き方・文章のモデル・表示テーマを1つのファイルに書き出し、別の端末などで読み込めます。AIの接続キーは含みません' }),
      h('div', { class: 'vault-actions' },
        actionButton('publish', 'export', undefined, '書き出す'),
        actionButton('edit', 'pick', undefined, '読み込む'),
        h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'data-vault': 'file', 'aria-label': 'バックアップファイル' })),
      pendingImport && pendingImport.place !== 'auto' ? confirmBox() : null,
      statusLine('file'));
  }

  function autoSection() {
    const on = autoOn();
    return h('section', { class: 'vault-section' },
      h('div', { class: 'vault-head' },
        h('h3', {}, '自動バックアップ', h('small', { text: snapList.length + '件（最大' + SNAP_MAX + '件）' })),
        h('label', { class: 'brain-switch' },
          h('input', { type: 'checkbox', role: 'switch', checked: on, disabled: busy, 'data-vault': 'auto',
            'aria-label': '自動バックアップ', 'aria-describedby': 'vault-auto-note' }),
          h('span', { 'aria-hidden': 'true' }))),
      h('p', { class: 'vault-note', id: 'vault-auto-note', text: 'オンにすると、この端末の中に最大' + SNAP_MAX
        + '件まで自動で残します。オンにしたときに1件、その後はアプリを開いている間に1日1回まで、変更があるときだけ作り、古いものから入れ替えます' }),
      h('p', { class: 'vault-note', text: 'ブラウザのデータを消すと一緒に消え、ほかの端末には移せません。機種変更などには「書き出す」を使ってください。画像が多いと容量を使います。AIの接続キーは含みません' }),
      autoError ? h('p', { class: 'vault-status is-error', text: autoError }) : null,
      snapList.length ? h('ul', { class: 'vault-list' }, ...snapList.map(snapItem))
        : on ? h('p', { class: 'vault-note', text: 'まだありません' }) : null,
      pendingImport?.place === 'auto' ? confirmBox() : null,
      statusLine('auto'));
  }

  const whole = value => Number.isSafeInteger(value) ? value : 0;
  const sizeText = bytes => !(bytes > 0) ? ''
    : '約' + (bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(bytes / 1024)) + 'KB');

  function snapItem(meta, index) {
    const when = dateTime.format(meta.at);
    const stats = isObject(meta.stats) ? meta.stats : {};
    return h('li', { class: 'vault-item' },
      itemMeta(['最新', '1つ前', '2つ前'][index] || '以前', [when, ago(meta.at), sizeText(meta.bytes)]),
      h('p', { class: 'vault-note', text: ['候補' + whole(stats.candidates) + '件', '投稿済み' + whole(stats.posted) + '件',
        '画像' + whole(stats.images) + '枚', '下書き' + whole(stats.drafts) + '件'].join('・') }),
      h('div', { class: 'vault-actions' },
        actionButton('publish', 'snap-restore', meta.id, 'この時点に戻す', 'この時点に戻す（' + when + '）'),
        actionButton('edit', 'snap-delete', meta.id, '削除', '削除（' + when + 'の自動バックアップ）')));
  }

  function onPanelClick(event) {
    const button = event.target.closest('button[data-vault]');
    if (!button || button.disabled) return;
    const { vault: action, id } = button.dataset;
    if (action === 'resume') resumeDraft(id);
    else if (action === 'discard') discardDraft(id);
    else if (action === 'restore') restoreTrash(id);
    else if (action === 'export') exportBackup();
    else if (action === 'pick') button.parentElement.querySelector('input[type="file"]').click();
    else if (action === 'confirm') applyBackup();
    else if (action === 'snap-restore') pickSnapshot(id);
    else if (action === 'snap-delete') removeSnapshot(id);
    else if (action === 'cancel') {
      pendingImport = null;
      setStatus('読み込みをやめました。データは変更していません');
    }
  }

  function onPanelChange(event) {
    const input = event.target;
    if (input.dataset?.vault === 'auto') {
      toggleAuto(input.checked);
      return;
    }
    if (input.dataset?.vault !== 'file') return;
    const [file] = input.files || [];
    input.value = '';
    if (file) readBackupFile(file);
  }

  function resumeDraft(id) {
    const draft = draftOf(readVault(), id);
    if (!draft || sheet.open || peek(() => savingPost)) return;
    openDraft(draft).catch(error => {
      console.error(error);
      showToast('下書きを開けませんでした');
    });
  }

  function discardDraft(id) {
    const draft = draftOf(readVault(), id);
    if (!draft) return;
    removeDraft(id);
    showToast('下書きを破棄しました', '取り消す', () => {
      mutate(value => { if (!draftOf(value, id)) value.drafts.push(draft); });
    });
  }

  // ---------- バックアップ ----------
  async function buildBackup() {
    let saved = new Map();
    try {
      const records = await mediaTransaction('readonly', store => store.getAll());
      saved = new Map(records.map(record => [record.id, record.dataUrl]));
    } catch { /* IndexedDB が使えないときはメモリ上の画像を使う */ }
    const data = structuredClone(state);
    const included = new Set();
    let missing = 0;
    const keepImages = list => list.filter(image => {
      const dataUrl = saved.get(image?.id) || image?.dataUrl;
      if (typeof dataUrl !== 'string' || !imageURL.test(dataUrl)) {
        missing++;
        return false;
      }
      image.dataUrl = dataUrl;
      included.add(image.id);
      return true;
    });
    for (const post of statePosts(data)) if (Array.isArray(post.images)) post.images = keepImages(post.images);
    const fill = async list => {
      const found = await loadImages(list);
      missing += list.length - found.length;
      for (const image of found) included.add(image.id);
      return found;
    };
    const value = readVault();
    const drafts = [];
    for (const draft of value.drafts) drafts.push({ ...draft, images: await fill(draft.images), open: false });
    const trash = [];
    for (const entry of value.trash) {
      trash.push({ ...entry, post: { ...entry.post, ...(entry.post.images && { images: await fill(entry.post.images) }) } });
    }
    let research = null;
    try {
      const raw = localStorage.getItem(researchStorage);
      if (raw !== null) research = normalizeResearchImport(JSON.parse(raw));
    } catch { research = null; }
    return {
      backup: {
        format: FORMAT, version: 1, exportedAt: new Date().toISOString(), state: data, research, vault: { drafts, trash },
        extensions: readExtras(),
      },
      missing, count: included.size,
    };
  }

  async function deliver(file) {
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(file);
    const link = h('a', { href: url, download: file.name, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  }

  async function exportBackup() {
    if (busy) return;
    busy = true;
    setStatus('書き出しの準備をしています…', false, 'file');
    try {
      const { backup, missing, count } = await buildBackup();
      let note = '';
      try { parseBackup(backup); } catch { note = '（一部のデータがこの版の形式と合わないため、読み込めない場合があります）'; }
      const file = new File([JSON.stringify(backup)], 'y-backup-' + stamp() + '.json', { type: 'application/json' });
      const result = await deliver(file);
      setStatus(result === 'cancelled' ? '書き出しをやめました' : '書き出しました（画像' + count + '枚）'
        + (missing ? '。画像' + missing + '枚はデータが見つからず含めていません' : '') + note);
    } catch (error) {
      console.error(error);
      setStatus('書き出せませんでした。もう一度お試しください', true);
    } finally {
      busy = false;
      refreshSoon();
    }
  }

  async function readBackupFile(file) {
    pendingImport = null;
    if (file.size > MAX_FILE) {
      setStatus('ファイルが大きすぎます（60MBまで）。データは変更していません', true, 'file');
      return;
    }
    setStatus('ファイルを確認しています…', false, 'file');
    try {
      const parsed = parseBackup(JSON.parse(await file.text()));
      pendingImport = { ...parsed, name: clip(file.name, 60), place: 'file' };
      setStatus('');
      requestAnimationFrame(() => main.querySelector('#vault .vault-safe')?.focus({ preventScroll: true }));
    } catch (error) {
      setStatus('読み込めませんでした。' + (error instanceof Invalid ? error.message + 'の内容に問題があります'
        : 'このアプリで書き出したバックアップファイルを選んでください') + '。データは変更していません', true);
    }
  }

  // 下書き・リサーチ・v18.1 の設定を書いたあと最後に投稿データを保存し、どこかで失敗したら全部元に戻す。
  // 書き換えるのは extras の表にある保存先だけ（xswipe_ai と自動バックアップには触れない）。
  async function applyBackup() {
    const incoming = pendingImport;
    if (!incoming || busy) return;
    if (!peek(() => ready) || peek(() => savingPost) || sheet.open || peek(() => checkingBrain) || peek(() => requestingResearchDraft)) {
      setStatus('ほかの処理が終わってから、もう一度お試しください', true);
      return;
    }
    const settings = Object.entries(incoming.extensions || {});  // v18 のファイルでは空（設定は今のまま）
    const names = [researchStorage, STORE, ...settings.map(([name]) => extras[name].storage)];
    const before = {};
    try {
      for (const name of [key, ...names]) before[name] = localStorage.getItem(name);
    } catch {
      setStatus('この端末の保存データを確認できないため、中止しました', true);
      return;
    }
    readVault();
    // 新しい版の形式（version 2 以降）で保存された設定も上書きしない。
    const newer = settings.find(([name]) => !extras[name].raw
      && peek(() => JSON.parse(before[extras[name].storage]).version > 1) === true);
    const unreadable = before[key] !== null && !peek(() => isV2(JSON.parse(before[key]))) ? '投稿データ'
      : before[researchStorage] !== null && !peek(() => normalizeResearchImport(JSON.parse(before[researchStorage]))) ? 'リサーチデータ'
        : locked ? '下書き・ゴミ箱' : newer ? extras[newer[0]].label : '';
    if (unreadable) {
      pendingImport = null;
      setStatus('この端末の' + unreadable + 'がこの版では読めない形式のため、上書きせずに中止しました', true);
      return;
    }
    busy = true;
    savingPost = true;
    pendingImport = null;
    setStatus('読み込んでいます…');
    await snapJob?.catch(() => {});  // 自動バックアップを作っている途中なら、終わってから書き換える
    const previous = state;
    let done = false;
    try {
      const images = vaultImages(incoming.vault);
      remember(images);
      if (!writeVault(incoming.vault)) throw new Error('vault');
      if (!await storeImages(images) && !inline) throw new Error('images');
      if (incoming.research) localStorage.setItem(researchStorage, JSON.stringify(incoming.research));
      else localStorage.removeItem(researchStorage);
      for (const [name, value] of settings) {
        const { storage, raw } = extras[name];
        if (value === null) localStorage.removeItem(storage);
        else localStorage.setItem(storage, raw ? value : JSON.stringify(value));
      }
      state = incoming.state;
      done = await save();
      if (!done) throw new Error('state');
    } catch {
      state = previous;
      // 先に書いたものを全部消して空きを作ってから、元の値を書き戻す。
      for (const name of names) {
        try { localStorage.removeItem(name); } catch { /* 戻せる範囲で戻す */ }
      }
      for (const name of names) {
        try { if (before[name] !== null) localStorage.setItem(name, before[name]); } catch { /* 戻せる範囲で戻す */ }
      }
      readVault();
      setStatus('読み込めませんでした（容量不足など）。データは元のままです', true);
    } finally {
      if (!done) {
        busy = false;
        savingPost = false;
        refreshSoon();
      }
    }
    if (!done) return;
    setStatus('読み込みました。画面を読み込み直します…');
    try { sessionStorage.setItem(NOTICE, 'imported'); } catch { /* 通知なしで続ける */ }
    await Promise.race([peek(() => serverQueue), new Promise(resolve => setTimeout(resolve, 4000))]);
    location.reload();
  }

  // ---------- 自動バックアップ（この端末の中だけ） ----------
  // オンのときだけ、専用の IndexedDB にバックアップと同じ内容を最大3件残す。オンにしたときに1件、
  // あとは開いている間に1日1回まで、保存データが前回と違うときだけ作る。消すのは「削除」と、4件目を作ったときの一番古いものだけ。
  let snapList = [];  // 一覧（新しい順）{ id, at, signature, stats, bytes }
  let snapDB = null;
  let snapJob = null;
  let snapReady = false;
  let autoTimer = 0;
  let autoError = '';
  const autoOn = () => peek(() => localStorage.getItem(AUTO)) === 'on';
  const timeOf = item => Number.isFinite(item?.at) ? item.at : 0;
  const exclusive = work => navigator.locks?.request ? navigator.locks.request(SNAP_DB, work) : work();  // 複数のタブで二重に作らない
  const snapProblem = error => (error instanceof Invalid ? 'この端末の' + error.message + 'がこの版の形式と合わないため'
    : '容量不足などで') + '、自動バックアップを作れませんでした';

  function openSnaps() {
    snapDB ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(SNAP_DB, 1);
      request.onupgradeneeded = () => {
        for (const name of ['meta', 'data']) request.result.createObjectStore(name, { keyPath: 'id' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); snapDB = null; };
        resolve(db);
      };
      request.onerror = request.onblocked = () => reject(request.error);
    });
    return snapDB.catch(error => { snapDB = null; throw error; });
  }

  function snapTx(mode, run) {
    return openSnaps().then(db => new Promise((resolve, reject) => {
      const transaction = db.transaction(['meta', 'data'], mode);
      let request;
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error || new Error('abort'));
      request = run(transaction.objectStore('meta'), transaction.objectStore('data'));
    }));
  }

  async function loadSnaps() {
    const list = await snapTx('readonly', meta => meta.getAll());
    snapList = (Array.isArray(list) ? list : []).filter(item => typeof item?.id === 'string' && timeOf(item))
      .sort((a, b) => timeOf(b) - timeOf(a));
    refreshSoon();
    return snapList;
  }

  // バックアップに入る保存データ（画像はIDで参照される）から作る目印。最新の自動バックアップと同じなら作らない。
  function fingerprint() {
    let hash = 2166136261;
    let size = 0;
    for (const name of [key, researchStorage, STORE, ...Object.values(extras).map(extra => extra.storage)]) {
      const value = peek(() => localStorage.getItem(name)) ?? '-';
      size += value.length;
      for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
      hash = Math.imul(hash ^ 10, 16777619);
    }
    return size.toString(36) + '.' + (hash >>> 0).toString(36);
  }

  // 結果: 'saved'（作った）/ 'same'（変更なし）/ 'wait'（今日は作成済み・ほかの処理中）。作れないときは例外。
  function takeSnapshot(force = false) {
    if (snapJob) return snapJob;
    if (busy || sheet.open || !autoOn()) return Promise.resolve('wait');
    snapJob = exclusive(async () => {
      readVault();
      if (locked) throw new Invalid('下書き・ゴミ箱');
      await loadSnaps();
      const signature = fingerprint();
      const newest = snapList[0];
      if (newest?.signature === signature) return 'same';
      if (!force && newest && new Date(newest.at).toDateString() === new Date().toDateString()) return 'wait';
      const { backup } = await buildBackup();
      const { stats } = parseBackup(backup);  // 戻せない内容なら残さない
      const text = JSON.stringify(backup);
      const record = { id: uid(), at: Date.now(), signature, stats, bytes: text.length };
      // 新しいものを書いてから古いものを消す（容量不足で失敗しても、それまでの分は残る）。
      await snapTx('readwrite', (meta, data) => {
        meta.put(record);
        data.put({ id: record.id, text });
        const all = meta.getAll();
        all.onsuccess = () => {
          for (const old of all.result.sort((a, b) => timeOf(b) - timeOf(a)).slice(SNAP_MAX)) {
            if (typeof old?.id !== 'string') continue;
            meta.delete(old.id);
            data.delete(old.id);
          }
        };
      });
      autoError = '';
      await loadSnaps();
      return 'saved';
    }).finally(() => { snapJob = null; });
    return snapJob;
  }

  function autoCheck() {
    if (!snapReady || autoError || !autoOn() || document.visibilityState === 'hidden') return;
    takeSnapshot().catch(error => {
      console.error(error);
      autoError = snapProblem(error) + '。次に開いたときにまた試します';
      refreshSoon();
    });
  }

  function scheduleAuto() {
    clearInterval(autoTimer);
    autoTimer = autoOn() ? setInterval(autoCheck, SNAP_CHECK) : 0;
  }

  function initAuto() {
    snapReady = true;
    if (peek(() => localStorage.getItem(AUTO)) == null) return;  // 一度もオンにしていなければデータベースも作らない
    loadSnaps().catch(error => console.error(error));
    scheduleAuto();
    setTimeout(autoCheck, 3000);
  }

  async function toggleAuto(on) {
    const before = peek(() => localStorage.getItem(AUTO)) ?? null;
    try {
      localStorage.setItem(AUTO, on ? 'on' : 'off');
    } catch {
      setStatus('この端末のブラウザに設定を保存できませんでした', true, 'auto');
      return;
    }
    autoError = '';
    scheduleAuto();
    if (!on) {
      setStatus('オフにしました。作成済みの自動バックアップは、削除するまで残ります', false, 'auto');
      return;
    }
    setStatus('オンにしました。いまの内容を保存しています…', false, 'auto');
    try {
      const result = await takeSnapshot(true);
      if (!autoOn()) return;
      setStatus('オンにしました。' + (result === 'saved' ? 'いまの内容を自動バックアップに残しました'
        : result === 'same' ? 'いまの内容は最新の自動バックアップと同じです' : '最初の1件は、ほかの処理が終わってから作ります'), false, 'auto');
    } catch (error) {
      console.error(error);
      try {
        if (before === null) localStorage.removeItem(AUTO);
        else localStorage.setItem(AUTO, 'off');
      } catch { /* 戻せる範囲で戻す */ }
      scheduleAuto();
      setStatus(snapProblem(error) + '。オフのままにしました', true, 'auto');
    }
  }

  // 戻すときは中身を読み直して検査し、ファイルの読み込みと同じ確認を出す。
  async function pickSnapshot(id) {
    const target = snapList.find(item => item.id === id);
    if (!target || busy) return;
    pendingImport = null;
    setStatus('自動バックアップを確認しています…', false, 'auto');
    try {
      const record = await snapTx('readonly', (meta, data) => data.get(id));
      const parsed = parseBackup(JSON.parse(record?.text));
      pendingImport = { ...parsed, name: '自動バックアップ（' + dateTime.format(target.at) + '）', place: 'auto', snapshot: id };
      setStatus('', false, 'auto');
      requestAnimationFrame(() => main.querySelector('#vault .vault-safe')?.focus());
    } catch (error) {
      console.error(error);
      setStatus('この自動バックアップは読み込めませんでした。データは変更していません', true, 'auto');
    }
  }

  async function removeSnapshot(id) {
    const target = snapList.find(item => item.id === id);
    if (!target || busy) return;
    try {
      await snapTx('readwrite', (meta, data) => {
        meta.delete(id);
        data.delete(id);
      });
      if (pendingImport?.snapshot === id) pendingImport = null;
      await loadSnaps();
      setStatus(dateTime.format(target.at) + 'の自動バックアップを削除しました。いまのデータはそのままです', false, 'auto');
      requestAnimationFrame(() => main.querySelector('#vault [data-vault="snap-delete"], #vault [data-vault="auto"]')
        ?.focus({ preventScroll: true }));
    } catch (error) {
      console.error(error);
      setStatus('削除できませんでした。もう一度お試しください', true, 'auto');
    }
  }

  // ---------- app.js への相乗り ----------
  function wrap(name, make) {
    const original = window[name];
    if (typeof original !== 'function' || original.vaultWrapped) return;
    const wrapped = make(original);
    wrapped.vaultWrapped = true;
    window[name] = wrapped;
  }

  wrap('openComposer', original => function (post, isReply) {
    if (session) safely(() => persist());
    opening = true;
    let result;
    try { result = original.apply(this, arguments); } finally { opening = false; }
    safely(() => begin(post, isReply));
    return result;
  });

  wrap('renderImageEditor', original => function () {
    const result = original.apply(this, arguments);
    queueDraft();
    return result;
  });

  wrap('decide', original => async function (row, action, post, index, isReply) {
    const rejected = post && (action === 'reject' || action === 'dismiss');
    const owner = rejected ? ownerNow() : null;
    const done = await original.apply(this, arguments);
    if (done && rejected) {
      safely(() => {
        const undo = undoAction;
        if (typeof undo === 'function') undoAction = async () => {
          await undo();
          pruneTrash();
          if (liveIds().has(post.id)) window.YRejections?.dismiss?.(post.id);
        };
        const decision = owner === null ? undefined : { owner, token: uid(), kind: '', note: '' };
        if (!addTrash(post, isReply ? 'replies' : 'candidates', Date.now(), decision)) {
          document.querySelector('#notice').textContent = 'ボツにしましたが、ゴミ箱に保存できませんでした';
          return;
        }
        if (decision) window.YRejections?.offer?.(post.id, decision.token);
      });
    }
    return done;
  });

  wrap('render', original => function () {
    const result = original.apply(this, arguments);
    if (peek(() => tab) === 'learn') safely(mountPanel);
    return result;
  });

  copy.addEventListener('input', () => {
    if (barKind === 'undo') hideBar();
    queueDraft();
  });
  editor.addEventListener('change', queueDraft);
  document.querySelector('#clear-schedule')?.addEventListener('click', queueDraft);
  document.addEventListener('close', event => safely(() => onClose(event)), true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && session) safely(() => persist());
    else if (document.visibilityState === 'visible') safely(autoCheck);
  });
  window.addEventListener('pagehide', () => { if (session) safely(() => persist()); });

  // 起動時: 30日を過ぎたゴミ箱と、保存済みと同じになった下書きを片付け、編集中に閉じた下書きを開き直す。
  function start() {
    openDatabase();
    if (requestedReset && !forgetDecisions()) showToast('ボツの理由を初期化できませんでした');
    const value = readVault();
    if (!locked) {
      const now = Date.now();
      const live = liveIds();
      const expired = new Set(value.trash.filter(entry => now - entry.at >= KEEP).map(entry => entry.post.id));
      const trash = value.trash.filter(entry => now - entry.at < KEEP && !live.has(entry.post.id));
      const drafts = value.drafts.flatMap(draft => {
        const id = draft.post.id;
        if (expired.has(id) && !live.has(id)) return [];
        const next = draft.list === 'new' && live.has(id) ? { ...draft, list: 'candidates' } : draft;
        const post = next.list !== 'new' && listOf(next.list).find(item => item.id === id);
        return post && sameContent(next, contentOf(post, next.list)) ? [] : [next];
      });
      if (trash.length !== value.trash.length || drafts.length !== value.drafts.length
        || drafts.some((draft, index) => draft !== value.drafts[index])) {
        writeVault({ version: 1, drafts, trash });
      }
      collectGarbage();
    }
    let code = null;
    try {
      code = sessionStorage.getItem(NOTICE);
      sessionStorage.removeItem(NOTICE);
    } catch { /* 通知なし */ }
    if (code === 'imported') showToast('バックアップを読み込みました');
    const pending = readVault().drafts.filter(draft => draft.open).sort((a, b) => b.at - a.at);
    if (!locked && pending.length) {
      mutate(next => { for (const draft of next.drafts) draft.open = false; });
      if (!sheet.open) openDraft(pending[0], true).catch(error => console.error(error));
    }
    initAuto();
    if (peek(() => tab) === 'learn') mountPanel();
  }

  (function waitForApp(tries) {
    if (peek(() => ready) === true && peek(() => state)) safely(start);
    else if (tries < 1200) setTimeout(waitForApp, 50, tries + 1);
  })(0);

  window.__xswipeVault = Object.freeze({
    rejections: Object.freeze({ decisions, updateDecision, forgetDecisions, ownerNow }),
    parseBackup, readVault, buildBackup: async () => (await buildBackup()).backup,
    snapshots: Object.freeze({ list: () => loadSnaps().then(list => list.slice()), take: () => takeSnapshot(true) }),
  });
})();
