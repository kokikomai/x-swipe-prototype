/* v26 次の投稿に生かす（writer.js）
   過去の投稿（YHistory.list）と、Yで直して保存した下書きの「直し方の種類」から方針の候補を出す。
   下書き作成に渡す（lines）のは、本人が自分の言葉で確かめて採用し、いまも根拠が残っている方針の文だけ。自動では採用しない。
   保存はこの端末の localStorage（xswipe_writer_v1）だけで、外への送信はしない。
   投稿や下書きの本文は保存しない。残すのは、採用した方針の文・根拠の投稿ID・直し方の種類（key と短い説明）だけ。 */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var KEY = "xswipe_writer_v1";
  var MAX = { owners: 12, prefs: 20, text: 120, ids: 5, id: 80, edits: 30, keys: 6, key: 40, tip: 100, tips: 24, ideas: 8, samples: 3 };
  var SRC = { idea: "考えから", pattern: "書き方から", edit: "直し方から", manual: "自分で追加" };
  var WHY = {
    gone: "根拠の投稿が一覧にありません（除外または削除）",
    lost: "最新の数字では、この傾向が見られません",
    flip: "最新の数字では、傾向が逆になりました",
    unknown: "いまは数字を確かめられません"
  };
  var MSG = {
    save: "この端末に保存できませんでした（空き容量の不足や、保存が許可されていない可能性があります）。変更は反映していません。",
    wipe: "この端末の記録を消せませんでした。保存が許可されていない可能性があります。",
    blocked: "この端末では保存が許可されていないため、方針を記録できません。",
    broken: "保存データを読み込めなかったため、上書きしないよう変更を止めています。",
    newer: "新しい版のYで保存されたデータのため、ここでは変更できません。",
    full: "記録できるアカウント数の上限です。使っていないアカウントの記録を消してください。",
    max: "方針は" + MAX.prefs + "件までです。使わない方針を削除してから追加してください。",
    analyze: "過去の投稿を分析できませんでした。ページを読み込み直してください。"
  };
  var state = blank(), mode = "ok", memo = { sig: null, ctx: null }, note = { text: "", error: false, undo: null };

  /* ---------- 小さな道具 ---------- */
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function num(v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  function len(s) { return Array.from(s).length; }
  function clean(v, max) {
    var s = typeof v === "string" ? v : typeof v === "number" && isFinite(v) ? String(v) : "";
    s = s.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
    return s.length > max ? Array.from(s).slice(0, max).join("").trim() : s;
  }
  function norm(o) { return clean(o, 64).replace(/^@+/, "").toLowerCase(); }
  function who(o) { return o === "y-local" ? "Yで採用した投稿" : /^\d+$/.test(o) ? "ID " + o : "@" + o; }
  function hash(s) { for (var h = 2166136261, i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function short(s) { var a = Array.from(s); return a.length > 18 ? a.slice(0, 18).join("") + "…" : s; }
  function idList(a, max) {
    var out = [];
    (Array.isArray(a) ? a : []).forEach(function (x) {
      x = typeof x === "number" && isFinite(x) ? String(x) : x;
      if (typeof x === "string" && x && x.length <= MAX.id && out.indexOf(x) < 0 && out.length < max) out.push(x);
    });
    return out;
  }
  function keyList(a) {
    var out = [];
    (Array.isArray(a) ? a : []).forEach(function (k) { k = clean(k, MAX.key); if (k && out.indexOf(k) < 0 && out.length < MAX.keys) out.push(k); });
    return out;
  }
  function tipOf(b, k) { for (var i = 0; i < b.tips.length; i++) if (b.tips[i][0] === k) return b.tips[i][1]; return ""; }
  function newId(b) { var id; do id = "w" + (++b.n).toString(36); while (find(b.prefs, id)); return id; }

  /* ---------- 保存（端末内だけ。読めない・書けないときは上書きせず、画面に出す） ----------
     { v:1, n, owners: { "o_<アカウント>": { u, n, off, prefs:[{id,text,src,ref,ids,win,on}], edits:[{p,k,t}], tips:[[key,tip]] } } }
     アカウントのキーには必ず "o_" を付け、__proto__ などの特別な名前と重ならないようにする。 */
  function blank() { return { v: 1, n: 0, owners: {} }; }
  function cleanBucket(b) {
    b = b && typeof b === "object" ? b : {};
    var out = { u: num(b.u), n: num(b.n), off: b.off === true, prefs: [], edits: [], tips: [] };
    (Array.isArray(b.prefs) ? b.prefs : []).forEach(function (p) {
      if (!p || typeof p !== "object" || out.prefs.length >= MAX.prefs) return;
      var text = clean(p.text, MAX.text), src = typeof p.src === "string" && own(SRC, p.src) ? p.src : "";
      if (!text || !src) return;
      var id = typeof p.id === "string" && /^w[0-9a-z]{1,10}$/.test(p.id) && !find(out.prefs, p.id) ? p.id : newId(out);
      out.prefs.push({ id: id, text: text, src: src, ref: src === "manual" ? "" : clean(p.ref, 80), ids: src === "idea" ? idList(p.ids, MAX.ids) : [], win: p.win === 1 || p.win === 0 ? p.win : -1, on: p.on !== false });
    });
    (Array.isArray(b.edits) ? b.edits : []).forEach(function (r) {
      var p = r && typeof r.p === "string" ? r.p.slice(0, MAX.id) : "", k = r ? keyList(r.k) : [];
      if (p && k.length && out.edits.length < MAX.edits && !out.edits.some(function (e) { return e.p === p; })) out.edits.push({ p: p, k: k, t: num(r.t) });
    });
    (Array.isArray(b.tips) ? b.tips : []).forEach(function (t) {
      var k = Array.isArray(t) ? clean(t[0], MAX.key) : "", tip = Array.isArray(t) ? clean(t[1], MAX.tip) : "";
      if (k && tip && out.tips.length < MAX.tips && !tipOf(out, k)) out.tips.push([k, tip]);
    });
    return out;
  }
  function load() {
    var raw, data;
    state = blank(); mode = "ok"; memo.sig = null;
    try { raw = G.localStorage.getItem(KEY); } catch (e) { mode = "blocked"; return; }
    if (raw == null) return;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    if (!data || typeof data !== "object" || Array.isArray(data)) { mode = "broken"; return; }
    if (data.v !== 1) { mode = typeof data.v === "number" && data.v > 1 ? "newer" : "broken"; return; }
    var list = data.owners && typeof data.owners === "object" ? data.owners : {};
    state.n = num(data.n);
    Object.keys(list).forEach(function (k) {
      var o = k.slice(2);
      if (k.slice(0, 2) === "o_" && o && norm(o) === o && Object.keys(state.owners).length < MAX.owners) state.owners[k] = cleanBucket(list[k]);
    });
  }
  /* 変更は写しに対して行い、保存できたときだけ反映する（失敗しても元のデータは失わない） */
  function commit(fn) {
    if (mode !== "ok") { warn(MSG[mode]); return false; }
    var next = clone(state);
    if (fn(next) === false) return false;
    try { G.localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { warn(MSG.save); return false; }
    state = next;
    return true;
  }
  function bucket(s, owner, create) {
    var k = "o_" + owner, b = owner && own(s.owners, k) ? s.owners[k] : null;
    if (!create || !owner) return b;
    if (!b) {
      var keys = Object.keys(s.owners), old;
      if (keys.length >= MAX.owners) {
        old = keys.filter(function (x) { return !s.owners[x].prefs.length && !s.owners[x].off; })
          .sort(function (x, y) { return s.owners[x].u - s.owners[y].u; })[0];
        if (!old) return null;
        delete s.owners[old];
      }
      b = s.owners[k] = { u: 0, n: 0, off: false, prefs: [], edits: [], tips: [] };
    }
    b.u = ++s.n;
    return b;
  }
  function prune(b) {
    var used = {};
    b.edits.forEach(function (r) { r.k.forEach(function (k) { used["_" + k] = 1; }); });
    b.tips = b.tips.filter(function (t) { return own(used, "_" + t[0]); }).slice(-MAX.tips);
  }

  /* ---------- 過去の投稿の分析（YSignals。投稿と数字が変わるまで結果を使い回す） ---------- */
  function signals() {
    var S = G.YSignals || (typeof globalThis !== "undefined" ? globalThis.YSignals : null);
    return S && (typeof S === "object" || typeof S === "function") ? S : null;
  }
  function context() {
    var H = G.YHistory, owner = "", posts = [];
    try { owner = H && typeof H.owner === "function" ? norm(H.owner()) : ""; } catch (e) { owner = ""; }
    if (owner) {
      try {
        var l = typeof H.list === "function" ? H.list() : null;
        if (Array.isArray(l)) posts = l.filter(function (p) { return p && typeof p === "object" && ((typeof p.id === "string" && p.id) || typeof p.id === "number"); });
      } catch (e) { posts = []; }
    }
    var sig = owner + "\u0001" + posts.map(function (p) {
      return [p.id, p.impressions, p.likes, p.reposts, p.replies, p.createdAt, typeof p.text === "string" ? p.text.length : 0].join("\u0002");
    }).join("\u0003");
    if (memo.ctx && memo.sig === sig) return memo.ctx;
    var ctx = { owner: owner, posts: posts, byId: new Map(), ideas: [], patterns: [], pat: new Map(), measured: 0, ok: false };
    posts.forEach(function (p) { var id = String(p.id); if (!ctx.byId.has(id)) ctx.byId.set(id, p); });
    var S = signals();
    if (posts.length && S && typeof S.analyze === "function") {
      try { read(ctx, S.analyze(posts)); ctx.ok = true; } catch (e) { ctx.ideas = []; ctx.patterns = []; ctx.pat = new Map(); ctx.measured = 0; }
    }
    memo = { sig: sig, ctx: ctx };
    return ctx;
  }
  function read(ctx, r) {
    var has = function (id) { return ctx.byId.has(id); };
    r = r && typeof r === "object" ? r : {};
    ctx.measured = num(r.measured);
    (Array.isArray(r.ideas) ? r.ideas : []).forEach(function (i) {
      if (!i || typeof i !== "object" || ctx.ideas.length >= MAX.ideas) return;
      var text = clean(i.text, 280), list = idList(i.ids, 50).filter(has).slice(0, MAX.ids), ref = "i" + hash(text);
      if (text && list.length && !ctx.ideas.some(function (x) { return x.ref === ref; })) ctx.ideas.push({ ref: ref, text: text, ids: list, reason: clean(i.reason, 160) });
    });
    (Array.isArray(r.patterns) ? r.patterns : []).forEach(function (p) {
      if (!p || typeof p !== "object") return;
      var key = clean(p.key, 60), a = p.withMedian, b = p.withoutMedian, yes = num(p.yes), no = num(p.no), tip = clean(p.tip, MAX.text);
      if (!key || ctx.pat.has(key) || typeof a !== "number" || typeof b !== "number" || !isFinite(a) || !isFinite(b) || !yes || !no || !tip) return;
      var o = { ref: "p" + key, key: key, label: clean(p.label, 60) || key, tip: tip, metric: clean(p.metric, 30) || "反応", yes: yes, no: no, a: a, b: b, win: a > b ? 1 : a < b ? 0 : -1, ids: idList(p.ids, 50).filter(has).slice(0, MAX.samples) };
      ctx.patterns.push(o);
      ctx.pat.set(key, o);
    });
  }
  /* 履歴から来た方針は、根拠（投稿・最新の傾向）が残っているときだけ使う。理由を返す（"" = 使える） */
  function why(p, ctx) {
    if (p.src === "idea") return ctx.byId.has(p.ids[0]) ? "" : "gone";
    if (p.src !== "pattern") return "";
    if (!ctx.ok) return "unknown";
    var cur = ctx.pat.get(p.ref.slice(1));
    return !cur ? "lost" : cur.win !== p.win ? "flip" : "";
  }
  /* 直したところ: 下書き（投稿ID）ごとに重複なしで数える */
  function learned(b) {
    var map = new Map();
    (b ? b.edits : []).forEach(function (r) {
      r.k.forEach(function (k) { var o = map.get(k) || { key: k, ref: "e" + k, n: 0, t: 0, tip: "" }; o.n++; o.t = Math.max(o.t, r.t); map.set(k, o); });
    });
    return Array.from(map.values()).filter(function (o) { return (o.tip = tipOf(b, o.key)); }).sort(function (x, y) { return y.n - x.n || y.t - x.t; });
  }

  /* ---------- 外から呼ぶ API ---------- */
  function lines() {
    try {
      var ctx = context(), b = ctx.posts.length ? bucket(state, ctx.owner, false) : null;
      return b && !b.off ? b.prefs.filter(function (p) { return p.on && !why(p, ctx); }).map(function (p) { return p.text; }) : [];
    } catch (e) { return []; }
  }
  function record(owner, postId, beforeText, afterText) {
    owner = norm(owner);
    var ctx; try { ctx = context(); } catch (e) { return false; }
    if (owner !== ctx.owner || ctx.posts.length === 0) return false;
    var id = typeof postId === "string" || typeof postId === "number" ? String(postId).slice(0, MAX.id) : "";
    var before = typeof beforeText === "string" ? beforeText : "", after = typeof afterText === "string" ? afterText : "";
    var cur = bucket(state, owner, false), S = signals(), found = [], keys = [], tips = [];
    if (!owner || !id || before.trim() === after.trim() || (cur && cur.off)) return false;
    try { found = S && typeof S.edits === "function" ? S.edits(before, after) : []; } catch (e) { found = []; }
    (Array.isArray(found) ? found : []).forEach(function (x) {
      var k = x && clean(x.key, MAX.key), t = x && clean(x.tip, MAX.tip);
      if (k && t && keys.indexOf(k) < 0 && keys.length < MAX.keys) { keys.push(k); tips.push([k, t]); }
    });
    ui.where = "top";
    var ok = commit(function (s) {
      if (!keys.length && !bucket(s, owner, false)) return false;
      var b = bucket(s, owner, true);
      if (!b) { warn(MSG.full); return false; }
      b.edits = b.edits.filter(function (r) { return r.p !== id; });
      if (keys.length) b.edits.push({ p: id, k: keys, t: ++b.n });
      b.edits = b.edits.slice(-MAX.edits);
      tips.forEach(function (t) { b.tips = b.tips.filter(function (x) { return x[0] !== t[0]; }); b.tips.push(t); });
      prune(b);
    });
    if (ok) refresh();
    return ok && keys.length > 0;
  }
  function forget(owner) {
    owner = norm(owner);
    if (!owner) return false;
    if (mode === "ok" && !bucket(state, owner, false)) return true;
    ui.where = "top";
    var ok = commit(function (s) { delete s.owners["o_" + owner]; });
    if (ok) {
      if (note.undo) say("");
      if (ui.owner === owner) { ui.edit = null; ui.shown = {}; }
      refresh();
    }
    return ok;
  }
  function reset() {
    ui.where = "top";
    try { G.localStorage.removeItem(KEY); } catch (e) { warn(MSG.wipe); return false; }
    state = blank(); mode = "ok"; ui.edit = null; ui.shown = {}; ui.add = "";
    if (note.undo || note.error) say("");
    refresh();
    return true;
  }

  /* ---------- 画面（Learn タブ。#yhistory のすぐ後ろ。文字はすべて textContent で入れる） ---------- */
  var ui = {
    root: null, body: null, sum: null, row: null, msg: null, undo: null, main: null, open: false, owner: null, where: "top",
    groups: { prefs: true, ideas: false, patterns: false, edits: false }, shown: {}, edit: null, add: "", focus: "",
    composing: false, pending: false, timer: 0
  };
  var LEAD = "過去の投稿と、Yで直した下書きから、次の投稿に生かせる方針の候補を出します。下書きづくりに使うのは、自分で確かめて採用した方針だけです。記録はこの端末の中だけに保存し、反応の数字は「自分の過去の投稿」にある最新の値で計算します。";

  function h(tag, attrs, kids) {
    var el = G.document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { var v = attrs[k]; if (v != null && v !== false) el.setAttribute(k, v === true ? "" : String(v)); });
    [].concat(kids == null ? [] : kids).forEach(function (c) {
      if (c != null && c !== false && c !== "") el.appendChild(typeof c === "string" ? G.document.createTextNode(c) : c);
    });
    return el;
  }
  function btn(text, act, arg, cls, more) {
    var a = { type: "button", class: cls || "edit", "data-act": act, "data-arg": arg || "", "data-k": act + ":" + (arg || "") };
    Object.keys(more || {}).forEach(function (k) { a[k] = more[k]; });
    return h("button", a, text);
  }
  function area(ref) { return { i: "ideas", p: "patterns", e: "edits" }[String(ref).charAt(0)] || "prefs"; }
  function say(text, error, undo) { note = { text: text || "", error: !!error, undo: undo || null }; paint(); }
  function warn(text) { say(text, true); }
  function paint() {
    if (!ui.msg) return;
    ui.msg.textContent = note.text;
    ui.msg.className = "yw-status" + (note.error ? " is-error" : "");
    ui.undo.hidden = !note.undo;
  }
  /* 消したものは「元に戻す」で戻せる。戻すときは、その後に増えた記録を消さないように差分だけ戻す */
  function undoable(msg, where, fn, back) {
    var owner = ui.owner;
    if (!commit(fn)) return false;
    say(msg, false, function () {
      if (ui.owner !== owner) return say("");
      ui.where = where;
      if (commit(function (s) { var nb = bucket(s, owner, true); if (!nb) { warn(MSG.full); return false; } return back(nb); })) {
        say("元に戻しました。");
        ui.focus = "g:" + where;
      }
      render();
    });
    return true;
  }
  function fmt(n) { var a = Math.abs(n); return n.toLocaleString("ja-JP", { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 }); }
  function day(v) {
    var t = typeof v === "string" && v ? Date.parse(v) : NaN;
    return isFinite(t) ? new Date(t).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }) : "";
  }

  function group(name, title, count, kids) {
    var d = h("details", { class: "yw-group" });
    d.open = !!ui.groups[name];
    d.addEventListener("toggle", function () { ui.groups[name] = d.open; });
    d.appendChild(h("summary", { "data-k": "g:" + name }, [h("span", null, title), count ? h("span", { class: "yw-count" }, count) : null]));
    d.appendChild(h("div", { class: "yw-section", "data-host": name }, kids));
    return d;
  }
  function guide(owner) {
    var H = G.YHistory, can = !!(H && typeof H.open === "function");
    return h("div", { class: "yw-section" }, [
      h("p", { class: "yw-empty" }, owner
        ? "使える過去の投稿がまだありません（すべて除外している場合も含みます）。投稿を読み込むか、除外を見直すと使えるようになります。"
        : "まず「自分の過去の投稿」でアカウントを選び、投稿を読み込んでください。"),
      h("div", { class: "yw-actions" }, [btn("自分の過去の投稿を開く", "history", "guide", "publish", { disabled: !can })])
    ]);
  }
  function editor(save, label) {
    var t = h("textarea", { id: "yw-edit", class: "yw-input", rows: "3", "data-edit": "", "data-k": "ed", "aria-describedby": "yw-edit-note" });
    t.value = ui.edit.value;
    return h("form", { class: "yw-editor", novalidate: true }, [
      h("label", { class: "yw-field", for: "yw-edit" }, label),
      t,
      h("p", { class: "yw-note", id: "yw-edit-note" }, "短く、自分の言葉で（" + MAX.text + "文字まで）。経験や数字は、実際にあったことだけを書いてください。"),
      h("div", { class: "yw-actions" }, [h("button", { type: "submit", class: "publish", "data-k": "save" }, save), btn("やめる", "cancel", "")])
    ]);
  }
  function addForm(full) {
    var t = h("textarea", { id: "yw-add", class: "yw-input", rows: "2", "data-add": "", "data-k": "add", placeholder: "例：結論を先に書く", disabled: full });
    t.value = ui.add;
    return h("form", { class: "yw-editor", "data-add": "", novalidate: true }, [
      h("label", { class: "yw-field", for: "yw-add" }, "方針を自分で追加"),
      t,
      full ? h("p", { class: "yw-note" }, MSG.max) : null,
      h("div", { class: "yw-actions" }, [h("button", { type: "submit", class: "edit", "data-k": "addsave", disabled: full }, "追加する")])
    ]);
  }

  /* 使う方針（採用済み）: 切り替え・直す・削除。根拠がなくなったものは理由つきで止める */
  function prefsGroup(ctx, b) {
    var prefs = b ? b.prefs : [], off = !!(b && b.off), gone = 0, kids = [
      h("label", { class: "yw-check" }, [h("input", { type: "checkbox", "data-switch": "power", "data-k": "power", checked: !off }), "採用した方針を下書きに使う"])
    ];
    if (off) kids.push(h("p", { class: "yw-note" }, "オフの間は、方針を下書きに使わず、直したところも記録しません。保存済みの内容はそのまま残ります。"));
    if (prefs.length) {
      kids.push(h("ul", { class: "yw-list" }, prefs.map(function (p) { var w = why(p, ctx); if (w) gone++; return prefItem(p, w, off); })));
      if (gone) kids.push(h("p", { class: "yw-note" }, "根拠の投稿や数字が見当たらなくなった方針は、自動で使わないようにしています。投稿を一覧に戻したり、数字が戻ったりすると、また使われます。不要なら削除してください。"));
    } else kids.push(h("p", { class: "yw-empty" }, "まだ方針はありません。下の提案を自分の言葉に直して採用するか、ここで追加できます。"));
    kids.push(addForm(prefs.length >= MAX.prefs));
    return group("prefs", "使う方針", prefs.length ? prefs.length + "件" : "", kids);
  }
  function prefItem(p, w, off) {
    var tid = "yw-p-" + p.id, li = h("li", { class: "yw-item" + (w || !p.on || off ? " is-muted" : "") });
    if (ui.edit && ui.edit.kind === "pref" && ui.edit.id === p.id) { li.appendChild(editor("保存する", "方針を直す")); return li; }
    li.appendChild(h("p", { class: "yw-text", id: tid }, p.text));
    li.appendChild(h("p", { class: "yw-meta" }, [
      h("span", null, SRC[p.src]),
      h("span", { class: w ? "yw-warn" : null }, w ? "使っていません：" + WHY[w] : !p.on ? "停止中" : off ? "オフ中" : "使用中")
    ]));
    li.appendChild(h("div", { class: "yw-actions" }, [
      h("label", { class: "yw-check" }, [h("input", { type: "checkbox", "data-switch": "use:" + p.id, "data-k": "use:" + p.id, checked: p.on, "aria-describedby": tid }), "使う"]),
      btn("直す", "change", p.id, "edit", { "aria-describedby": tid }),
      btn("削除", "remove", p.id, "edit yw-danger", { "aria-describedby": tid })
    ]));
    return li;
  }

  /* 提案（考え・書き方・直し方）: 元の投稿を確かめ、自分の言葉に直してから採用する */
  function item(ctx, b, o) {
    var win = o.src === "pattern" ? o.win : -1, ev = "yw-ev-" + hash(o.ref), n = Math.min(o.ids.length, MAX.samples);
    var shown = n > 0 && ui.shown["_" + o.ref] === true, editing = ui.edit && ui.edit.kind === "new" && ui.edit.ref === o.ref;
    var done = !!b && b.prefs.some(function (p) { return p.ref === o.ref && (win < 0 || p.win === win); });
    var li = h("li", { class: "yw-item", tabindex: "-1", "data-k": "item:" + o.ref }, [
      o.title ? h("p", { class: "yw-label" }, o.title) : null,
      h(o.quote ? "blockquote" : "p", { class: o.quote ? "yw-quote" : "yw-text" }, o.quote || o.text)
    ].concat(o.meta || []));
    if (editing) li.appendChild(editor("採用する", "自分の言葉に直して採用"));
    else li.appendChild(h("div", { class: "yw-actions" }, [
      n ? btn(shown ? o.hide : o.show + "（" + n + "件）", "show", o.ref, "edit", { "aria-expanded": shown ? "true" : "false", "aria-controls": shown ? ev : null }) : null,
      done ? h("span", { class: "yw-badge" }, "採用済み") : btn(o.adopt, "adopt", o.ref),
      o.extra || null
    ]));
    if (shown) li.appendChild(evidence(ev, o.ids.slice(0, n), ctx));
    return li;
  }
  function evidence(id, list, ctx) {
    return h("ul", { id: id, class: "yw-evidence" }, list.map(function (pid) {
      var p = ctx.byId.get(pid), d = p ? day(p.createdAt) : "";
      return p ? h("li", null, [h("p", { class: "yw-post" }, typeof p.text === "string" ? p.text : ""), d ? h("p", { class: "yw-meta" }, d) : null]) : null;
    }));
  }
  function ideasGroup(ctx, b) {
    var kids = [h("p", { class: "yw-note" }, "過去の投稿から、自分の判断や考え方が表れた一文を拾いました。元の投稿で文脈を確かめ、自分の言葉に直してから採用してください。")];
    if (!ctx.ok) kids.push(h("p", { class: "yw-empty" }, MSG.analyze));
    else if (!ctx.ideas.length) kids.push(h("p", { class: "yw-empty" }, "まだ見つかっていません。自分の判断や経験を書いた投稿が増えると、見つかりやすくなります。"));
    else kids.push(h("ul", { class: "yw-list" }, ctx.ideas.map(function (i) {
      return item(ctx, b, { ref: i.ref, src: "idea", quote: i.text, meta: i.reason ? [h("p", { class: "yw-meta" }, i.reason)] : null, ids: i.ids, show: "元の投稿を見る", hide: "元の投稿を閉じる", adopt: "自分の言葉で採用" });
    })));
    return group("ideas", "大切にしている考え", ctx.ok && ctx.ideas.length ? ctx.ideas.length + "件" : "", kids);
  }
  function figures(p) {
    return h("p", { class: "yw-meta" }, [
      h("span", null, p.metric + "の中央値"),
      h("span", { class: p.win === 1 ? "yw-win" : null }, "あり " + fmt(p.a) + "（" + p.yes + "件）"),
      h("span", { class: p.win === 0 ? "yw-win" : null }, "なし " + fmt(p.b) + "（" + p.no + "件）")
    ]);
  }
  function patternsGroup(ctx, b) {
    var list = ctx.patterns, kids = [];
    if (!ctx.ok) kids.push(h("p", { class: "yw-empty" }, MSG.analyze));
    else if (!list.length) kids.push(
      h("p", { class: "yw-empty" }, "はっきり比べられるだけの数字がまだありません（数字がある投稿 " + ctx.measured + "件）。「自分の過去の投稿」で閲覧数やいいね数を最新にすると、比べられるようになります。"),
      h("div", { class: "yw-actions" }, [btn("自分の過去の投稿を開く", "history", "patterns")])
    );
    else {
      kids.push(h("p", { class: "yw-note" }, "数字がある投稿 " + ctx.measured + "件で、ある書き方をした投稿と、していない投稿の反応を中央値（真ん中の値）で比べました。話題や時期の違いも混ざるため、原因とは言い切れません。次の投稿で試して確かめる仮説として使ってください。"));
      kids.push(h("ul", { class: "yw-list" }, list.map(function (p) {
        return item(ctx, b, { ref: p.ref, src: "pattern", win: p.win, title: p.label, text: p.tip, meta: [figures(p)], ids: p.ids, show: "反応が良かった例", hide: "例を閉じる", adopt: "試す方針として採用" });
      })));
    }
    return group("patterns", "反応が良かった書き方", ctx.ok && list.length ? list.length + "件" : "", kids);
  }
  function editsGroup(b) {
    var list = learned(b), n = b ? b.edits.length : 0;
    var kids = [h("p", { class: "yw-note" }, "Yで下書きを直して保存したときの、直し方の種類だけを記録しています。下書きの本文は保存しません。")];
    if (b && b.off) kids.push(h("p", { class: "yw-note" }, "オフの間は、新しく記録しません。"));
    if (!list.length) kids.push(h("p", { class: "yw-empty" }, "まだ記録はありません。Yで下書きを直して保存すると、ここに直し方の傾向が出ます。"));
    else {
      kids.push(h("ul", { class: "yw-list" }, list.map(function (o) {
        return item(null, b, { ref: o.ref, src: "edit", text: o.tip, meta: [h("p", { class: "yw-meta" }, o.n + "件の下書きで直しました")], ids: [], adopt: "方針として採用", extra: btn("記録から外す", "drop", o.ref) });
      })));
      kids.push(h("p", { class: "yw-note" }, "記録している下書き " + n + "件（新しい" + MAX.edits + "件まで）"));
      kids.push(h("div", { class: "yw-actions" }, [btn("直したところの記録をすべて消す", "clear", "e", "edit yw-danger")]));
    }
    return group("edits", "自分で直したところ", list.length ? list.length + "種類" : "", kids);
  }

  /* ---------- 描き直し（開閉・入力中の文・キーボードの位置を保つ） ---------- */
  function render() {
    if (!ui.root) return;
    if (ui.composing) { ui.pending = true; return; }
    var ctx = context(), owner = ctx.owner;
    if (ui.owner !== null && owner !== ui.owner) { ui.edit = null; ui.shown = {}; ui.add = ""; ui.where = "top"; if (note.undo || note.error) say(""); }
    ui.owner = owner;
    var a = G.document.activeElement, inside = !!a && a !== G.document.body && ui.root.contains(a), forced = ui.focus;
    var key = forced || (inside && a.getAttribute("data-k")) || "";
    var sel = !forced && inside && a.tagName === "TEXTAREA" ? [a.selectionStart, a.selectionEnd] : null;
    ui.focus = "";
    var b = bucket(state, owner, false), prefs = b ? b.prefs : [], live = prefs.filter(function (p) { return p.on && !why(p, ctx); }).length;
    ui.sum.textContent = !owner ? "アカウント未選択" : who(owner) + "・" + (
      !ctx.posts.length ? "過去の投稿なし" : b && b.off ? "オフ" : !prefs.length ? "方針なし"
        : live === prefs.length ? "方針" + live + "件を使用中" : "方針" + prefs.length + "件（使用中" + live + "件）");
    var kids = [];
    if (mode !== "ok") kids.push(h("div", { class: "yw-section" }, [
      h("p", { class: "yw-status is-error" }, MSG[mode]),
      mode === "blocked" ? null : h("div", { class: "yw-actions" }, [btn("保存データを消して始め直す", "wipe", "", "edit yw-danger")])
    ]));
    if (!owner || !ctx.posts.length) kids.push(guide(owner));
    else kids.push(prefsGroup(ctx, b), ideasGroup(ctx, b), patternsGroup(ctx, b), editsGroup(b));
    ui.main.textContent = "";
    kids.forEach(function (k) { ui.main.appendChild(k); });
    var host = ui.where !== "top" ? ui.main.querySelector('[data-host="' + ui.where + '"]') : null;
    if (host && host.parentNode.open && note.text) host.insertBefore(ui.row, host.firstChild); else ui.body.insertBefore(ui.row, ui.main);
    if (key && (forced || inside)) {
      var el = key === "undo" ? (ui.undo.hidden ? null : ui.undo) : pick(key);
      el = el || pick(fallback(key)) || ui.root.querySelector("summary");
      if (el && el !== G.document.activeElement) {
        el.focus();
        if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (err) { /* 選択位置は戻せなくてもよい */ } }
      }
    }
  }
  function pick(key) {
    var all = ui.root.querySelectorAll("[data-k]");
    for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-k") === key) return all[i];
    return null;
  }
  function fallback(key) {
    return /^(use|change|remove|power|add|ed|save|cancel)/.test(key) ? "g:prefs" : "g:" + area(key.slice(key.indexOf(":") + 1));
  }

  /* ---------- 操作 ---------- */
  function offer(ctx, b, ref) {
    var c = ref.charAt(0), x = null;
    if (c === "i") x = ctx.ideas.filter(function (i) { return i.ref === ref; })[0];
    else if (c === "p") x = ctx.pat.get(ref.slice(1));
    else if (c === "e") x = learned(b).filter(function (i) { return i.ref === ref; })[0];
    return x ? { kind: "new", ref: ref, src: c === "i" ? "idea" : c === "p" ? "pattern" : "edit", ids: c === "i" ? x.ids : [], win: c === "p" ? x.win : -1, value: c === "i" ? x.text : x.tip } : null;
  }
  function act(name, arg) {
    var ctx = context(), b = bucket(state, ui.owner, false), p = b ? find(b.prefs, arg) : null, e = ui.edit;
    if (name === "history") { try { G.YHistory.open(); } catch (err) { /* 開けないときは何もしない */ } return; }
    if (name === "wipe") { if (reset()) say("保存データを消しました。"); return; }
    ui.where = /^(change|remove)$/.test(name) ? "prefs" : name === "cancel" ? (e && e.kind === "new" ? area(e.ref) : "prefs") : area(arg);
    if (name === "show") { ui.shown["_" + arg] = ui.shown["_" + arg] !== true; ui.focus = "show:" + arg; }
    else if (name === "adopt") { var o = offer(ctx, b, arg); if (!o) return; ui.edit = o; ui.focus = "ed"; }
    else if (name === "change") { if (!p) return; ui.edit = { kind: "pref", id: p.id, value: p.text }; ui.focus = "ed"; }
    else if (name === "cancel") { ui.edit = null; ui.focus = !e ? "" : e.kind === "pref" ? "change:" + e.id : "adopt:" + e.ref; }
    else if (name === "remove") {
      if (!p) return;
      var i = b.prefs.indexOf(p), next = b.prefs[i + 1] || b.prefs[i - 1], gone = clone(p);
      if (undoable("方針「" + short(p.text) + "」を削除しました。", "prefs",
        function (s) { var nb = bucket(s, ui.owner, false); if (!nb) return false; nb.prefs = nb.prefs.filter(function (q) { return q.id !== arg; }); },
        function (nb) {
          if (find(nb.prefs, gone.id) || nb.prefs.some(function (q) { return q.text === gone.text; })) return;
          if (nb.prefs.length >= MAX.prefs) { warn(MSG.max); return false; }
          nb.prefs.splice(Math.min(i, nb.prefs.length), 0, gone);
        })) {
        if (e && e.id === arg) ui.edit = null;
        ui.focus = next ? "use:" + next.id : "g:prefs";
      }
    } else if (name === "drop" || name === "clear") {
      var key = arg.slice(1), old = b ? clone(b) : null;
      if (!old) return;
      if (undoable(name === "clear" ? "直したところの記録を消しました。" : "この直し方を記録から外しました。", "edits",
        function (s) {
          var nb = bucket(s, ui.owner, false);
          if (!nb) return false;
          nb.edits = name === "clear" ? [] : nb.edits.map(function (r) { return { p: r.p, k: r.k.filter(function (k) { return k !== key; }), t: r.t }; }).filter(function (r) { return r.k.length; });
          prune(nb);
        },
        function (nb) {
          var byP = new Map();
          old.edits.concat(nb.edits).forEach(function (r) { var o = byP.get(r.p); if (!o || r.t > o.t) byP.set(r.p, r); });
          nb.edits = Array.from(byP.values()).sort(function (x, y) { return x.t - y.t; }).slice(-MAX.edits);
          old.tips.forEach(function (t) { if (!tipOf(nb, t[0])) nb.tips.push(t); });
          prune(nb);
        })) ui.focus = "g:edits";
    } else return;
    render();
  }
  function toggle(kind, on) {
    var power = kind === "power", id = kind.slice(4);
    ui.where = "prefs";
    if (commit(function (s) {
      var b = bucket(s, ui.owner, power), p = b && !power ? find(b.prefs, id) : null;
      if (!b) { if (power) warn(MSG.full); return false; }
      if (power) b.off = !on; else if (p) p.on = on; else return false;
    })) say(power ? (on ? "採用した方針を下書きに使います。" : "オフにしました。方針を下書きに使わず、直したところも記録しません。") : on ? "この方針を使います。" : "この方針を止めました。");
    ui.focus = kind;
    render();
  }
  /* 採用・追加・直すは、本人が押したときだけ保存する */
  function put(e, raw) {
    var text = clean(raw, 1000);
    if (!text) { warn("方針の文を入力してください。"); return false; }
    if (len(text) > MAX.text) { warn("方針は" + MAX.text + "文字までです（いま" + len(text) + "文字）。短くしてください。"); return false; }
    return commit(function (s) {
      var b = bucket(s, ui.owner, true), p;
      if (!b) { warn(MSG.full); return false; }
      if (b.prefs.some(function (q) { return q.text === text && q.id !== e.id; })) { warn("同じ方針がすでにあります。"); return false; }
      if (e.kind === "pref") {
        if (!(p = find(b.prefs, e.id))) { warn("この方針が見つかりませんでした。別の画面で削除された可能性があります。"); return false; }
        p.text = text;
        return;
      }
      if (b.prefs.length >= MAX.prefs) { warn(MSG.max); return false; }
      b.prefs.push({ id: newId(b), text: text, src: e.src, ref: e.ref || "", ids: e.src === "idea" ? idList(e.ids, MAX.ids) : [], win: e.src === "pattern" ? e.win : -1, on: true });
    });
  }
  function saveEdit() {
    var e = ui.edit;
    if (!e) return;
    ui.where = e.kind === "pref" ? "prefs" : area(e.ref);
    ui.focus = "ed";
    if (put(e, e.value)) {
      ui.edit = null;
      ui.focus = e.kind === "pref" ? "change:" + e.id : "item:" + e.ref;
      say(e.kind === "pref" ? "方針を直しました。" : "方針に採用しました。「使う方針」で、いつでも止めたり消したりできます。");
    }
    render();
  }
  function addManual() {
    ui.where = "prefs";
    ui.focus = "add";
    if (put({ kind: "new", src: "manual", ref: "", ids: [], win: -1 }, ui.add)) { ui.add = ""; say("方針を追加しました。"); }
    render();
  }
  function wire(main) {
    main.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest("button[data-act]") : null;
      if (t && main.contains(t) && !t.disabled) act(t.getAttribute("data-act"), t.getAttribute("data-arg") || "");
    });
    main.addEventListener("change", function (ev) {
      var t = ev.target;
      if (t && t.type === "checkbox" && t.hasAttribute("data-switch")) toggle(t.getAttribute("data-switch"), t.checked);
    });
    main.addEventListener("input", function (ev) {
      var t = ev.target;
      if (!t || !t.hasAttribute) return;
      if (t.hasAttribute("data-edit")) { if (ui.edit) ui.edit.value = t.value; }
      else if (t.hasAttribute("data-add")) ui.add = t.value;
    });
    main.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (ev.target.hasAttribute("data-add")) addManual(); else saveEdit();
    });
    main.addEventListener("keydown", function (ev) {
      var t = ev.target;
      if (!t || t.tagName !== "TEXTAREA" || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === "Escape" && t.hasAttribute("data-edit")) { ev.preventDefault(); act("cancel", ""); }
      else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); if (t.hasAttribute("data-add")) addManual(); else saveEdit(); }
    });
    main.addEventListener("compositionstart", function () { ui.composing = true; });
    main.addEventListener("compositionend", function () { ui.composing = false; if (ui.pending) { ui.pending = false; schedule(); } });
  }

  /* ---------- 組み立て ---------- */
  function build() {
    var root = h("details", { id: "ywriter", class: "yw" });
    root.open = ui.open;
    root.addEventListener("toggle", function () { ui.open = root.open; });
    ui.sum = h("span", { class: "yw-count" });
    ui.msg = h("p", { class: "yw-status", role: "status" });
    ui.undo = h("button", { type: "button", class: "edit", "data-k": "undo", hidden: true }, "元に戻す");
    ui.undo.addEventListener("click", function () { if (note.undo) note.undo(); });
    ui.row = h("div", { class: "yw-statusrow" }, [ui.msg, ui.undo]);
    ui.main = h("div", { class: "yw-main" });
    ui.body = h("div", { class: "yw-body" }, [h("p", { class: "yw-lead" }, LEAD), ui.row, ui.main]);
    root.appendChild(h("summary", null, [h("span", null, "次の投稿に生かす"), ui.sum]));
    root.appendChild(ui.body);
    wire(ui.main);
    ui.root = root;
    paint();
  }
  function mount() {
    var d = G.document, anchor = d ? d.getElementById("yhistory") : null;
    if (!anchor || !anchor.parentNode) return;
    var cur = d.getElementById("ywriter");
    if (!ui.root) build();
    if (cur && cur !== ui.root && cur.parentNode) cur.parentNode.removeChild(cur);
    if (anchor.nextElementSibling !== ui.root) anchor.insertAdjacentElement("afterend", ui.root);
    render();
  }
  function schedule() {
    if (ui.timer || !G.setTimeout) return;
    ui.timer = G.setTimeout(function () { ui.timer = 0; mount(); }, 30);
  }
  function refresh() { if (ui.root) schedule(); }

  if (G.addEventListener) {
    G.addEventListener("yhistorychange", function () { memo.sig = null; schedule(); });
    G.addEventListener("storage", function (ev) { if (ev.key === KEY || ev.key === null) { load(); refresh(); } });
  }
  load();
  G.YWriter = { mount: mount, lines: lines, record: record, forget: forget, reset: reset };
})();
