'use strict';
/*
 * v18 下書きの自動保存・ゴミ箱（30日）・バックアップ
 *
 * 組み込み: index.html で style.css のあとに vault.css、app.js のあとに
 *   <script defer src="./vault.js"></script> を置くだけ（app.js の変更は不要）。
 * しくみ: app.js のグローバル関数 openComposer / decide / render / renderImageEditor を包み、
 *   編集画面とボツの流れに相乗りする。包んだ関数は元の処理をそのまま呼ぶ。
 * 保存先: localStorage「xswipe_vault_v1」に文字、IndexedDB「xswipe_vault_v1」に画像。
 *   app.js の cleanMedia は xswipe_media_v1 しか消さないので、下書きとゴミ箱の画像は残る。
 * 守ること: xswipe_ai（AIの接続キー）には触れない。読めない形式の保存データは上書きしない。
 */
(() => {
  const STORE = 'xswipe_vault_v1';
  const FORMAT = 'xswipe-backup';
  const NOTICE = 'xswipe_vault_notice';
  const KEEP_DAYS = 30;
  const DAY = 86400000;
  const KEEP = KEEP_DAYS * DAY;
  const MAX_FILE = 60 * 1024 * 1024;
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

  function cleanTrash(value, strict) {
    const where = 'ゴミ箱';
    need(isObject(value), where);
    const list = oneOf(value.list, ['candidates', 'replies'], where);
    return { list, post: (list === 'replies' ? cleanReply : cleanPost)(value.post, where, strict), at: num(value.at, where) };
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
    return {
      state: data, research, vault,
      stats: {
        candidates: data.candidates.length, replies: data.replies?.length ?? 0, posted: data.posted.length,
        images: seen.size, drafts: vault.drafts.length, trash: vault.trash.length, research: research ? research.items.length : null,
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
    const { origin } = post;
    const old = readVault().drafts.find(draft => draft.list === 'new' && draft.post.id !== post.id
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
  function addTrash(post, place, at = Date.now()) {
    remember(post.images);
    const entry = { list: place, post: snapshot(post), at };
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
      render();
      const lost = (entry.post.images?.length || 0) - images.length;
      showToast((entry.list === 'replies' ? '返信・引用' : '候補') + 'に戻しました'
        + (lost > 0 ? '（画像' + lost + '枚は見つかりませんでした）' : ''), '取り消す', async () => {
        const current = listOf(entry.list);
        const index = current.findIndex(item => item.id === id);
        if (index < 0) return;
        const [removed] = current.splice(index, 1);
        if (await save()) addTrash(removed, entry.list, entry.at);
        else current.splice(index, 0, removed);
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
  let backupStatus = { text: '', error: false };
  let frame = 0;

  function refreshSoon() {
    if (frame || !main.querySelector('#vault')) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const panel = main.querySelector('#vault');
      if (panel) safely(() => fillPanel(panel));
    });
  }

  function setStatus(text, error = false) {
    backupStatus = { text, error };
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
  const actionButton = (className, action, id, text) =>
    h('button', { type: 'button', class: className, 'data-vault': action, 'data-id': id, text, disabled: busy });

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
      stats.research === null ? 'リサーチは最初のデータ' : 'リサーチ' + stats.research + '件'].join('・');
  }

  function backupSection() {
    const confirmBox = pendingImport && h('div', { class: 'vault-confirm', role: 'group', 'aria-label': '読み込みの確認' },
      h('p', { text: '「' + pendingImport.name + '」の内容で、この端末のデータを置き換えますか？' }),
      h('p', { class: 'vault-note', text: describe(pendingImport.stats) }),
      h('p', { class: 'vault-note', text: '今のデータは消えます（AIの接続キーはそのまま残ります）。心配なときは先に「書き出す」で保存してください' }),
      h('div', { class: 'vault-actions' },
        actionButton('reject', 'confirm', undefined, '置き換える'),
        actionButton('edit vault-safe', 'cancel', undefined, 'やめる')));
    return h('section', { class: 'vault-section' },
      h('h3', {}, 'バックアップ'),
      h('p', { class: 'vault-note', text: '投稿・画像・ルール・学習・リサーチ・下書き・ゴミ箱を1つのファイルに書き出し、別の端末などで読み込めます。AIの接続キーは含みません' }),
      h('div', { class: 'vault-actions' },
        actionButton('publish', 'export', undefined, '書き出す'),
        actionButton('edit', 'pick', undefined, '読み込む'),
        h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'data-vault': 'file', 'aria-label': 'バックアップファイル' })),
      confirmBox,
      h('p', { class: 'vault-status' + (backupStatus.error ? ' is-error' : ''), role: 'status', text: backupStatus.text }));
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
    else if (action === 'cancel') {
      pendingImport = null;
      setStatus('読み込みをやめました。データは変更していません');
    }
  }

  function onPanelChange(event) {
    const input = event.target;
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
      backup: { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), state: data, research, vault: { drafts, trash } },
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
    setStatus('書き出しの準備をしています…');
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
      setStatus('ファイルが大きすぎます（60MBまで）。データは変更していません', true);
      return;
    }
    setStatus('ファイルを確認しています…');
    try {
      const parsed = parseBackup(JSON.parse(await file.text()));
      pendingImport = { ...parsed, name: [...file.name].slice(0, 60).join('') };
      setStatus('');
      requestAnimationFrame(() => main.querySelector('#vault .vault-safe')?.focus({ preventScroll: true }));
    } catch (error) {
      setStatus('読み込めませんでした。' + (error instanceof Invalid ? error.message + 'の内容に問題があります'
        : 'このアプリで書き出したバックアップファイルを選んでください') + '。データは変更していません', true);
    }
  }

  // 下書き・リサーチを書いたあと最後に投稿データを保存し、どこかで失敗したら全部元に戻す。
  async function applyBackup() {
    const incoming = pendingImport;
    if (!incoming || busy) return;
    if (!peek(() => ready) || peek(() => savingPost) || sheet.open || peek(() => checkingBrain) || peek(() => requestingResearchDraft)) {
      setStatus('ほかの処理が終わってから、もう一度お試しください', true);
      return;
    }
    const before = {};
    try {
      for (const name of [key, researchStorage, STORE]) before[name] = localStorage.getItem(name);
    } catch {
      setStatus('この端末の保存データを確認できないため、中止しました', true);
      return;
    }
    readVault();
    const unreadable = before[key] !== null && !peek(() => isV2(JSON.parse(before[key]))) ? '投稿データ'
      : before[researchStorage] !== null && !peek(() => normalizeResearchImport(JSON.parse(before[researchStorage]))) ? 'リサーチデータ'
        : locked ? '下書き・ゴミ箱' : '';
    if (unreadable) {
      pendingImport = null;
      setStatus('この端末の' + unreadable + 'がこの版では読めない形式のため、上書きせずに中止しました', true);
      return;
    }
    busy = true;
    savingPost = true;
    pendingImport = null;
    setStatus('読み込んでいます…');
    const previous = state;
    let done = false;
    try {
      const images = vaultImages(incoming.vault);
      remember(images);
      if (!writeVault(incoming.vault)) throw new Error('vault');
      if (!await storeImages(images) && !inline) throw new Error('images');
      if (incoming.research) localStorage.setItem(researchStorage, JSON.stringify(incoming.research));
      else localStorage.removeItem(researchStorage);
      state = incoming.state;
      done = await save();
      if (!done) throw new Error('state');
    } catch {
      state = previous;
      for (const name of [researchStorage, STORE]) {
        try {
          localStorage.removeItem(name);
          if (before[name] !== null) localStorage.setItem(name, before[name]);
        } catch { /* 戻せる範囲で戻す */ }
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
    const done = await original.apply(this, arguments);
    if (done && post && (action === 'reject' || action === 'dismiss')) {
      safely(() => {
        addTrash(post, isReply ? 'replies' : 'candidates');
        const undo = undoAction;
        if (typeof undo === 'function') undoAction = async () => { await undo(); pruneTrash(); };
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
  });
  window.addEventListener('pagehide', () => { if (session) safely(() => persist()); });

  // 起動時: 30日を過ぎたゴミ箱と、保存済みと同じになった下書きを片付け、編集中に閉じた下書きを開き直す。
  function start() {
    openDatabase();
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
    if (peek(() => tab) === 'learn') mountPanel();
  }

  (function waitForApp(tries) {
    if (peek(() => ready) === true && peek(() => state)) safely(start);
    else if (tries < 1200) setTimeout(waitForApp, 50, tries + 1);
  })(0);

  window.__xswipeVault = Object.freeze({ parseBackup, readVault, buildBackup: async () => (await buildBackup()).backup });
})();
