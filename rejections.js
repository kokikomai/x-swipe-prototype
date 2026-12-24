'use strict';
// ボツの判断は app.js、記録の寿命と復元は vault.js が管理する。
// ここでは理由を入力する。外部へは送信せず、items() は呼ばれるたびに有効な理由だけを返す。
(() => {
  const store = window.__xswipeVault?.rejections;
  const toast = document.getElementById('toast');
  if (!store || !toast || window.YRejections) return;

  const labels = { timing: '時期が遅い', genre: 'ジャンルが違う', other: 'メモのみ' };
  const ownerLabel = owner => owner === 'y-local' ? 'Yの採用記録' : owner ? '@' + owner : '履歴未選択';
  // Compare the entire topic locally. Two long posts can start with the same words.
  const topicOf = post => (post.origin?.summaryJa?.trim() || post.body?.trim()
    || post.text.trim() || post.origin?.body?.trim() || '').replace(/\s+/g, ' ');
  function rows() {
    return store.decisions().sort((a, b) => b.at - a.at).map(({ post, decision, list }) => ({
      ...decision, id: post.id, topic: topicOf(post),
      type: list === 'candidates' ? '候補' : post.kind === 'quote' ? '引用' : '返信',
    }));
  }
  function items() {
    return rows().filter(row => row.kind).map(({ id, kind, note, topic }) => ({ id, kind, note, topic }));
  }
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, run, cls = '') {
    const node = el('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }
  const preview = row => {
    const chars = Array.from(row.topic || '本文なし');
    return row.type + ' · ' + chars.slice(0, 90).join('') + (chars.length > 90 ? '…' : '');
  };
  const dock = el('div', 'yr-dock');
  const panel = el('section', 'yr-panel');
  panel.setAttribute('aria-label', 'ボツの理由');
  panel.hidden = true;
  toast.before(dock);
  dock.append(toast, panel);
  let active = null;
  let pending = null;
  let timer;
  // iOS等でキーボードが画面下に重なる間だけ、入力欄をその上に移す。
  function fitKeyboard() {
    if (!active) return;
    const view = window.visualViewport;
    const raised = view && Math.abs(view.scale - 1) < 0.01 && innerHeight - view.height > 120;
    if (raised) {
      dock.style.setProperty('--yr-bottom', Math.max(0, innerHeight - view.height - view.offsetTop) + 'px');
      dock.style.setProperty('--yr-height', view.height + 'px');
    } else {
      dock.style.removeProperty('--yr-bottom');
      dock.style.removeProperty('--yr-height');
    }
  }
  window.visualViewport?.addEventListener('resize', fitKeyboard);
  window.visualViewport?.addEventListener('scroll', fitKeyboard);
  const same = (a, b) => a.id === b.id && a.token === b.token && a.owner === b.owner;
  function close() {
    clearTimeout(timer);
    panel.hidden = true;
    panel.replaceChildren();
    dock.classList.remove('yr-open');
    active = null;
    const next = pending;
    pending = null;
    if (next) offer(next.id, next.token);
  }
  function dismiss(id) {
    if (pending?.id === id) pending = null;
    if (active?.row.id === id) close();
    mount();
    window.dispatchEvent(new Event('yrejectionschange'));
  }
  function offer(id, token) {
    const row = rows().find(item => item.id === id && item.token === token);
    if (row) openPanel(row, false);
  }

  function openPanel(row, editing) {
    if (active && active.dirty) {
      if (same(active.row, row)) {
        panel.querySelector('input').focus();
        return;
      }
      // 入力中のメモは元の投稿に固定。後続の投稿には何も転記しない。
      if (!editing) pending = row;
      active.message.textContent = editing ? '先にこのメモを保存するか、閉じてください。'
        : '入力中のメモは上の案に残ります。最新のボツはこの後に表示します。';
      return;
    }
    clearTimeout(timer);
    const heading = el('div', 'yr-head');
    const title = el('strong', '', editing ? 'ボツの理由を編集' : 'ボツの理由は？（任意）');
    const context = el('p', 'yr-context', ownerLabel(row.owner) + ' · ' + preview(row));
    context.title = context.textContent;
    const options = el('div', 'yr-actions');
    const field = el('div', 'yr-actions');
    const note = el('input');
    note.type = 'text';
    note.maxLength = 140;
    note.placeholder = 'メモだけでもOK（140字まで）';
    note.setAttribute('aria-label', 'ボツの理由のメモ');
    note.autocomplete = 'off';
    note.value = row.note;
    const message = el('p', 'yr-guide', '理由を押すとすぐ保存。理由なしなら学習しません。学習 → 分析で30日間変更できます。');
    message.setAttribute('role', 'status');
    const session = { row, message, dirty: editing };
    active = session;
    function save(kind) {
      if (active !== session) return;
      const text = kind ? note.value.trim() : '';
      if (kind === 'other' && !text) return;
      if (!store.updateDecision(row, kind, text)) {
        session.dirty = true;
        clearTimeout(timer);
        message.textContent = '保存できませんでした。対象の変更や端末の空き容量を確認してください。';
        return;
      }
      const result = '理由を保存しました';
      close();
      mount();
      // 既存の5秒の取り消しと画像の保持には手を触れない。
      if (!toast.hidden && !pending && !active && !editing) {
        const notice = toast.querySelector('#notice');
        if (notice.textContent === 'ボツにしました') notice.textContent = 'ボツにしました。' + result;
      } else if (toast.hidden && !active) window.showToast?.(result);
      window.dispatchEvent(new Event('yrejectionschange'));
    }
    heading.append(title, button(editing ? 'キャンセル' : 'スキップ', close, 'yr-link'));
    for (const kind of ['timing', 'genre']) {
      const choice = button(labels[kind], () => save(kind), 'yr-chip');
      choice.setAttribute('aria-pressed', String(row.kind === kind));
      options.append(choice);
    }
    if (row.kind === 'timing' || row.kind === 'genre') {
      const only = button('メモのみ', () => save('other'), 'yr-chip');
      only.disabled = !note.value.trim();
      note.addEventListener('input', () => { only.disabled = !note.value.trim(); });
      options.append(only);
    }
    const submit = button('保存', () => save(row.kind || 'other'), 'yr-primary');
    const sync = () => { submit.disabled = (!row.kind || row.kind === 'other') && !note.value.trim(); };
    sync();
    note.addEventListener('input', () => { session.dirty = true; sync(); });
    note.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        submit.click();
      }
    });
    field.append(note, submit);
    panel.replaceChildren(heading, context, options, field, message);
    panel.hidden = false;
    dock.classList.add('yr-open');
    fitKeyboard();
    if (editing) note.focus({ preventScroll: true });
    else timer = setTimeout(() => {
      if (active === session && !session.dirty && !panel.contains(document.activeElement)) close();
    }, 8000);
  }
  panel.addEventListener('focusin', () => clearTimeout(timer));
  panel.addEventListener('pointerdown', () => clearTimeout(timer));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) close();
  });

  // 学習 → 分析。ほかのタブや5つの目的の並びは変えない。
  function mount() {
    const anchor = document.querySelector('#main > .learn');
    if (!anchor) return;
    const old = document.getElementById('yrejections');
    const list = rows();
    const count = list.filter(item => item.kind).length;
    const block = el('details', 'yr-list');
    block.id = 'yrejections';
    block.open = old?.open || false;
    const summary = el('summary', '', 'ボツの理由');
    summary.append(el('span', '', '理由あり ' + count + '件 / 全' + list.length + '件'));
    const guide = el('p', 'yr-guide', ownerLabel(store.ownerNow()) + 'の直近30日分。理由なしの案は学習しません。'
      + '「解除」で理由とメモだけを消せます。案を戻すには「管理」のゴミ箱を開きます。');
    block.append(summary, guide);
    const counts = Object.keys(labels).map(kind => labels[kind] + ' ' + list.filter(item => item.kind === kind).length + '件');
    if (list.length) block.append(el('p', 'yr-counts', counts.join(' · ')));
    if (count) {
      const hints = [];
      if (list.some(row => row.kind === 'timing')) hints.push('古い告知は当時の経験として扱います。');
      if (list.some(row => row.kind === 'genre')) hints.push('同じ話題をおまかせの候補から外します。');
      if (list.some(row => row.note)) hints.push('自由メモは案を作るときに選んだ分だけAIに渡します。');
      block.append(el('p', 'yr-guide', hints.join('')));
    }
    for (const row of list) {
      const item = el('div', 'yr-item');
      item.append(el('p', '', preview(row)), el('strong', '', labels[row.kind] || '理由なし'));
      if (row.note) item.append(el('p', 'yr-note', row.note));
      const actions = el('div', 'yr-actions');
      actions.append(button(row.kind ? '修正' : '理由を追加', () => openPanel(row, true), 'yr-link'));
      if (row.kind) actions.append(button('解除', () => {
        if (!store.updateDecision(row, '', '')) {
          guide.textContent = '解除できませんでした。対象の変更や空き容量を確認してください。';
          return;
        }
        dismiss(row.id);
      }, 'yr-remove'));
      item.append(actions);
      block.append(item);
    }
    if (old) old.replaceWith(block);
    else anchor.before(block);
  }

  function refresh() {
    const list = rows();
    if (pending && !list.some(item => same(item, pending))) pending = null;
    if (active && !list.some(item => same(item, active.row))) close();
    mount();
    window.dispatchEvent(new Event('yrejectionschange'));
  }
  window.addEventListener('yhistorychange', refresh);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === 'xswipe_vault_v1') refresh();
  });

  // history.js は履歴の削除成功後だけ YWriter.forget / reset を呼ぶ。
  const writer = window.YWriter;
  for (const method of ['forget', 'reset']) {
    const original = writer?.[method];
    if (typeof original !== 'function' || Object.isFrozen(writer)) continue;
    writer[method] = function (...args) {
      const owner = method === 'forget' ? String(args[0]).trim().replace(/^@/, '').toLowerCase() : undefined;
      if (!store.forgetDecisions(owner)) window.showToast?.('ボツの理由を削除できませんでした');
      refresh();
      return original.apply(this, args);
    };
  }
  window.YRejections = Object.freeze({ items, mount, offer, dismiss });
  mount();
})();
