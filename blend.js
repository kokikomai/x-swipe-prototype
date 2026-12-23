'use strict';

/*
 * v25 過去投稿 × トレンドで3案: 学習・リサーチの入口と、リサーチの「このネタでポストを作る」から開くダイアログ。
 *   照合・指示文・読み取り・点検は window.YBlendEngine（rank / match / prompt / parse / check）が受け持つ。
 *   過去の投稿は window.YHistory（list / owner / open）。"yhistorychange" で作りかけの結果と通信を取り消す。
 * AIに送るのは「3案をつくる」を押したときだけ。中身はネタ・選んだ過去の投稿（最大3件）・メモ・投稿ルールで、
 *   readAISettings() と window.YCoach.requestText を使う。接続キーは画面に出さない。
 * キーがなくても、指示文をコピーして返ってきたJSONを貼れば同じ確認画面になる（ひな形では埋めない）。
 * 選んだ1案を編集画面で開くだけで、投稿はしない。表示はすべて textContent。保存するデータはない。
 * 公開: window.YBlend.afterRender(tab) / create(item, fallback) / open()。
 */
(() => {
  if (window.YBlend) return;

  const MAX = 3;
  const SHOWN = 20;
  const dayFormat = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' });
  const timeFormat = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const compact = new Intl.NumberFormat('ja-JP', { notation: 'compact', maximumFractionDigits: 1 });
  const ui = { posts: [], ranked: null, item: null, matches: [], picked: [], picking: false, origin: null, results: null, controller: null };
  const $ = {};

  const arr = value => (Array.isArray(value) ? value : []);
  const text = value => (Array.isArray(value) ? value.join('、') : String(value ?? '')).trim();
  const fold = value => String(value ?? '').normalize('NFKC').toLowerCase();
  const when = (format, value) => {
    const date = new Date(value || NaN);
    return Number.isNaN(date.getTime()) ? '' : format.format(date);
  };
  const motion = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  const failure = error => (/[ぁ-んァ-ヶ一-龠]/.test(error?.message || '')
    ? error.message : '3案を作れませんでした。少し待ってからお試しください');

  function engine() {
    const api = window.YBlendEngine;
    return api && ['rank', 'match', 'prompt', 'parse', 'check'].every(name => typeof api[name] === 'function') ? api : null;
  }

  // app.js のグローバルは遅れて読む。名前が変わってもこの機能が止まるだけにする。
  function app() {
    try {
      return { state, feed: researchFeed, initial: initialResearchFeed, drafting: requestingResearchDraft };
    } catch {
      return null;
    }
  }

  const rules = () => app()?.state?.rules;
  const feedItems = () => arr(app()?.feed?.items);

  function posts() {
    try { return arr(window.YHistory?.list?.()); } catch { return []; }
  }

  // 「@name」「Yの採用記録」。後ろに「の投稿」を付けて使う。
  function owner() {
    let name = '';
    try { name = String(window.YHistory?.owner?.() || ''); } catch { /* 名前なしで表示する */ }
    return name === 'y-local' ? 'Yの採用記録' : name ? '@' + name : '過去';
  }

  function aiSettings() {
    if (typeof window.readAISettings !== 'function' || typeof window.YCoach?.requestText !== 'function') return null;
    try { return window.readAISettings(); } catch { return null; }
  }

  function el(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function button(label, className, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  // 3案どうしの重複: 空白・記号を除いた2文字ずつの重なりが 85% 以上なら「ほぼ同じ」。
  function similar(a, b) {
    const grams = value => {
      const chars = Array.from(fold(value).replace(/[\s\p{P}\p{S}]/gu, ''));
      const map = new Map();
      for (let index = 1; index < chars.length; index++) {
        const gram = chars[index - 1] + chars[index];
        map.set(gram, (map.get(gram) || 0) + 1);
      }
      return { key: chars.join(''), map, size: Math.max(0, chars.length - 1) };
    };
    const [left, right] = [grams(a), grams(b)];
    if (left.key === right.key) return true;
    if (!left.size || !right.size) return false;
    let overlap = 0;
    for (const [gram, total] of left.map) overlap += Math.min(total, right.map.get(gram) || 0);
    return (2 * overlap) / (left.size + right.size) >= 0.85;
  }

  // ---- 照合（YBlendEngine） ----

  function ranked() {
    if (ui.ranked) return ui.ranked;
    const items = feedItems();
    const byId = new Map(items.map(item => [item.id, item]));
    try {
      ui.ranked = arr(engine()?.rank(items, ui.posts)).filter(entry => entry?.item)
        .map(entry => ({ ...entry, item: byId.get(entry.item.id) || entry.item })).slice(0, 8);
    } catch {
      ui.ranked = [];
    }
    return ui.ranked;
  }

  // 見せる本文と送る本文をそろえるため、照合結果は YHistory.list() の投稿そのものに置き換える。
  function matchesFor(item) {
    if (!ui.posts.length) return [];
    let list = ui.ranked?.find(entry => entry.item === item)?.matches;
    if (!list) {
      try { list = engine()?.match(item, ui.posts); } catch { list = []; }
    }
    const byId = new Map(ui.posts.map(post => [post.id, post]));
    const seen = new Set();
    return arr(list).flatMap(match => {
      const post = byId.get(match?.post?.id);
      if (!post || seen.has(post.id)) return [];
      seen.add(post.id);
      return [{ post, reason: text(match.reason) }];
    });
  }

  function picked() {
    const byId = new Map(ui.posts.map(post => [post.id, post]));
    return ui.picked.map(id => byId.get(id)).filter(Boolean);
  }

  // ---- ダイアログ ----

  function build() {
    if ($.dialog) return;
    const dialog = $.dialog = el('dialog', 'yb');
    dialog.id = 'yblend';
    dialog.setAttribute('aria-labelledby', 'yb-title');
    const bar = el('div', 'yb-bar');
    const title = el('h2', '', '過去投稿 × トレンドで3案');
    title.id = 'yb-title';
    bar.append(button('閉じる', 'yb-close', () => dialog.close()), title);

    $.trend = el('section', 'yb-section');
    $.guide = el('section', 'yb-section');
    $.postsHead = el('div', 'yb-head');
    $.matches = el('div', 'yb-list');
    $.search = Object.assign(el('input', 'yb-input'), { type: 'search', placeholder: 'キーワードで絞り込む' });
    $.search.setAttribute('aria-label', '過去の投稿をキーワードで絞り込む');
    $.manual = el('div', 'yb-list');
    $.more = el('details', 'yb-more');
    $.more.append(el('summary', '', 'ほかの投稿から自分で選ぶ'), $.search, $.manual);
    $.count = el('p', 'yb-sub');
    $.posts = el('section', 'yb-section');
    $.posts.append($.postsHead, $.matches, $.more, $.count);

    $.note = Object.assign(el('textarea'), { rows: 2, maxLength: 300, placeholder: '例：自分の立場や、いちばん伝えたいこと' });
    const noteField = el('label', 'yb-field', 'メモ（任意）');
    noteField.append($.note);
    $.sendNote = el('p', 'yb-sub');
    $.send = button('', 'publish', send);
    $.stop = button('中止', 'edit', () => {
      stop('中止しました');
      sync();
      $.send.focus();
    });
    const actions = el('div', 'yb-actions');
    actions.append($.send, $.stop);
    $.keyNote = el('div', 'yb-head');
    $.keyNote.append(el('p', 'yb-sub', '接続キーが未設定のため、AIには送りません。下の「キーなしで作る」から、ChatGPTやGeminiで作れます。'),
      button('接続設定を開く', 'yb-link', openSettings));
    $.copyButton = button('指示文をコピー', 'edit', copyPrompt);
    $.prompt = Object.assign(el('textarea'), { readOnly: true, rows: 5, hidden: true });
    $.prompt.setAttribute('aria-label', 'コピーする指示文');
    $.paste = Object.assign(el('textarea'), { rows: 4, placeholder: '[{"angle": "…", "text": "…", "basis": "…"}]' });
    const pasteField = el('label', 'yb-field', '返ってきた結果（JSON）');
    pasteField.append($.paste);
    $.copy = el('details', 'yb-more');
    $.copy.append(el('summary', '', 'キーなしで作る（指示文をコピー）'),
      el('p', 'yb-sub', '指示文をコピーしてChatGPTやGeminiに貼り付け、返ってきた結果をそのまま下に貼り付けてください。'),
      $.copyButton, $.prompt, pasteField,
      button('貼り付けた結果を確認する', 'edit', () => showResults($.paste.value, ui.item, picked())));
    $.status = el('p', 'yb-status');
    $.status.setAttribute('role', 'status');
    $.single = button('過去の投稿を使わずに1案つくる', 'yb-link', () => leave(ui.origin?.fallback));
    $.make = el('section', 'yb-section');
    $.make.append(noteField, $.sendNote, actions, $.keyNote, $.copy, $.status, $.single);

    $.results = el('section', 'yb-section');
    $.scroll = el('div', 'yb-scroll');
    $.scroll.append(el('p', 'yb-lead', 'リサーチのネタと、自分の過去の投稿の接点から、切り口の違う下書きを3つ作ります。ここでは投稿されません。'),
      $.trend, $.guide, $.posts, $.make, $.results);
    dialog.append(bar, $.scroll);
    dialog.addEventListener('close', () => {
      stop(null);
      document.body.classList.remove('yb-open');
    });
    dialog.addEventListener('change', event => {
      if (event.target.matches?.('[data-yb-post]')) toggle(event.target.value, event.target.checked);
    });
    $.search.addEventListener('input', drawManual);
    document.body.append(dialog);
  }

  function open(item, fallback) {
    if (!engine() || !rules() || document.querySelector('#sheet')?.open || app()?.drafting) return false;
    build();
    if ($.dialog.open) return true;
    stop(null);
    Object.assign(ui, {
      posts: posts(), ranked: null, item: null, matches: [], picked: [], picking: !item, results: null,
      origin: item && typeof fallback === 'function' ? { item, fallback } : null,
    });
    for (const field of [$.note, $.search, $.paste, $.prompt]) field.value = '';
    $.prompt.hidden = true;
    $.copy.open = !aiSettings();
    say('');
    if (item) selectItem(item);
    draw();
    document.body.classList.add('yb-open');
    $.dialog.showModal();
    $.scroll.scrollTop = 0;
    return true;
  }

  // ネタを決めたら、照合で出た投稿を上から最大3件だけ選んでおく（送る前に外せる）。
  function selectItem(item) {
    Object.assign(ui, { item, picking: false, results: null, matches: matchesFor(item) });
    ui.picked = ui.matches.slice(0, MAX).map(match => match.post.id);
    $.more.open = !ui.matches.length;
    $.search.value = '';
    $.prompt.hidden = true;
  }

  function pick(item) {
    if (item !== ui.item) selectItem(item);
    ui.picking = false;
    draw();
    $.scroll.scrollTo({ top: 0, behavior: motion() });
    $.postsHead.querySelector('h3')?.focus({ preventScroll: true });
  }

  function draw() {
    const noPosts = !ui.posts.length;
    const noFeed = !ui.item && !feedItems().length;
    $.trend.hidden = noPosts ? !ui.item : noFeed;
    if (!$.trend.hidden) drawTrend(!noPosts);
    $.guide.hidden = !noPosts && !noFeed;
    if (!$.guide.hidden) drawGuide(noPosts);
    $.posts.hidden = $.make.hidden = !ui.item || noPosts || ui.picking;
    if (!$.posts.hidden) drawPosts();
    drawResults();
    sync();
  }

  function drawGuide(noPosts) {
    $.guide.replaceChildren(...(noPosts ? [
      el('p', '', '過去の投稿がまだありません。取り込むと、自分の経験や考えとネタの接点から3案を作れます。'),
      button('過去の投稿を取り込む', 'publish', () => leave(() => window.YHistory?.open?.())),
      ...(ui.origin ? [button('過去の投稿を使わずに1案つくる', 'edit', () => leave(ui.origin?.fallback))] : []),
    ] : [
      el('p', '', 'リサーチのデータがありません。リサーチでデータを取り込むと使えます。'),
      button('リサーチを開く', 'edit', () => leave(() => window.switchTab?.('research'))),
    ]));
  }

  function drawTrend(changeable) {
    const nodes = [el('h3', '', 'ネタ')];
    if (ui.item && !ui.picking) {
      nodes.push(trendCard(ui.item));
      if (changeable) {
        nodes.push(button('ネタを変える', 'yb-link', () => {
          ui.picking = true;
          draw();
          ($.trend.querySelector('[aria-pressed="true"]') || $.trend.querySelector('.yb-option'))?.focus();
        }));
      }
    } else {
      const list = ranked();
      const entries = ui.item && !list.some(entry => entry.item === ui.item)
        ? [{ item: ui.item, matches: ui.matches }, ...list] : list;
      nodes.push(sourceLine());
      if (entries.length) {
        const options = el('div', 'yb-options');
        options.append(...entries.map(trendOption));
        nodes.push(el('p', 'yb-sub', '過去の投稿と関係が深い順です。1つ選んでください。'), options);
      } else {
        nodes.push(el('p', 'yb-sub', '過去の投稿と関係の深いネタは見つかりませんでした。無理に結び付けず、リサーチで気になるネタの「このネタでポストを作る」から始めてください。'));
        if (!document.querySelector('#main .research')) {
          nodes.push(button('リサーチを開く', 'edit', () => leave(() => window.switchTab?.('research'))));
        }
      }
    }
    $.trend.replaceChildren(...nodes);
  }

  function trendOption({ item, matches, reason }) {
    const option = button('', 'yb-option', () => pick(item));
    option.setAttribute('aria-pressed', String(item === ui.item));
    const count = arr(matches).length;
    option.append(el('span', 'yb-meta', [item.category, item.period, count && '関係する投稿 ' + count + '件'].filter(Boolean).join('・')),
      el('span', 'yb-option-summary', item.summaryJa));
    if (text(reason)) option.append(el('span', 'yb-reason', text(reason)));
    return option;
  }

  function trendCard(item) {
    const card = el('div', 'yb-trend');
    const views = Number(item.impressions) > 0 && typeof window.formatResearchImpressions === 'function'
      ? window.formatResearchImpressions(Number(item.impressions)) + ' 閲覧' : '';
    card.append(el('p', 'yb-meta', [item.category, item.period, item.handle, views].filter(Boolean).join('・')),
      el('p', 'yb-summary', item.summaryJa), sourceLine(item));
    const url = typeof window.researchURL === 'function' ? window.researchURL(String(item.url || '')) : '';
    if (url) card.append(Object.assign(el('a', 'yb-link', '元の投稿を見る'), { href: url, target: '_blank', rel: 'noopener noreferrer' }));
    return card;
  }

  // 出典と日時。同梱のサンプルは、いま起きている話題ではないことを示す。
  function sourceLine(item) {
    const ctx = app();
    const feed = ctx?.feed || {};
    const sample = item ? arr(ctx?.initial?.items).includes(item) : Boolean(ctx) && feed === ctx.initial && feedItems().length > 0;
    const date = when(timeFormat, item ? item.fetchedAt || feed.updatedAt : feed.updatedAt);
    const line = el('p', 'yb-source', (text(item?.sourceName) || text(feed.sourceName) || '外部リサーチ') + (date ? '・' + date + '時点' : ''));
    if (sample) line.append(el('span', 'yb-chip', 'サンプル・リアルタイムではありません'));
    return line;
  }

  function drawPosts() {
    const heading = el('h3', '', '使う過去の投稿');
    heading.tabIndex = -1;
    const from = owner() + 'の投稿' + ui.posts.length.toLocaleString('ja-JP') + '件';
    $.postsHead.replaceChildren(heading, el('p', 'yb-sub', ui.matches.length
      ? from + 'から、このネタと関係がありそうなものを選びました。送る前に外せます（最大' + MAX + '件）。'
      : from + 'の中に、このネタと関係の深いものは見つかりませんでした。無理に結び付けず、使いたい投稿があれば自分で選んでください。'));
    $.matches.hidden = !ui.matches.length;
    $.matches.replaceChildren(...ui.matches.map(match => postRow(match.post, match.reason)));
    drawManual();
  }

  // 手で選ぶ一覧（照合に出た投稿は除く）。選んだものを先頭に、新しい順で最大20件。
  function drawManual() {
    const matched = new Set(ui.matches.map(match => match.post.id));
    const query = fold($.search.value).trim();
    const pool = ui.posts.filter(post => !matched.has(post.id) && (!query || fold(post.text).includes(query)))
      .sort((a, b) => Number(ui.picked.includes(b.id)) - Number(ui.picked.includes(a.id)));
    const rest = pool.length - SHOWN;
    $.manual.replaceChildren(...pool.slice(0, SHOWN).map(post => postRow(post)),
      ...(pool.length ? [] : [el('p', 'yb-sub', '見つかりませんでした')]),
      ...(rest > 0 ? [el('p', 'yb-sub', 'ほかに' + rest + '件あります。キーワードで絞り込めます')] : []));
    sync();
  }

  function postRow(post, reason) {
    const row = el('label', 'yb-post');
    const box = Object.assign(el('input'), { type: 'checkbox', value: post.id });
    box.dataset.ybPost = '';
    const body = el('span', 'yb-post-body');
    const meta = [when(dayFormat, post.createdAt), Number.isFinite(post.likes) ? 'いいね ' + compact.format(post.likes) : '']
      .filter(Boolean).join('・');
    body.append(el('span', 'yb-text', post.text));
    if (meta) body.append(el('span', 'yb-meta', meta));
    if (reason) body.append(el('span', 'yb-reason', '関連：' + reason));
    row.append(box, body);
    return row;
  }

  function toggle(id, on) {
    ui.picked = ui.picked.filter(value => value !== id);
    if (on) ui.picked = [...ui.picked, id].slice(0, MAX);
    $.prompt.hidden = true;
    sync();
  }

  function say(message, error = false) {
    $.status.textContent = message;
    $.status.classList.toggle('is-error', error);
  }

  function stop(message) {
    ui.controller?.abort();
    ui.controller = null;
    if (message != null && $.status) say(message);
  }

  // ボタンと選択の状態をまとめて合わせる。作成中は「中止」と「閉じる」以外を止める。
  function sync() {
    const busy = Boolean(ui.controller);
    const count = ui.picked.length;
    const settings = aiSettings();
    for (const node of $.scroll.querySelectorAll('button, input, textarea')) node.disabled = busy;
    for (const box of $.scroll.querySelectorAll('[data-yb-post]')) {
      box.checked = ui.picked.includes(box.value);
      box.disabled = busy || (!box.checked && count >= MAX);
    }
    $.count.textContent = count ? '選択中 ' + count + ' / ' + MAX + '件' : '使う投稿を1件以上選んでください';
    $.send.textContent = busy ? '作成中…' : '選んだ' + count + '件で3案をつくる';
    $.send.disabled = $.copyButton.disabled = busy || !count;
    $.send.hidden = $.sendNote.hidden = !settings;
    $.sendNote.textContent = settings ? (settings.provider === 'gemini' ? 'Gemini' : 'OpenAI') + 'に送るのは、このネタ、'
      + owner() + 'の投稿から選んだ' + count + '件、メモと投稿ルールです。ほかの過去の投稿は送りません。' : '';
    $.keyNote.hidden = Boolean(settings);
    $.stop.hidden = !busy;
    $.stop.disabled = false;
    $.single.hidden = !ui.origin || ui.origin.item !== ui.item;
    $.dialog.classList.toggle('is-busy', busy);
  }

  function buildPrompt() {
    const used = picked();
    if (!ui.item || !used.length) return null;
    try {
      const prompt = engine()?.prompt(ui.item, used, rules(), $.note.value.trim());
      if (typeof prompt?.system === 'string' && typeof prompt.user === 'string') return { prompt, used, item: ui.item };
    } catch { /* 下で知らせる */ }
    say('指示文を作れませんでした。選び直してからお試しください', true);
    return null;
  }

  // 押したときだけ送る。閉じる・中止・履歴の変更で取り消し、遅れて届いた返答は使わない。
  async function send() {
    const settings = aiSettings();
    const built = settings && !ui.controller && buildPrompt();
    if (!built) return;
    const controller = new AbortController();
    ui.controller = controller;
    ui.results = null;
    drawResults();
    say('AIが3案を作成中です。1分ほどかかることがあります');
    sync();
    $.stop.focus();
    try {
      const raw = await window.YCoach.requestText(settings, built.prompt, controller.signal, 90000);
      if (ui.controller !== controller) return;
      ui.controller = null;
      if (!showResults(raw, built.item, built.used)) $.send.focus();
    } catch (error) {
      if (ui.controller !== controller) return;
      ui.controller = null;
      say(failure(error), true);
      sync();
      $.send.focus();
    }
  }

  async function copyPrompt() {
    const built = buildPrompt();
    if (!built) return;
    const value = built.prompt.system + '\n\n' + built.prompt.user;
    try {
      await navigator.clipboard.writeText(value);
      $.prompt.hidden = true;
      say('コピーしました。ChatGPTやGeminiに貼り付けてください');
    } catch {
      Object.assign($.prompt, { value, hidden: false });
      $.prompt.focus();
      $.prompt.select();
      say('下の指示文を選んでコピーしてください');
    }
  }

  // AIの返答も貼り付けた結果も同じ確認にかける: 読み取り → 重複 → 点検（警告・エラー）→ 根拠。
  function showResults(raw, item, used) {
    const api = engine();
    if (!api || !item || ui.controller) return false;
    let list = [];
    try { list = arr(api.parse(String(raw ?? ''))); } catch { /* 読み取れない返答 */ }
    list = list.filter(idea => typeof idea?.text === 'string' && idea.text.trim()).slice(0, 3);
    if (!list.length) {
      say('結果を読み取れませんでした。作り直すか、返ってきたJSONの配列をそのまま貼り付けてください', true);
      sync();
      return false;
    }
    const notes = list.map((idea, index) => {
      let result = null;
      try { result = api.check(idea.text, item, used, ui.posts, rules()); } catch { /* 点検できなくても案は見せる */ }
      const warnings = arr(result?.warnings).map(String);
      if (list.some((other, at) => at !== index && similar(idea.text, other.text))) warnings.unshift('ほかの案とほぼ同じ内容です');
      if (!result) warnings.push('自動の点検ができませんでした。内容を確かめてください');
      return { errors: arr(result?.errors).map(String), warnings };
    });
    ui.results = { item, used, list, notes };
    say('');
    drawResults();
    sync();
    const heading = $.results.querySelector('h3');
    heading?.scrollIntoView({ block: 'start', behavior: motion() });
    heading?.focus({ preventScroll: true });
    return true;
  }

  function drawResults() {
    const result = ui.results;
    $.results.hidden = !result || result.item !== ui.item || $.make.hidden;
    if ($.results.hidden) return $.results.replaceChildren();
    const heading = el('h3', '', result.list.length + '案');
    heading.tabIndex = -1;
    const basis = result.used.length ? owner() + 'の投稿' + result.used.length + '件をもとに作りました。' : '';
    $.results.replaceChildren(heading,
      el('p', 'yb-sub', basis + '1つ選ぶと編集画面が開きます（まだ投稿されません）。'),
      ...result.list.map((idea, index) => ideaCard(idea, result.notes[index], index, result.item)),
      ...(result.list.length < 3 ? [el('p', 'yb-sub', result.list.length + '案だけ返ってきました。')] : []));
  }

  function ideaCard(idea, { errors, warnings }, index, item) {
    const card = el('article', 'yb-idea');
    const angle = el('p', 'yb-angle');
    angle.append(el('span', 'yb-num', '案' + (index + 1)), text(idea.angle) || '切り口の説明なし');
    card.append(angle, el('p', 'yb-idea-text', idea.text.trim()), el('p', 'yb-basis', '根拠：' + (text(idea.basis) || '記載なし')));
    if (errors.length || warnings.length) {
      const list = el('ul', 'yb-issues');
      for (const [level, messages] of [['error', errors], ['warn', warnings]]) {
        for (const message of messages) {
          const line = el('li', '', message);
          line.dataset.level = level;
          list.append(line);
        }
      }
      card.append(list);
    }
    card.append(button('この案を編集する', 'edit', () => edit(item, idea.text.trim())));
    return card;
  }

  function edit(item, value) {
    if (ui.controller || typeof window.openComposer !== 'function' || typeof window.researchPost !== 'function') return;
    $.dialog.close();
    if (document.querySelector('#sheet')?.open) return;
    window.openComposer(window.researchPost(item, value), false, { notice: '' });
  }

  function leave(next) {
    $.dialog.close();
    if (typeof next === 'function') next();
  }

  function openSettings() {
    leave(() => {
      window.switchTab?.('learn');
      const details = document.querySelector('#ai-settings');
      if (!details) return;
      details.open = true;
      details.scrollIntoView({ block: 'start' });
      details.querySelector('.ai-key')?.focus({ preventScroll: true });
    });
  }

  // ---- 学習・リサーチの入口 ----

  function entryNote() {
    const count = posts().length;
    return count ? owner() + 'の投稿' + count.toLocaleString('ja-JP') + '件と、リサーチのネタの接点から作ります'
      : '過去の投稿を取り込むと、リサーチのネタとの接点から3案を作れます';
  }

  function afterRender(tab) {
    if (!engine()) return;
    const host = tab === 'learn' ? document.querySelector('#main .learn')
      : tab === 'research' ? document.querySelector('#main .research-controls') : null;
    if (!host || host.querySelector('.yb-entry')) return;
    const entry = el('div', 'yb-entry');
    entry.append(button('過去投稿 × トレンドで3案', 'publish', () => open()), el('p', 'yb-entry-note', entryNote()));
    const anchor = host.querySelector(tab === 'learn' ? '[data-action="generate"]' : '#research-search');
    if (anchor) anchor.before(entry);
    else host.append(entry);
  }

  // リサーチのカードから: 過去の投稿があればそのネタで、なければ取り込みと従来の1案を選べる画面を開く。
  function create(item, fallback) {
    return Boolean(item && typeof item === 'object') && open(item, fallback);
  }

  // 履歴が変わったら、作成中の通信と結果を取り消して照合をやり直す（まだある投稿の選択だけ残す）。
  window.addEventListener('yhistorychange', () => {
    for (const node of document.querySelectorAll('.yb-entry-note')) node.textContent = entryNote();
    if (!$.dialog?.open) return;
    stop(null);
    const keep = new Set(ui.picked);
    Object.assign(ui, { posts: posts(), ranked: null, results: null });
    $.prompt.hidden = true;
    if (ui.item) {
      ui.matches = matchesFor(ui.item);
      ui.picked = ui.posts.filter(post => keep.has(post.id)).slice(0, MAX).map(post => post.id);
    }
    say('過去の投稿が更新されました。使う投稿を確かめてから作り直してください');
    draw();
  });

  window.YBlend = Object.freeze({ afterRender, create, open: () => open(), test: Object.freeze({ similar }) });
  afterRender(document.querySelector('#main .learn') ? 'learn' : document.querySelector('#main .research') ? 'research' : '');
})();
