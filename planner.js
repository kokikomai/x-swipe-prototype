'use strict';

// Local-only additions: a new-post button, the schedule planner on the posted tab,
// and research bookmarks / filters / sorting / insights.
// Nothing here talks to X or any server; data stays in this browser.
// app.js calls only the functions exported on window.YPlanner (see the end of this file):
//   connect, afterRender, renderScheduled, prepareDraft, draftSaved,
//   researchMeta, researchItems, decorateResearchCard, mountResearch.
// Load this file before app.js so researchMeta is ready when the stored feed is read.
(() => {
  const MINUTE = 60000;
  const HOUR = 3600000;
  const DAY = 86400000;
  const MAX_AHEAD = 366 * DAY;
  const SAVED_KEY = 'xswipe_research_saved_v1';
  const MAX_SAVED = 500;
  const SNOWFLAKE_EPOCH = 1288834974657n;
  const SNOWFLAKE_START = Date.UTC(2010, 10, 4);
  const dayFormat = new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
  const researchTime = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const decimal = new Intl.NumberFormat('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  let api = null;

  function uid() {
    return crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className) {
    const node = el('button', className, label);
    node.type = 'button';
    return node;
  }

  function sheetOpen() {
    return Boolean(document.querySelector('#sheet')?.open);
  }

  function idle() {
    return Boolean(api) && !api.busy && !sheetOpen();
  }

  async function persist() {
    api.busy = true;
    try { return await api.save(); } finally { api.busy = false; }
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function hhmm(ms) {
    const date = new Date(ms);
    return pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function dateValue(ms) {
    const date = new Date(ms);
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function atFrom(day, time) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
    const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || '');
    if (!d || !t) return NaN;
    const date = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
    // Reject dates such as 02-31 that roll over into another day.
    return date.getDate() === Number(d[3]) ? date.getTime() : NaN;
  }

  function startOfDay(ms) {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }

  function dayLabel(ms, now) {
    const diff = Math.round((startOfDay(ms) - startOfDay(now)) / DAY);
    const prefix = ['今日', '明日', 'あさって'][diff];
    return (prefix ? prefix + ' · ' : '') + dayFormat.format(ms);
  }

  function minuteOf(ms) {
    return Math.floor(ms / MINUTE);
  }

  function ratioText(value) {
    return value >= 10 ? Math.round(value).toLocaleString('ja-JP') : decimal.format(value);
  }

  function count(value) {
    return api?.formatResearchImpressions ? api.formatResearchImpressions(Math.round(value))
      : Math.round(value).toLocaleString('ja-JP');
  }

  // New post ---------------------------------------------------------------

  const fab = button('', 'pl-compose');
  fab.hidden = true;
  fab.setAttribute('aria-label', '新しいポストを作成');
  fab.title = '新しいポスト';
  fab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
    + '<path d="M4 20v-4L15 5l4 4L8 20H4Z"/><path d="m12.5 7.5 4 4"/><path d="M6 2.5v5M3.5 5h5"/></svg>';
  document.querySelector('#nav')?.before(fab);

  function selectedCategory() {
    const value = document.querySelector('#category-filter [aria-pressed="true"]')?.dataset.category;
    return api.categories.includes(value) ? value : '';
  }

  fab.addEventListener('click', () => {
    if (!idle()) return;
    const category = selectedCategory();
    const post = { id: 'compose-' + uid(), text: '', ...(category ? { category } : {}), slot: '', images: [] };
    if (category) post.theme = api.themeCategories.indexOf(category);
    api.openComposer(post, false, { notice: '' });
  });

  function prepareDraft(post) {
    if (!api || !post || typeof post !== 'object') return;
    if (!api.categories.includes(post.category)) {
      post.category = api.inferCategory({ id: post.id, text: post.text });
    }
    if (!Number.isInteger(post.theme) || post.theme < 0) {
      post.theme = Math.max(0, api.themeCategories.indexOf(post.category));
    }
  }

  function draftSaved(post) {
    if (!api) return false;
    const list = api.state.candidates;
    api.showToast('下書きを保存しました', '取り消す', async () => {
      const index = list.indexOf(post);
      if (index < 0 || list !== api.state.candidates) {
        api.showToast('保存した後に変更があったため、取り消せませんでした');
        return;
      }
      list.splice(index, 1);
      if (!await api.save()) list.splice(index, 0, post);
      api.render();
    });
    return true;
  }

  function afterRender(tab) {
    fab.hidden = tab !== 'candidates';
    document.body.classList.toggle('pl-fab-on', !fab.hidden);
    if (tab !== 'posted') planEditor = null;
  }

  // Schedule planner on the posted tab --------------------------------------

  const mainEl = document.querySelector('#main');
  const nodeEntries = new WeakMap();
  const slotNotes = { past: '過ぎた時刻', taken: '予約あり', current: '今の予約' };
  let planEditor = null;
  let focusTarget = null;
  let editorSerial = 0;

  function ruleSlots() {
    const slots = api.state.rules?.slots;
    return Array.isArray(slots) ? slots.filter(slot => typeof slot === 'string' && /^\d{2}:\d{2}$/.test(slot)) : [];
  }

  function scheduledEntries(now = Date.now()) {
    return api.state.posted.map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry?.post && typeof entry.post === 'object' && Number.isFinite(entry.at) && entry.at > now)
      .sort((a, b) => a.entry.at - b.entry.at || a.index - b.index)
      .map(({ entry }) => entry);
  }

  function slotStates(day, current, now = Date.now()) {
    const taken = new Set(scheduledEntries(now).filter(entry => entry !== current).map(entry => minuteOf(entry.at)));
    return ruleSlots().map(slot => {
      const at = atFrom(day, slot);
      let status = 'free';
      if (!Number.isFinite(at) || at <= now) status = 'past';
      else if (current && minuteOf(current.at) === minuteOf(at)) status = 'current';
      else if (taken.has(minuteOf(at))) status = 'taken';
      return { slot, status };
    });
  }

  function freeText(day, now) {
    const states = slotStates(day, null, now);
    const free = states.filter(({ status }) => status === 'free').map(({ slot }) => slot);
    if (free.length) return '空き ' + free.join('・');
    return states.some(({ status }) => status === 'taken') ? '空きなし' : '';
  }

  function isReaction(entry) {
    const kind = entry.kind ?? entry.post.kind;
    return kind === 'reply' || kind === 'quote';
  }

  function entryNode(entry) {
    const node = el('article', 'pl-entry');
    nodeEntries.set(node, entry);
    node.setAttribute('aria-label', dayFormat.format(entry.at) + ' ' + hhmm(entry.at) + 'の予約');
    const top = el('div', 'pl-entry-top');
    const time = el('time', 'pl-time', hhmm(entry.at));
    time.dateTime = dateValue(entry.at) + 'T' + hhmm(entry.at);
    top.append(time, el('span', 'pl-badge', '予約'));
    node.append(top);
    node.insertAdjacentHTML('beforeend', api.postedHTML(entry));
    const actions = el('div', 'pl-entry-actions');
    const edit = button('日時を変更', 'pl-btn');
    edit.dataset.pl = 'edit';
    edit.setAttribute('aria-expanded', 'false');
    const cancel = button(isReaction(entry) ? '取り消して返信・引用に戻す' : '取り消して候補に戻す', 'pl-btn pl-btn-quiet');
    cancel.dataset.pl = 'cancel';
    actions.append(edit, cancel);
    node.append(actions);
    return node;
  }

  function nodeFor(root, entry) {
    return [...root.querySelectorAll('.pl-entry')].find(node => nodeEntries.get(node) === entry);
  }

  function renderScheduled(container) {
    if (!api || !container) return [];
    const now = Date.now();
    const entries = scheduledEntries(now);
    if (!entries.length) {
      planEditor = null;
      focusTarget = null;
      return [];
    }
    const section = el('section', 'pl-plan');
    section.setAttribute('aria-labelledby', 'pl-plan-title');
    const title = el('h2', 'pl-plan-title', '予約中');
    title.id = 'pl-plan-title';
    title.tabIndex = -1;
    title.append(el('span', 'pl-count', entries.length + '件'));
    section.append(title, el('p', 'pl-note',
      'この端末の中だけの予定です。Xへの送信や予約は行いません。時刻になると下の「投稿済み」に移ります'));
    let group;
    let groupDay;
    entries.forEach((entry, index) => {
      const day = startOfDay(entry.at);
      if (day !== groupDay) {
        groupDay = day;
        group = el('section', 'pl-day');
        const heading = el('h3', 'pl-day-head');
        heading.id = 'pl-day-' + index;
        heading.append(el('span', '', dayLabel(entry.at, now)));
        const free = freeText(dateValue(entry.at), now);
        if (free) heading.append(el('small', 'pl-free', free));
        group.setAttribute('aria-labelledby', heading.id);
        group.append(heading);
        section.append(group);
      }
      group.append(entryNode(entry));
    });
    container.prepend(section, el('h2', 'pl-history-title', '投稿済み'));
    if (planEditor && entries.includes(planEditor.entry)) openEditor(nodeFor(section, planEditor.entry), planEditor);
    else planEditor = null;
    const target = focusTarget === 'title' ? title
      : focusTarget && nodeFor(section, focusTarget)?.querySelector('[data-pl="edit"]');
    focusTarget = null;
    target?.focus();
    return entries.map(entry => entry.post);
  }

  function field(row, label, type, name, value) {
    const wrap = el('label', 'pl-field');
    const input = document.createElement('input');
    input.type = type;
    input.name = name;
    input.required = true;
    input.value = value;
    wrap.append(el('span', '', label), input);
    row.append(wrap);
    return input;
  }

  function renderSlotChips(form, entry) {
    const container = form.querySelector('.pl-slots .slots');
    const day = form.elements['pl-date'].value;
    const time = form.elements['pl-time'].value;
    if (!ruleSlots().length) {
      container.replaceChildren(el('p', 'pl-note', '「学習」タブの「よく使う予約時刻」を登録すると、ここから選べます'));
      return;
    }
    if (!Number.isFinite(atFrom(day, '00:00'))) {
      container.replaceChildren(el('p', 'pl-note', '日付を選ぶと、空いている時刻が分かります'));
      return;
    }
    container.replaceChildren(...slotStates(day, entry).map(({ slot, status }) => {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'pl-slot';
      radio.value = slot;
      radio.disabled = status === 'past' || status === 'taken';
      radio.checked = !radio.disabled && slot === time;
      const caption = el('span', 'pl-slot-' + status, slot);
      if (slotNotes[status]) caption.append(el('small', '', slotNotes[status]));
      label.append(radio, caption);
      return label;
    }));
  }

  function openEditor(node, values) {
    if (!node) return null;
    const entry = nodeEntries.get(node);
    const toggle = node.querySelector('[data-pl="edit"]');
    const form = el('form', 'pl-editor');
    form.id = 'pl-editor-' + (++editorSerial);
    form.noValidate = true;
    form.setAttribute('aria-label', '予約日時の変更');
    const now = Date.now();
    const row = el('div', 'pl-editor-row');
    const date = field(row, '日付', 'date', 'pl-date', values?.date || dateValue(entry.at));
    date.min = dateValue(now);
    date.max = dateValue(now + MAX_AHEAD);
    const time = field(row, '時刻', 'time', 'pl-time', values?.time || hhmm(entry.at));
    const slots = el('fieldset', 'pl-slots');
    slots.append(el('legend', '', 'よく使う予約時刻'), el('div', 'slots'));
    const message = el('p', 'pl-editor-msg');
    message.setAttribute('role', 'alert');
    const actions = el('div', 'pl-editor-actions');
    const submit = el('button', 'pl-btn pl-btn-primary', '変更する');
    submit.type = 'submit';
    const close = button('やめる', 'pl-btn pl-btn-quiet');
    close.dataset.pl = 'close';
    actions.append(submit, close);
    form.append(row, slots, message, actions);
    node.append(form);
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-controls', form.id);
    planEditor = { entry, date: date.value, time: time.value };
    renderSlotChips(form, entry);
    return form;
  }

  function closeEditor(restoreFocus) {
    planEditor = null;
    const form = mainEl?.querySelector('.pl-editor');
    if (!form) return;
    const toggle = form.closest('.pl-entry')?.querySelector('[data-pl="edit"]');
    form.remove();
    toggle?.setAttribute('aria-expanded', 'false');
    toggle?.removeAttribute('aria-controls');
    if (restoreFocus) toggle?.focus();
  }

  function say(form, text) {
    form.querySelector('.pl-editor-msg').textContent = text;
  }

  function stillScheduled(entry) {
    return api.state.posted.includes(entry) && entry.at > Date.now();
  }

  function moved() {
    planEditor = null;
    api.render();
    api.showToast('この予約は時刻を過ぎたため「投稿済み」に移りました');
  }

  async function reschedule(form, entry) {
    const now = Date.now();
    const at = atFrom(form.elements['pl-date'].value, form.elements['pl-time'].value);
    if (!stillScheduled(entry)) return moved();
    if (!Number.isFinite(at)) return say(form, '日付と時刻を正しく入れてください');
    if (at <= now) return say(form, '過ぎた日時には予約できません。これから先の日時を選んでください');
    if (at > now + MAX_AHEAD) return say(form, '予約できるのは1年先までです');
    if (minuteOf(at) === minuteOf(entry.at)) return closeEditor(true);
    if (scheduledEntries(now).some(other => other !== entry && minuteOf(other.at) === minuteOf(at))) {
      return say(form, 'その時刻には別の予約があります。ほかの時刻を選んでください');
    }
    const before = { at: entry.at, slot: entry.post.slot };
    const reaction = isReaction(entry);
    // Replies are always sent right away, so only a candidate keeps the time as its slot.
    const apply = (value, slot) => {
      entry.at = value;
      if (reaction) return;
      if (slot === undefined) delete entry.post.slot;
      else entry.post.slot = slot;
    };
    apply(at, hhmm(at));
    if (!await persist()) {
      apply(before.at, before.slot);
      return say(form, '保存できなかったため、日時は変わっていません');
    }
    planEditor = null;
    focusTarget = entry;
    api.refreshSchedule();
    api.render();
    api.showToast('予約を' + dayFormat.format(at) + ' ' + hhmm(at) + 'に変更しました', '元に戻す', async () => {
      if (!api.state.posted.includes(entry) || entry.at !== at) {
        api.showToast('変更した後に別の操作があったため、元に戻せませんでした');
        return;
      }
      if (before.at <= Date.now()) {
        api.showToast('元の時刻を過ぎているため、元に戻せませんでした');
        return;
      }
      apply(before.at, before.slot);
      if (!await api.save()) apply(at, hhmm(at));
      api.refreshSchedule();
      api.render();
    });
  }

  function freeId(id, list, prefix) {
    return typeof id === 'string' && id && !list.some(item => item?.id === id) ? id : prefix + uid();
  }

  function restored(entry) {
    const { state } = api;
    const post = entry.post;
    if (!isReaction(entry)) {
      const id = freeId(post.id, state.candidates, 'restored-');
      return { list: state.candidates, item: id === post.id ? post : { ...post, id }, label: '候補' };
    }
    const kind = entry.kind ?? post.kind;
    const origin = entry.origin ?? post.origin ?? {};
    const incoming = origin.kind === 'reply' || origin.kind === 'quote' ? origin.kind : kind;
    const text = value => typeof value === 'string' ? value : '';
    const item = {
      id: freeId(post.id, state.replies, 'reaction-'), kind: incoming,
      author: text(origin.author), handle: text(origin.handle), body: text(origin.body), target: text(origin.target),
      text: text(post.text), slot: '', images: Array.isArray(post.images) ? post.images : [],
    };
    if (kind !== incoming) item.mode = kind;
    return { list: state.replies, item, label: '返信・引用' };
  }

  async function cancelEntry(entry) {
    const { state } = api;
    const index = state.posted.indexOf(entry);
    if (index < 0) return api.render();
    if (!stillScheduled(entry)) return moved();
    const { list, item, label } = restored(entry);
    state.posted.splice(index, 1);
    list.unshift(item);
    if (!await persist()) {
      list.splice(list.indexOf(item), 1);
      state.posted.splice(index, 0, entry);
      return;
    }
    if (planEditor?.entry === entry) planEditor = null;
    focusTarget = 'title';
    api.refreshSchedule();
    api.render();
    api.showToast('予約を取り消して「' + label + '」に戻しました', '元に戻す', async () => {
      const at = list.indexOf(item);
      if (at < 0 || state !== api.state) {
        api.showToast('戻した後に変更があったため、元に戻せませんでした');
        return;
      }
      list.splice(at, 1);
      state.posted.splice(Math.min(index, state.posted.length), 0, entry);
      if (!await api.save()) {
        state.posted.splice(state.posted.indexOf(entry), 1);
        list.splice(at, 0, item);
      }
      api.refreshSchedule();
      api.render();
    });
  }

  function remember(form) {
    if (planEditor) Object.assign(planEditor, { date: form.elements['pl-date'].value, time: form.elements['pl-time'].value });
  }

  mainEl?.addEventListener('click', event => {
    const control = event.target.closest('[data-pl]');
    const node = control?.closest('.pl-entry');
    const entry = node && nodeEntries.get(node);
    if (!api || !entry) return;
    const action = control.dataset.pl;
    if (action === 'edit') {
      const open = Boolean(node.querySelector('.pl-editor'));
      closeEditor(open);
      if (!open) openEditor(node)?.elements['pl-date'].focus();
    } else if (action === 'close') {
      closeEditor(true);
    } else if (action === 'cancel') {
      cancelEntry(entry);
    }
  });

  mainEl?.addEventListener('submit', event => {
    const form = event.target.closest?.('.pl-editor');
    if (!form || !api) return;
    event.preventDefault();
    const entry = nodeEntries.get(form.closest('.pl-entry'));
    if (entry) reschedule(form, entry);
  });

  mainEl?.addEventListener('input', event => {
    const input = event.target;
    const form = input.closest?.('.pl-editor');
    if (!form) return;
    say(form, '');
    if (input.name === 'pl-date') renderSlotChips(form, nodeEntries.get(form.closest('.pl-entry')));
    if (input.name === 'pl-time') {
      for (const radio of form.querySelectorAll('[name="pl-slot"]')) radio.checked = !radio.disabled && radio.value === input.value;
    }
    remember(form);
  });

  mainEl?.addEventListener('change', event => {
    const input = event.target;
    const form = input.closest?.('.pl-editor');
    if (!form || input.name !== 'pl-slot') return;
    form.elements['pl-time'].value = input.value;
    say(form, '');
    remember(form);
  });

  mainEl?.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !event.target.closest?.('.pl-editor')) return;
    event.preventDefault();
    closeEditor(true);
  });

  // Research: keys, metadata and bookmarks ---------------------------------

  const statusURL = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/web|[^/?#]+)\/status(?:es)?\/(\d{6,20})(?:[/?#]|$)/i;
  const keyCache = new WeakMap();
  const view = { saved: false, unused: false, dedup: true, sort: 'views' };
  let savedCache = null;
  let analysis = null;
  let ctx = null;
  let research = null;

  function plain(value) {
    if (typeof value === 'string') return value.trim();
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  }

  function safeURL(value) {
    const text = plain(value);
    if (!/^https?:\/\//i.test(text)) return '';
    try {
      return new URL(text).hostname ? text : '';
    } catch {
      return '';
    }
  }

  function hash(text) {
    let value = 5381;
    for (let index = 0; index < text.length; index++) value = (Math.imul(value, 33) ^ text.charCodeAt(index)) >>> 0;
    return value.toString(36);
  }

  function statusId(url) {
    return typeof url === 'string' ? statusURL.exec(url.trim())?.[1] || '' : '';
  }

  // The same post keeps one key across lists and imports: its X post number, its URL, or its text.
  function researchKey(item) {
    const id = statusId(item?.url);
    if (id) return 'x:' + id;
    const url = safeURL(item?.url);
    if (url) {
      const parsed = new URL(url);
      for (const name of [...parsed.searchParams.keys()]) {
        if (/^utm_/i.test(name)) parsed.searchParams.delete(name);
      }
      return 'u:' + parsed.hostname.replace(/^www\./i, '').toLowerCase() + parsed.pathname.replace(/\/+$/, '') + parsed.search;
    }
    return 't:' + hash(plain(item?.handle).replace(/^@+/, '').toLowerCase() + '\n' + plain(item?.summaryJa).replace(/\s+/g, ' '));
  }

  function keyOf(item) {
    if (!item || typeof item !== 'object') return researchKey(item);
    let key = keyCache.get(item);
    if (!key) {
      key = researchKey(item);
      keyCache.set(item, key);
    }
    return key;
  }

  function timeValue(value) {
    const ms = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
    return Number.isFinite(ms) && ms > Date.UTC(2006, 2, 21) && ms < Date.now() + DAY ? ms : NaN;
  }

  // Keeps optional numbers an import really contains; nothing is guessed here.
  function researchMeta(item) {
    if (!item || typeof item !== 'object') return {};
    const source = item.meta && typeof item.meta === 'object' && !Array.isArray(item.meta) ? item.meta : {};
    const meta = {};
    const posted = timeValue(item.postedAt ?? item.createdAt ?? item.created_at ?? source.postedAt);
    if (Number.isFinite(posted)) meta.postedAt = new Date(posted).toISOString();
    const followers = Number(item.followers ?? item.followersCount ?? item.followers_count
      ?? item.authorFollowers ?? source.followers);
    if (Number.isFinite(followers) && followers >= 1) meta.followers = Math.trunc(followers);
    return Object.keys(meta).length ? { meta } : {};
  }

  function snapshot(item, feed) {
    if (!item || typeof item !== 'object') return null;
    const summaryJa = plain(item.summaryJa);
    if (!summaryJa) return null;
    const impressions = Number(item.impressions);
    const handle = plain(item.handle).replace(/^@+/, '');
    return {
      id: plain(item.id) || 'saved-' + hash(summaryJa), summaryJa,
      category: plain(item.category), period: plain(item.period), handle: handle ? '@' + handle : '',
      impressions: Number.isFinite(impressions) ? Math.max(0, Math.trunc(impressions)) : 0,
      url: safeURL(item.url), fetchedAt: plain(item.fetchedAt) || plain(feed?.updatedAt),
      sourceName: plain(item.sourceName) || plain(feed?.sourceName),
      ...(item.originalText ? { originalText: plain(item.originalText) } : {}),
      ...researchMeta(item),
    };
  }

  window.addEventListener('storage', event => {
    if (event.key === SAVED_KEY || event.key === null) savedCache = null;
  });

  function loadSaved() {
    if (savedCache) return savedCache;
    savedCache = new Map();
    try {
      const stored = JSON.parse(localStorage.getItem(SAVED_KEY));
      for (const record of Array.isArray(stored?.items) ? stored.items : []) {
        const item = snapshot(record?.item);
        const key = item && keyOf(item);
        if (key && !savedCache.has(key)) savedCache.set(key, { key, savedAt: Number(record.savedAt) || 0, item });
      }
    } catch { /* Treat unreadable bookmarks as none. */ }
    return savedCache;
  }

  function storeSaved(saved) {
    const items = [...saved.values()].sort((a, b) => b.savedAt - a.savedAt);
    localStorage.setItem(SAVED_KEY, JSON.stringify({ version: 1, items }));
  }

  function usedKeys() {
    const used = new Set();
    const { state } = api;
    for (const post of [...(state.candidates || []), ...(state.posted || []).map(entry => entry?.post)]) {
      if (post?.origin?.type === 'research') used.add(keyOf(post.origin));
    }
    return used;
  }

  // Research: metrics -------------------------------------------------------

  function postedTime(item) {
    const explicit = Date.parse(item?.meta?.postedAt ?? '');
    if (Number.isFinite(explicit)) return { at: explicit, from: 'data' };
    const id = statusId(item?.url);
    if (!id) return null;
    try {
      // X post numbers carry the time they were posted.
      const at = Number((BigInt(id) >> 22n) + SNOWFLAKE_EPOCH);
      return at > SNOWFLAKE_START && at < Date.now() + DAY ? { at, from: 'id' } : null;
    } catch {
      return null;
    }
  }

  function observedTime(item, feed) {
    const fetched = Date.parse(item?.fetchedAt ?? '');
    if (Number.isFinite(fetched)) return fetched;
    const updated = Date.parse(feed?.updatedAt ?? '');
    return Number.isFinite(updated) ? updated : NaN;
  }

  function viewRate(item, feed) {
    if (!(item?.impressions > 0)) return null;
    const posted = postedTime(item);
    const observed = observedTime(item, feed);
    if (!posted || !Number.isFinite(observed)) return null;
    const hours = (observed - posted.at) / HOUR;
    return hours >= 1 / 6 ? { value: item.impressions / hours, hours, from: posted.from } : null;
  }

  function followerRatio(item) {
    const followers = item?.meta?.followers;
    return item?.impressions > 0 && followers > 0 ? item.impressions / followers : null;
  }

  function median(values) {
    const sorted = values.filter(value => value > 0).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = sorted.length >> 1;
    return { value: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, count: sorted.length };
  }

  function best(items) {
    return items.reduce((top, item) => item.impressions > top.impressions ? item : top);
  }

  function medians(items, field) {
    const groups = new Map();
    for (const item of items) {
      if (!item[field]) continue;
      const posts = groups.get(item[field]) ?? new Map();
      const previous = posts.get(keyOf(item));
      if (!previous || item.impressions > previous.impressions) posts.set(keyOf(item), item);
      groups.set(item[field], posts);
    }
    return new Map([...groups].map(([name, posts]) => [name, median([...posts.values()].map(item => item.impressions))])
      .filter(([, stat]) => stat));
  }

  function analyze(feed) {
    if (analysis?.feed === feed) return analysis;
    const items = Array.isArray(feed?.items) ? feed.items : [];
    const lists = new Map();
    for (const item of items) {
      const posts = lists.get(keyOf(item)) ?? [];
      posts.push(item);
      lists.set(keyOf(item), posts);
    }
    const unique = [...lists.values()].map(best);
    analysis = {
      feed, items, lists, unique,
      categories: medians(items, 'category'), periods: medians(items, 'period'),
      rateReady: unique.some(item => viewRate(item, feed)), followersReady: unique.some(followerRatio),
    };
    return analysis;
  }

  function durationText(hours) {
    if (hours < 1) return Math.max(1, Math.round(hours * 60)) + '分';
    return hours < 48 ? Math.round(hours) + '時間' : Math.round(hours / 24) + '日';
  }

  function listNames(items) {
    return [...new Set(items.map(item => [item.category, item.period].filter(Boolean).join(' ')).filter(Boolean))].join('・');
  }

  function categoryRatio(item) {
    const stat = ctx.info.categories.get(item.category);
    return !ctx.stale.has(item) && item.impressions > 0 && stat?.count >= 3 ? item.impressions / stat.value : 0;
  }

  // Research: list, cards and controls --------------------------------------

  function matches(item, filters) {
    const query = plain(filters?.keyword).toLowerCase();
    return (!filters?.category || filters.category === item.category) && (!filters?.period || filters.period === item.period)
      && [item.summaryJa, item.originalText, item.handle, item.category].some(value => String(value || '').toLowerCase().includes(query));
  }

  function researchItems(items, filters) {
    if (!api || !Array.isArray(items)) return items;
    const feed = api.researchFeed;
    // A previous "saved only" or "unused only" selection can hide a newly imported feed.
    if (ctx && ctx.feed !== feed) Object.assign(view, { saved: false, unused: false });
    const info = analyze(feed);
    const saved = loadSaved();
    const used = usedKeys();
    const stale = new Set();
    let list = items;
    if (view.saved) {
      for (const { key, item } of saved.values()) {
        if (!info.lists.has(key) && matches(item, filters)) stale.add(item);
      }
      list = [...list.filter(item => saved.has(keyOf(item))), ...stale].sort((a, b) => b.impressions - a.impressions);
    }
    if (view.unused) list = list.filter(item => !used.has(keyOf(item)));
    if (view.dedup || view.saved) {
      const seen = new Set();
      list = list.filter(item => {
        if (seen.has(keyOf(item))) return false;
        seen.add(keyOf(item));
        return true;
      });
    }
    const staleItems = [...stale];
    const rateReady = info.rateReady || staleItems.some(item => viewRate(item, null));
    const followersReady = info.followersReady || staleItems.some(followerRatio);
    if ((view.sort === 'rate' && !rateReady) || (view.sort === 'followers' && !followersReady)) view.sort = 'views';
    let firstMissing = null;
    if (view.sort !== 'views') {
      const metric = view.sort === 'rate' ? item => viewRate(item, stale.has(item) ? null : feed)?.value : followerRatio;
      const scored = list.map((item, index) => ({ item, index, value: metric(item) ?? null }));
      scored.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.index - b.index);
      list = scored.map(({ item }) => item);
      firstMissing = scored.find(({ value }) => value === null)?.item ?? null;
    }
    ctx = { feed, info, used, stale, firstMissing, rateReady, followersReady };
    updateResearchControls();
    updateInsights();
    return list;
  }

  function cardFacts(item, key) {
    const facts = [];
    const ratio = categoryRatio(item);
    if (ratio) facts.push('「' + item.category + '」の中央値の' + ratioText(ratio) + '倍');
    const rate = viewRate(item, ctx.stale.has(item) ? null : ctx.feed);
    if (rate) facts.push('1時間あたり約' + count(rate.value) + '（投稿から取得まで' + durationText(rate.hours) + '）');
    const followers = followerRatio(item);
    if (followers) facts.push('フォロワー数の' + ratioText(followers) + '倍の閲覧');
    const lists = ctx.info.lists.get(key);
    if (lists?.length > 1) facts.push(lists.length + 'つの一覧に掲載（' + listNames(lists) + '）');
    return facts;
  }

  function setSaved(toggle, saved) {
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3.5h12v17l-6-4.5-6 4.5v-17Z"/></svg>';
    toggle.append(el('span', '', saved ? '保存済み' : '保存'));
    toggle.setAttribute('aria-pressed', String(saved));
  }

  function toggleSaved(item, key) {
    const saved = loadSaved();
    const previous = saved.get(key);
    if (previous) {
      saved.delete(key);
    } else {
      if (saved.size >= MAX_SAVED) {
        api.showToast('保存できるのは' + MAX_SAVED + '件までです。いらないものを外してください');
        return;
      }
      const kept = snapshot(item, ctx?.stale.has(item) ? null : api.researchFeed);
      if (!kept) return;
      saved.set(key, { key, savedAt: Date.now(), item: kept });
    }
    try {
      storeSaved(saved);
    } catch {
      if (previous) saved.set(key, previous);
      else saved.delete(key);
      api.showToast('この端末に保存できませんでした');
      return;
    }
    if (view.saved && previous && research?.root.isConnected) return research.refresh();
    for (const card of research?.root.querySelectorAll('.research-card') || []) {
      const toggle = card.dataset.plKey === key && card.querySelector('[data-pl-save]');
      if (toggle) setSaved(toggle, !previous);
    }
    updateResearchControls();
    updateInsights();
  }

  function decorateResearchCard(card, item) {
    if (!api || !ctx || !card || !item) return;
    const key = keyOf(item);
    card.dataset.plKey = key;
    const meta = card.querySelector('.research-meta');
    const views = card.querySelector('.research-impressions');
    // A missing count is shown as missing, not as zero views.
    if (views && !(item.impressions > 0)) views.textContent = '閲覧数なし';
    if (meta && ctx.used.has(key)) meta.insertBefore(el('span', 'research-chip pl-chip-used', '使用済み'), views);
    if (meta && ctx.stale.has(item)) meta.insertBefore(el('span', 'research-chip', '以前のデータ'), views);
    const facts = cardFacts(item, key);
    if (facts.length) card.querySelector('.research-summary')?.after(el('p', 'pl-facts', facts.join(' · ')));
    const toggle = button('', 'pl-save');
    toggle.dataset.plSave = '';
    setSaved(toggle, loadSaved().has(key));
    toggle.addEventListener('click', () => toggleSaved(item, key));
    card.querySelector('.research-actions')?.append(toggle);
    card.append(anglesFor(item, key));
    if (item === ctx.firstMissing) {
      card.prepend(el('p', 'pl-divider', view.sort === 'rate'
        ? 'ここから下は、投稿や取得の時刻が分からないため閲覧数の多い順です'
        : 'ここから下は、フォロワー数が分からないため閲覧数の多い順です'));
    }
  }

  function updateResearchControls() {
    if (!research?.root.isConnected || !ctx) return;
    for (const option of research.sorts.querySelectorAll('[data-pl-sort]')) {
      const name = option.dataset.plSort;
      const ready = name === 'views' || (name === 'rate' ? ctx.rateReady : ctx.followersReady);
      option.setAttribute('aria-pressed', String(view.sort === name));
      option.setAttribute('aria-disabled', String(!ready));
    }
    for (const toggle of research.filters.querySelectorAll('[data-pl-view]')) {
      toggle.setAttribute('aria-pressed', String(view[toggle.dataset.plView]));
    }
    const saved = loadSaved();
    const unused = [...saved.keys()].filter(key => !ctx.used.has(key)).length;
    const parts = ['保存 ' + saved.size + '件（未使用 ' + unused + '件）'];
    if (view.saved && !saved.size) parts.push('カードの「保存」を押すと、ここに集まります');
    if (view.sort === 'rate') parts.push('1時間あたり＝取得時点の閲覧数 ÷ 投稿から取得までの時間');
    if (view.sort === 'followers') parts.push('フォロワー比＝閲覧数 ÷ フォロワー数');
    research.status.textContent = parts.join(' · ');
  }

  // Research: fresh angles --------------------------------------------------

  // Prompts only: the writer fills in every fact from their own experience.
  const baseAngles = [
    { title: '自分の体験とつなげる', hint: '近い場面で、あなたが実際に見たこと・やったことを書く',
      guide: ['［近い場面で、自分が実際に見たこと・やったこと］', '［そのとき感じたこと・考えたこと］', '［元の話と比べて、同じところ・違うところ］'] },
    { title: '別の立場から見る', hint: 'この話が当てはまらない場面や、引っかかる点を挙げる',
      guide: ['［この話が当てはまらない場面］', '［引っかかる点と、その理由］', '［自分ならどう考えるか］'] },
    { title: '明日できる行動にする', hint: '読んだ人がすぐ試せる小さな行動を1つ提案する',
      guide: ['［この話の大事なところを、自分の言葉で一言］', '［読んだ人が明日ためせる小さな行動］', '［自分がためした結果、またはためしたいこと］'] },
  ];

  function anglesOf(item, key) {
    const angles = [];
    const ratio = categoryRatio(item);
    if (ratio >= 1.5) {
      angles.push({ title: '反応が大きい理由を考える',
        hint: '「' + item.category + '」の中央値の' + ratioText(ratio) + '倍見られています。なぜ多くの人が反応したのか、自分の考えを書く',
        guide: ['［多くの人が反応した理由だと自分が考えること］', '［自分ならどう受け止めたか］', '［そこから自分が学べること］'] });
    }
    const names = [...new Set((ctx.info.lists.get(key) || []).map(entry => entry.category).filter(Boolean))];
    if (names.length > 1) {
      angles.push({ title: '分野をまたいで考える',
        hint: '「' + names.join('」「') + '」の一覧に入っています。両方に関わる立場から言えることを書く',
        guide: [...names.slice(0, 2).map(name => '［「' + name + '」の目線で見た、この話の意味］'), '［両方を知る自分だから言えること］'] });
    }
    return [...angles, ...baseAngles].slice(0, 3);
  }

  function angleDraft(item, angle) {
    const summary = plain(item.summaryJa);
    const intro = summary && summary !== plain(item.originalText) ? ['「' + summary + '」'] : [];
    let draft = [...intro, ...angle.guide].join('\n\n');
    const rules = api.state.rules;
    const words = rules?.ngWords?.enabled ? rules.ngWords.words.filter(word => typeof word === 'string' && word.trim()) : [];
    // Removing one word can join adjacent text into another blocked word.
    let previous;
    do {
      previous = draft;
      for (const word of words) draft = draft.replaceAll(word, '');
    } while (previous !== draft);
    return draft.trim();
  }

  function anglesFor(item, key) {
    const details = el('details', 'pl-angles');
    details.append(el('summary', '', '切り口のヒント'));
    details.addEventListener('toggle', () => {
      if (!details.open || details.querySelector('ul') || !ctx) return;
      const list = el('ul');
      for (const angle of anglesOf(item, key)) {
        const row = el('li');
        const write = button('この切り口で書く', 'research-secondary');
        write.addEventListener('click', () => {
          if (!idle()) return;
          const text = angleDraft(item, angle);
          if (!text) return api.showToast('投稿ルールに合う下書きを作れませんでした');
          api.openComposer(api.researchPost(item, text), false, { notice: '' });
        });
        row.append(el('strong', '', angle.title), el('p', '', angle.hint), write);
        list.append(row);
      }
      details.append(list);
    });
    return details;
  }

  // Research: insights ------------------------------------------------------

  function shorten(text, max) {
    const chars = Array.from(plain(text));
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }

  function insight(title, lines, actions = []) {
    const section = el('section', 'pl-insight');
    section.append(el('h3', '', title), ...lines.map(line => typeof line === 'string' ? el('p', '', line) : line));
    if (actions.length) {
      const row = el('div', 'pl-insight-actions');
      row.append(...actions);
      section.append(row);
    }
    return section;
  }

  function sources(rows) {
    const list = el('ol', 'pl-sources');
    for (const { item, note } of rows) {
      const row = el('li');
      row.append(el('span', '', shorten(item.summaryJa, 48)));
      if (note) row.append(el('small', '', note));
      const url = safeURL(item.url);
      if (url) {
        const link = el('a', 'research-link', '元の投稿を見る');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        row.append(link);
      }
      list.append(row);
    }
    return list;
  }

  function act(label, run) {
    const node = button(label, 'research-secondary');
    node.addEventListener('click', run);
    return node;
  }

  function setView(changes) {
    Object.assign(view, changes);
    research?.refresh();
  }

  function pick(groupId, value) {
    const option = [...(research?.root.querySelector('#' + groupId)?.children || [])]
      .find(node => node.textContent === value);
    option?.click();
  }

  function searchFor(text) {
    const input = research?.root.querySelector('#research-search');
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function compare(title, groups, groupId) {
    const ranked = [...groups].filter(([, stat]) => stat.count >= 3).sort((a, b) => b[1].value - a[1].value);
    if (ranked.length < 2) return null;
    const [[top, high], [low, small]] = [ranked[0], ranked[ranked.length - 1]];
    const rows = el('ul', 'pl-stats');
    for (const [name, stat] of ranked) rows.append(el('li', '', name + '：中央値 ' + count(stat.value) + '（' + stat.count + '件）'));
    const ratio = high.value / small.value;
    const lead = ratio < 1.15
      ? '閲覧数の中央値（真ん中の値）は「' + top + '」と「' + low + '」でほぼ同じです（差は約' + Math.round((ratio - 1) * 100) + '%）。'
      : '閲覧数の中央値（真ん中の値）は「' + top + '」が最も大きく、「' + low + '」の' + ratioText(ratio) + '倍です。';
    return insight(title, [lead, rows], [act('「' + top + '」だけを見る', () => pick(groupId, top))]);
  }

  function buildInsights(saved) {
    const { info, feed } = ctx;
    if (!info.items.length) return [];
    const sections = [];
    const observed = Math.max(...info.items.map(item => observedTime(item, feed)).filter(Number.isFinite));
    const facts = [info.items.length + '件' + (info.unique.length < info.items.length
      ? '（同じ投稿の重なりを除くと' + info.unique.length + '件）' : '') + 'から計算しています。'];
    if (Number.isFinite(observed)) {
      const days = Math.floor((Date.now() - observed) / DAY);
      facts.push('閲覧数は' + researchTime.format(observed) + '時点の値です（'
        + (days <= 0 ? '今日' : days === 1 ? '昨日' : days + '日前') + '）。今の数字とは違うことがあります。');
    } else {
      facts.push('閲覧数をいつ取得したかは、データに書かれていません。');
    }
    if (!info.followersReady) facts.push('フォロワー数はデータにないため、フォロワー比は計算していません。');
    sections.push(insight('数字の時点', facts));
    for (const section of [compare('カテゴリーで比べる', info.categories, 'research-categories'),
      compare('期間で比べる', info.periods, 'research-periods')]) {
      if (section) sections.push(section);
    }
    const rated = info.unique.map(item => ({ item, rate: viewRate(item, feed) })).filter(({ rate }) => rate)
      .sort((a, b) => b.rate.value - a.rate.value);
    if (rated.length) {
      sections.push(insight('伸びが速い投稿', [
        '取得時点までの「1時間あたりの閲覧数」が多い順です'
          + (rated.some(({ rate }) => rate.from === 'id') ? '（投稿の時刻は、Xの投稿URLに含まれる番号から計算）' : '') + '。',
        sources(rated.slice(0, 3).map(({ item, rate }) => ({ item, note: '1時間あたり約' + count(rate.value) }))),
      ], view.sort === 'rate' ? [] : [act('1時間あたりで並べる', () => setView({ sort: 'rate' }))]));
    }
    const ratios = info.unique.map(item => ({ item, ratio: followerRatio(item) })).filter(({ ratio }) => ratio)
      .sort((a, b) => b.ratio - a.ratio);
    if (ratios.length) {
      sections.push(insight('フォロワー数の割に見られている投稿', ['閲覧数 ÷ フォロワー数 が大きい順です。',
        sources(ratios.slice(0, 3).map(({ item, ratio }) => ({ item, note: 'フォロワー数の' + ratioText(ratio) + '倍' })))],
      view.sort === 'followers' ? [] : [act('フォロワー比で並べる', () => setView({ sort: 'followers' }))]));
    }
    const repeated = [...info.lists.values()].filter(items => items.length > 1)
      .sort((a, b) => b.length - a.length || best(b).impressions - best(a).impressions);
    if (repeated.length) {
      sections.push(insight('複数の一覧に入っている投稿', [repeated.length + '件の投稿が、いくつかのカテゴリー・期間の一覧に重ねて入っています。',
        sources(repeated.slice(0, 3).map(items => ({ item: best(items), note: listNames(items) })))],
      view.dedup ? [] : [act('重複をまとめて表示', () => setView({ dedup: true }))]));
    }
    const handles = new Map();
    for (const item of info.unique) if (item.handle) handles.set(item.handle, (handles.get(item.handle) || 0) + 1);
    const frequent = [...handles].filter(([, total]) => total > 1).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (frequent.length) {
      sections.push(insight('何度も出てくるアカウント', [frequent.map(([handle, total]) => handle + '（' + total + '件）').join('、')
        + '。同じ人の投稿を続けて読むと、話の流れをつかみやすくなります。'],
      frequent.map(([handle]) => act(handle + 'で探す', () => searchFor(handle)))));
    }
    const unusedSaved = [...saved.keys()].filter(key => !ctx.used.has(key)).length;
    const usedHere = [...info.lists.keys()].filter(key => ctx.used.has(key)).length;
    sections.push(insight('あなたの使い方', [
      'このデータから作った候補・投稿：' + usedHere + '件',
      '保存：' + saved.size + '件（まだ使っていないもの ' + unusedSaved + '件）'
        + (saved.size ? '' : '。カードの「保存」で、気になるネタを取っておけます'),
    ], unusedSaved ? [act('保存済みの未使用を見る', () => setView({ saved: true, unused: true }))] : []));
    sections.push(insight('新しい切り口のヒント', [
      '上位のネタは、すでに多くの人が読んでいます。要約をなぞるより、自分の体験・別の立場からの見方・明日できる行動のどれかを足すと、あなたの投稿になります。',
      '各カードの「切り口のヒント」から、その形の下書きを始められます。',
    ]));
    return sections;
  }

  function updateInsights() {
    const box = research?.insights;
    if (!box?.isConnected || !ctx) return;
    const saved = loadSaved();
    const signature = [saved.size, [...saved.keys()].filter(key => !ctx.used.has(key)).length,
      ctx.used.size, view.sort, view.dedup].join('|');
    if (research.feed === ctx.feed && research.signature === signature) return;
    research.feed = ctx.feed;
    research.signature = signature;
    const hadFocus = box.contains(document.activeElement);
    const sections = buildInsights(saved);
    box.hidden = !sections.length;
    const summary = el('summary', '', 'このデータから分かること');
    box.replaceChildren(summary, ...sections);
    if (hadFocus) summary.focus();
  }

  function mountResearch(root, refresh) {
    const countLine = root?.querySelector('#research-count');
    const results = root?.querySelector('#research-results');
    if (!api || !countLine || !results) return;
    const filters = el('div', 'research-filters pl-research-row');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', '保存と重複で絞り込む');
    for (const [name, label] of [['saved', '保存済み'], ['unused', '未使用'], ['dedup', '重複をまとめる']]) {
      const toggle = button(label);
      toggle.dataset.plView = name;
      toggle.setAttribute('aria-pressed', String(view[name]));
      filters.append(toggle);
    }
    const sorts = el('div', 'research-filters pl-research-row');
    sorts.setAttribute('role', 'group');
    sorts.setAttribute('aria-label', '並び順');
    sorts.append(el('span', 'pl-row-label', '並び順'));
    for (const [name, label] of [['views', '閲覧数'], ['rate', '1時間あたり'], ['followers', 'フォロワー比']]) {
      const option = button(label);
      option.dataset.plSort = name;
      sorts.append(option);
    }
    const status = el('p', 'pl-note pl-research-status');
    const insights = el('details', 'pl-insights');
    insights.hidden = true;
    countLine.before(filters, sorts);
    countLine.after(status);
    results.before(insights);
    research = { root, refresh, filters, sorts, status, insights, feed: null, signature: '' };
    filters.addEventListener('click', event => {
      const toggle = event.target.closest('[data-pl-view]');
      if (toggle) setView({ [toggle.dataset.plView]: !view[toggle.dataset.plView] });
    });
    sorts.addEventListener('click', event => {
      const option = event.target.closest('[data-pl-sort]');
      if (!option) return;
      if (option.getAttribute('aria-disabled') === 'true') {
        api.showToast(option.dataset.plSort === 'rate'
          ? '投稿と取得の時刻が分かるデータがないため使えません'
          : 'フォロワー数が入ったデータを取り込むと使えます');
        return;
      }
      setView({ sort: option.dataset.plSort });
    });
  }

  window.YPlanner = Object.freeze({
    connect(bridge) { api = bridge; },
    afterRender, renderScheduled, prepareDraft, draftSaved,
    researchMeta, researchItems, decorateResearchCard, mountResearch,
  });
})();
