/* Y シグナル：過去投稿から「本人の判断」と「自分の読者の反応の傾向」を読み取る純粋関数（通信・保存なし）
   analyze(posts) → { ideas, patterns, measured } ／ edits(before, after) → [{ key, tip }] ／ rerank(entries, posts) → entries */
(function (root) {
  'use strict';

  const MAX_POSTS = 10000, MAX_TEXT = 5000, MIN_SIDE = 3, MIN_MEASURED = 6, MIN_VIEWS = 50;
  const Z_MIN = 1.96, GAP = 1.2, MIN_IDEA = 3;

  const isObj = (v) => v !== null && typeof v === 'object';
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : '');
  const nfkc = (s) => { try { return s.normalize('NFKC'); } catch (e) { return s; } };
  const compact = (s) => s.replace(/\s+/g, '');
  const count = (re, s) => (s.match(re) || []).length;
  const r1 = (x) => Math.round(x * 10) / 10;
  const r2 = (x) => Math.round(x * 100) / 100;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const midOf = (a) => { const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
  function num(v) {
    if (typeof v === 'string' && /^\s*\d[\d,]*(?:\.\d+)?\s*$/.test(v)) v = Number(v.replace(/[,\s]/g, ''));
    return typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
  }

  // ---- 入力の整理（壊れた要素・空の本文・重複IDは読み飛ばす。件数が無いものは null のまま） ----
  function prep(posts, full) {
    const src = Array.isArray(posts) ? posts : [], seen = new Set(), out = [];
    for (let i = 0, n = Math.min(src.length, MAX_POSTS * 2); i < n && out.length < MAX_POSTS; i++) {
      try {
        const p = src[i];
        if (!isObj(p)) continue;
        const id = str(p.id).trim().slice(0, 200), raw = str(p.text).replace(/\r\n?/g, '\n').slice(0, MAX_TEXT);
        if (!id || seen.has(id) || !raw.trim()) continue;
        seen.add(id);
        const ts = Date.parse(str(p.createdAt));
        out.push({ id, raw, t: full ? nfkc(raw) : '', ts: isFinite(ts) ? ts : null, views: num(p.impressions), likes: num(p.likes) });
      } catch (e) { /* 読めない要素は無視 */ }
    }
    return out;
  }

  // ---- 反応の物差し：いいね率 → 閲覧数 → いいね数 の順で、件数が足りるものを1つだけ使う ----
  const MEASURES = [
    { label: 'いいね率（%）', name: 'いいね率', abs: false, round: r2,
      get: (p) => (p.likes != null && p.views != null && p.views >= MIN_VIEWS && p.likes <= p.views ? (p.likes / p.views) * 100 : null) },
    { label: '閲覧数', name: '閲覧数', abs: true, round: r1, get: (p) => p.views },
    { label: 'いいね数', name: 'いいね数', abs: true, round: r1, get: (p) => p.likes },
  ];
  function pickMeasure(P) {
    const sets = MEASURES.map((m) => {
      const rows = [];
      for (const p of P) { const v = m.get(p); if (v != null) rows.push({ p, v, r: 0 }); }
      return rows;
    });
    const [nr, nv, nl] = sets.map((s) => s.length);
    const i = nr >= MIN_MEASURED && (nr >= 30 || nr * 2 >= nv) ? 0 : nv >= MIN_MEASURED ? 1 : nl >= MIN_MEASURED ? 2 : -1;
    if (i < 0) return { m: null, rows: [], n: Math.max(nr, nv, nl) };
    const rows = sets[i].sort((a, b) => a.v - b.v);
    for (let s = 0; s < rows.length;) { // 同じ値には平均順位
      let e = s;
      while (e < rows.length && rows[e].v === rows[s].v) e++;
      for (let k = s; k < e; k++) rows[k].r = (s + e + 1) / 2;
      s = e;
    }
    return { m: MEASURES[i], rows, n: rows.length };
  }

  // ---- 投稿の型（NFKC 済みの本文で判定） ----
  const URL_G = /https?:\/\/\S+/gi, AT_G = /@[A-Za-z0-9_]{1,15}/g, TAG_G = /(^|[^\w&])#[^\s#]+/g;
  const SEG_G = /[^。!?\n]+[。!?]*/g;
  const LIST_LINE = /^[\s　]*(?:[・･•●○◯■□◆◇▶►▷▸→⇒✅✔☑✓]|[-－*＊+＋][\s　]|[①-⑳❶-❿]|[0-9０-９]{1,2}[.)．）、:：]|[(（][0-9０-９]{1,2}[)）])/;
  const Q_HEAD = /^(?:なぜ|どうして|なんで|何で|何故)/;
  const Q_END = /(?:でしょうか|ませんか|ですか|ますか|だろうか)[。!]*$/;
  const isQ = (s) => s.includes('?') || Q_HEAD.test(s) || Q_END.test(s);
  const ASK = /\?|(?:ですか|ますか|でしょうか|ませんか|教えて(?:ください|下さい|ほしい|欲しい)|聞かせて|どう(?:思い|でしょう|です)|(?:コメント|リプ)(?:で|ください|下さい|お待ち))/;
  const TIME = /(?:昨日|一昨日|おととい|先日|先週|先月|今朝|今日|この前|こないだ|この間|以前|当時|去年|昨年|初めて|はじめて|\d+(?:年|ヶ月|か月|カ月|週間|日)前|学生(?:時代|の頃)|子(?:ども|供)の頃|新卒|前職)/;
  const PAST = /(?:った|した|いた|えた|きた|んだ|ました|でした|だった)(?:[。!、」\n]|$)/m;
  const EXPV = /(?:てみ(?:た|ました)|てきた|てきました|経験|体験|失敗し|やらかし|参加し(?:た|て|ま))/;
  const FP = /(?:私|僕|俺|わたし|ぼく)(?:は|が|も|の|自身|、)/;
  const CONTRAST = /(?:ではなく|じゃなく|ではない[。、]|じゃない[。、]|と思われがち|と思いがち|と思いきや|と思って(?:い)?た|意外(?:と|に|な|だった)|実は|むしろ|逆に|一方で|本当は|より(?:も)?[^。\n]{0,15}(?:方|ほう)が)/;
  const CONCRETE = /(?:例えば|たとえば|例:|具体的に|実際に|実例|事例|\d+(?:[.,]\d+)?\s*(?:%|円|万|億|件|人|名|回|分|秒|時間|日間|週間|ヶ月|か月|カ月|年間|倍|個|社|本|冊|枚|割|ページ|字))/;
  const STEPS = /(?:(?:まず|最初に)[^\n]{0,80}(?:次に|それから|最後に)|(?:[1-9]|[一二三四五])つ(?:目|め)|ステップ|手順|step\s?\d)/i;
  const CONCL = /(?:結論|つまり|要するに|要は|結局|まとめると|一言で(?:言|い)[うえ]|(?:大事|大切|重要)なのは|ポイントは|学んだ|学び|教訓|気[づ付]いた|気[づ付]き|に尽きる|(?:わか|分か)ったこと)/;
  const OPINION = /(?:と思う|と思います|と思って|と考え(?:る|ます|て)|と感じ(?:る|ます|て)|個人的に|(?:私|僕|俺|自分)(?:は|的には)|べき|派(?:です|だ|。)|断言)/;
  const LINK = /https?:\/\//i, TAG1 = /(?:^|[^\w&])#[^\s#]+/;

  const T = (s, extra) => s + 'と、反応が良くなるかもしれません' + (extra || '') + '。';
  const FEATS = [
    ['question', '冒頭が問いかけ', T('1文目を読者への問いかけにしてみる'), T('問いかけで始めず、1文目で言い切ってみる')],
    ['experience', '体験・場面を書く', T('自分が実際に体験した場面を一つ入れてみる'), T('体験の説明は短くし、考えや要点から書いてみる')],
    ['contrast', '対比・意外性', T('「AではなくB」のような対比や、意外だった点を入れてみる'), T('対比を使わず、伝えたいことをまっすぐ書いてみる')],
    ['concrete', '具体例・数字', T('具体例や確かな数字を一つ添えてみる', '（数字は事実のみ）'), T('例や数字を詰め込まず、要点を一つに絞ってみる')],
    ['steps', '箇条書き・手順', T('要点を箇条書きや手順に分けてみる'), T('箇条書きにせず、ひと続きの文章で書いてみる')],
    ['conclusion', '結論・学びを明示', T('最後に「つまり何か」を一言で書いてみる'), T('結論を言い切らず、考える余地を残してみる')],
    ['opinion', '自分の考えを明言', T('「自分はこう考える」とはっきり書いてみる'), T('意見より、起きた出来事や事実を中心に書いてみる')],
    ['ask', '最後に読者へ質問', T('最後に読者への質問を一つ添えてみる'), T('質問で締めず、言い切って終えてみる')],
    ['lines', '改行で区切る', T('改行で区切り、1行を短くしてみる'), T('改行を増やさず、短くまとめてみる')],
    ['long', '100字以上の長め', T('背景や理由まで書き込んでみる'), T('100字未満に絞って短く言い切ってみる')],
    ['link', 'リンク付き', T('出典や詳細へのリンクを添えてみる'), T('リンクを貼らず、本文だけで伝わるように書いてみる')],
    ['hashtag', 'ハッシュタグ付き', T('内容に合うハッシュタグを付けてみる'), T('ハッシュタグを外し、本文だけにしてみる')],
  ].map(([key, label, yes, no]) => ({ key, label, yes, no }));

  function feats(p) {
    const body = p.t.replace(URL_G, ' ').replace(AT_G, ' ').replace(TAG_G, '$1 ');
    const segs = (body.match(SEG_G) || []).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
    const first = segs[0] || '', last = segs[segs.length - 1] || '';
    let list = 0;
    for (const l of p.raw.split('\n')) if (LIST_LINE.test(l) && ++list >= 2) break;
    return {
      question: isQ(first),
      experience: EXPV.test(body) || (PAST.test(body) && (TIME.test(body) || FP.test(body))),
      contrast: CONTRAST.test(body),
      concrete: CONCRETE.test(body),
      steps: list >= 2 || STEPS.test(body),
      conclusion: CONCL.test(body),
      opinion: OPINION.test(body),
      ask: ASK.test(last),
      lines: body.split('\n').filter((l) => l.trim()).length >= 3,
      long: compact(body).length >= 100,
      link: LINK.test(p.t),
      hashtag: TAG1.test(p.t),
    };
  }

  // 勝った側の代表例：最大値（外れ値）を避け、上位3割あたりから選ぶ
  function sample(win) {
    const s = Math.max(0, Math.min(Math.round(win.length * 0.7) - 1, win.length - 3));
    return win.slice(s, s + 3).reverse().map((r) => r.p.id);
  }
  // 件数そのものは時期で伸びるため、比べる2群の投稿時期が大きくずれていたら比べない
  function skewed(yes, no, span) {
    if (!span) return false;
    const mt = (rs) => {
      const ts = rs.map((r) => r.p.ts).filter((t) => t != null).sort((x, y) => x - y);
      return ts.length >= MIN_SIDE ? midOf(ts) : null;
    };
    const a = mt(yes), b = mt(no);
    return a != null && b != null && Math.abs(a - b) > span * 0.25;
  }

  function findPatterns({ m, rows }) {
    let t0 = Infinity, t1 = -Infinity;
    for (const r of rows) {
      r.f = feats(r.p);
      if (r.p.ts != null) { t0 = Math.min(t0, r.p.ts); t1 = Math.max(t1, r.p.ts); }
    }
    const span = t1 > t0 ? t1 - t0 : 0, out = [];
    for (const F of FEATS) {
      const yes = [], no = [];
      let rs = 0;
      for (const r of rows) {
        if (r.f[F.key]) { yes.push(r); rs += r.r; } else no.push(r);
      }
      const a = yes.length, b = no.length;
      if (a < MIN_SIDE || b < MIN_SIDE) continue;
      // 順位和（マン・ホイットニー）で偶然らしさを、中央値の比で差の大きさを見る
      const z = (rs - a * (a + 1) / 2 - a * b / 2) / Math.sqrt(a * b * (a + b + 1) / 12);
      const up = z > 0, win = up ? yes : no, lose = up ? no : yes;
      const hi = midOf(win.map((r) => r.v)), lo = midOf(lose.map((r) => r.v));
      const wy = m.round(up ? hi : lo), wn = m.round(up ? lo : hi);
      if (Math.abs(z) < Z_MIN || !(hi > lo) || (lo > 0 && hi < lo * GAP) || wy === wn) continue;
      if (m.abs && skewed(yes, no, span)) continue;
      out.push({ z: Math.abs(z), p: { key: F.key, label: F.label, tip: up ? F.yes : F.no, metric: m.label, yes: a, no: b, withMedian: wy, withoutMedian: wn, ids: sample(win) } });
    }
    return out.sort((x, y) => y.z - x.z).slice(0, 6).map((o) => o.p);
  }

  // ---- 本人の判断・考え（原文の一文をそのまま候補にする） ----
  const SENT_G = /[^。｡！？!?\n]+[。｡！？!?]*/g;
  const LEAD = /^[\s　]*(?:(?:[・･•●○◯■□◆◇▶►▷▸→⇒✅✔☑✓]|[-－*＊+＋](?=[\s　])|[①-⑳❶-❿]|[0-9０-９]{1,2}[.)．）、:：]|【[^】]{1,12}】)[\s　]*)+/;
  const KIND_RE = {
    decision: /(?:ことにし(?:た|ました|て)|と決め(?:た|ました|て)|ようにし(?:た|ました|て)|をやめ(?:た|ました)|のをやめ|はやめた|はやらない|はしない|しないと決め|しないように|を選(?:んだ|びました|んで)|を優先(?:する|し)|あえて|心がけ|徹底して|習慣にし|ルールにし|続けて(?:いる|います|る|きた))/,
    tension: /(?:と思って(?:い)?た(?:が|けど|けれど)|と思っていました(?:が|けど)|ではなく|じゃなく|本当は|正直(?:[、,]|に|な話|言って)|かで?迷|迷った(?:末|挙げ?句|あげく)|迷いに迷|迷い[がもは](?:あ|な|残|消|晴|吹)|葛藤|悩(?:んだ|んで)|矛盾|ジレンマ|一方で|それでも|とはいえ|(?:わか|分か)って(?:いても|ても|はいる))/,
    learned: /(?:[とに]気[づ付](?:いた|きました)|(?:と|が|て)(?:わか|分か)(?:った|りました)|(?:と|を)学(?:んだ|びました)|痛感|実感(?:した|しました|して)|身に(?:しみ|染み)|思い知|反省(?:した|しました|して))/,
    value: /(?:[がは](?:大事|大切|重要)|(?:大事|大切|重要)なのは|べき|に尽きる|が一番|を(?:大切|大事)に|信じて(?:いる|います|る)|と思って(?:いる|います|る)|と考えて(?:いる|います|る)|モットー|ポリシー|信条|譲れない)/,
  };
  const KIND_W = { decision: 3, tension: 2.5, learned: 2.5, value: 2 };
  const KIND_JA = { decision: '選択や習慣', tension: '迷いや対比のある考え', learned: '経験からの気づき', value: '大事にしている考え' };
  const SELF = /(?:私|僕|俺|わたし|ぼく|自分)(?:は|が|も|の|自身|にとって|なり)/;
  // 先輩は〜・取引先が〜など本人以外が主語の文は除く（「私は」が主題なら残す）。「相手が話し終わるまで、」のような従属節の「が」は除外しない
  const THIRD_WHO = '(?:彼(?:女|氏|ら)?|あの人|あなた|上司|部下|同僚|先輩|後輩|社長|部長|課長|店長|社員|先生|監督|友人|友達|友だち|知人|恋人|家族|両親|[父母]親?|兄|姉|弟|妹|妻|(?:^|[^工丈])夫(?:婦)?|主人|旦那|息子|娘|子ども|子供|取引先|顧客|お客様|クライアント|相手|他社|経営陣|応募者|参加者|利用者|担当者|[一-鿿ァ-ヺA-Za-z]{1,8}(?:さん|くん|君|ちゃん|氏))(?:たち|達|ら|方)?';
  const THIRD_SUBJ = new RegExp(`${THIRD_WHO}[はも]|${THIRD_WHO}が(?:[一-鿿]{0,4}[、,])?[^、,]*$`);
  const SELF_TOPIC = /(?:私|僕|俺|わたし|ぼく)(?:自身)?[はも]/;
  const QUOTED_G = /「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/g; // 引用の中の判断は本人の判断に数えない
  const HEARSAY = /(?:とのこと|と聞いた|と聞きました|って聞いた|と聞いて|と言われ|って言われ|ように(?:言|い)われ|と言って|って言って|によると|によれば|曰く|いわく|と話して|と教わ|と教えてもら|って話|引用|名言|格言|ことわざ|と書いてあ|と書かれて|と(?:述べ|明かし|発表し)|(?:た|る|ない|だ)そう(?:だ|です)|(?:た|る|ない)らしい|(?:た|る)んだって[。｡!！]*$|(?:という|と言う)[。｡!！]*$)/;
  const REPORTED = /[」』"”](?:と|って)(?:言|い[わっうえ]|聞|書|話|教え|おっしゃ|語|返|叫|つぶや|呟)/;
  const PROMO = /(?:フォロー|いいね|リツイート|リポスト|拡散|\bRT\b|\bDM\b|プロフ|固定(?:ツイ|ポスト)|\bLINE\b|プレゼント|キャンペーン|セミナー|募集|申し?込|販売|購入|クーポン|\bPR\b|ください|下さい|ましょう)/;
  const GREET = /^(?:おはよう|こんにちは|こんばんは|お疲れ|おつかれ|ありがとう|よろしく|皆さん|みなさん)/;
  // 健康・信条・政治・性・出自・お金など、本人の属性を推し量る話題は候補にしない
  const SENS = /(?:病気|持病|闘病|入院|通院|手術|診断(?:され|を受け)|障がい|障害者|発達障害|適応障害|パニック障害|ADHD|うつ病|鬱|精神科|心療内科|服薬|妊娠|妊活|不妊|流産|出産|生理|更年期|癌|がん(?:検診|治療)|宗教|信仰|政治|政党|選挙|投票|自民|立憲|共産党|維新|右翼|左翼|性的|性別|LGBT|ゲイ|レズビアン|トランスジェンダー|同性愛|国籍|人種|民族|在日|部落|借金|破産|年収|給料|貯金|離婚|不倫|浮気|自殺|死にたい|逮捕|前科)/i;
  const TERM_G = /[㐀-䶿一-鿿々〆ヶ]{2,}|[ァ-ヺー]{2,}|[A-Za-z][A-Za-z0-9+#.\-]*[A-Za-z0-9+#]|\d+[A-Za-z][A-Za-z0-9]*/g;
  const STOP = new Set(('自分 自身 自分自身 本当 正直 一番 大事 大切 重要 必要 意味 理由 方法 問題 結果 結局 結論 今日 明日 昨日 毎日 毎朝 最近 今回 前回 以前 今後 時間 気持 感謝 成長 努力 挑戦 継続 行動 意識 習慣 人生 人間 世界 社会 周囲 相手 皆様 何事 物事 簡単 大変 普通 当然 絶対 全然 全部 色々 様々 一緒 今年 去年 来年 今月 先月 先日 先週 当時 部分 状態 場合 自体 以上 以下 程度 一人 一日 一方 本気 全力 本質 価値 正解 失敗 成功 ' +
    '優先 優先順位 優先度 最優先 習慣化 重要性 徹底 判断 決断 選択 方針 葛藤 矛盾 痛感 実感 反省 信条 毎晩 毎週 毎回 最初 最後 ' +
    'ポイント イメージ タイミング チャンス レベル スタート ゴール ルール モットー ポリシー ジレンマ').split(' '));
  const PAIRS = [['「', '」'], ['『', '』'], ['(', ')'], ['【', '】'], ['“', '”']];

  function termsOf(n) {
    const out = [], seen = new Set();
    for (const w of n.match(TERM_G) || []) {
      const k = w.toLowerCase();
      if (seen.has(k) || STOP.has(k) || !/[^ー]/.test(k) || /^w+$/.test(k)) continue;
      seen.add(k);
      out.push({ k, w });
    }
    return out;
  }

  function ideaCand(s) {
    const text = s.replace(LEAD, '').trim();
    if (text.length < 8 || text.length > 80) return null;
    const n = nfkc(text);
    if (/https?:|www\.|@\w|#|\?/.test(n) || /^[「『"“]/.test(n) || GREET.test(n)) return null;
    if (SENS.test(n) || HEARSAY.test(n) || REPORTED.test(n) || PROMO.test(n)) return null;
    if (!PAIRS.every(([o, c]) => n.split(o).length === n.split(c).length)) return null; // 引用の途中で切れた断片
    const core = n.replace(/[\s\p{P}\p{S}w笑]+$/u, '');
    if (core.length < 6 || /(?:[をにがはでとへのもや]|けど|けれど|ので|のに|て)$/.test(core)) return null;
    const bare = n.replace(QUOTED_G, '');
    if (THIRD_SUBJ.test(bare) && !SELF_TOPIC.test(bare)) return null; // 本人以外の判断・習慣
    const kinds = Object.keys(KIND_RE).filter((k) => KIND_RE[k].test(bare));
    const terms = kinds.length ? termsOf(n) : [];
    if (!terms.length) return null; // 判断のない文・具体的な語のない一般論は出さない
    const score = Math.min(5, kinds.reduce((t, k) => t + KIND_W[k], 0)) + (SELF.test(n) ? 0.5 : 0) +
      Math.min(2, 0.6 * terms.length) + (/\d/.test(n) ? 0.3 : 0) + (text.length >= 12 && text.length <= 60 ? 0.5 : 0);
    return { text, key: compact(n).toLowerCase(), kind: kinds[0], terms, score };
  }

  function bigrams(s) { const g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.substr(i, 2)); return g; }
  function dice(a, b) {
    if (!a.size || !b.size) return 0;
    let n = 0;
    a.forEach((x) => { if (b.has(x)) n++; });
    return (2 * n) / (a.size + b.size);
  }

  function findIdeas(P) {
    const groups = new Map();
    for (const p of P) {
      let per = 0;
      for (const s of p.raw.match(SENT_G) || []) {
        const c = ideaCand(s);
        if (!c) continue;
        const g = groups.get(c.key);
        if (!g) groups.set(c.key, { c, ids: [p.id] });
        else if (g.ids[g.ids.length - 1] !== p.id) g.ids.push(p.id);
        if (++per >= 6) break;
      }
    }
    const gs = [], byTerm = new Map(), owners = new Set();
    groups.forEach((g) => {
      if (g.ids.length >= 3 && g.ids.length >= P.length * 0.15) return; // 毎回入る定型文は除く
      gs.push(g);
      g.ids.forEach((id) => owners.add(id));
      g.c.terms.forEach(({ k }) => {
        let set = byTerm.get(k);
        if (!set) byTerm.set(k, (set = new Set()));
        g.ids.forEach((id) => set.add(id));
      });
    });
    // 同じ語について判断を書いた投稿が複数あれば「くり返し語っているテーマ」として優先
    const cap = Math.max(4, Math.ceil(owners.size * 0.35));
    gs.forEach((g) => {
      let best = null;
      g.c.terms.forEach(({ k, w }) => {
        const n = byTerm.get(k).size, nn = Math.min(n, 8);
        if (n < 2 || n > cap || n <= g.ids.length) return;
        if (!best || nn > best.nn || (nn === best.nn && k.length > best.k.length)) best = { k, w, n, nn };
      });
      const rec = Math.max(g.ids.length, best ? best.n : 1);
      g.best = best;
      g.total = g.c.score + (rec >= 2 ? 1 + 1.5 * Math.log2(Math.min(rec, 8)) : 0);
    });
    gs.sort((a, b) => b.total - a.total);
    const out = [], usedPost = new Set(), usedTerm = new Set(), grams = [];
    for (const g of gs) {
      if (out.length >= 6 || g.total < MIN_IDEA) break;
      if (usedPost.has(g.ids[0]) || (g.best && usedTerm.has(g.best.k))) continue;
      const gr = bigrams(g.c.key);
      if (grams.some((x) => dice(x, gr) >= 0.5)) continue; // ほぼ同じ言い回しは1つだけ
      const ids = new Set(g.ids.slice(0, 5));
      if (g.best) for (const id of byTerm.get(g.best.k)) { if (ids.size >= 5) break; ids.add(id); }
      let reason = KIND_JA[g.c.kind] + 'が書かれた一文';
      if (g.best) reason += '・「' + g.best.w + '」について' + g.best.n + '件の投稿で書いている';
      else if (g.ids.length >= 2) reason += '・' + g.ids.length + '件の投稿でくり返し書いている';
      out.push({ text: g.c.text, ids: [...ids], reason });
      usedPost.add(g.ids[0]);
      if (g.best) usedTerm.add(g.best.k);
      grams.push(gr);
    }
    return out;
  }

  function analyzeAll(posts) {
    const P = prep(posts, true), sel = pickMeasure(P);
    return { ideas: findIdeas(P), patterns: sel.m ? findPatterns(sel) : [], measured: sel.n };
  }

  // ---- 編集から読み取る書き方のコツ（本文の言葉は返さない） ----
  const PREAMBLE = /^(?:(?:皆さん|みなさん|みんな)[、,]?|こんにちは|こんばんは|おはよう|突然ですが|さて|ところで|ということで|というわけで|結論から(?:言う|いう|話す|書く)と|[^。!?\n]{0,30}について(?:話|書|紹介|解説|まとめ|考え|お伝え|シェア)|[^。!?\n]{0,30}を(?:紹介|解説|まとめ|お伝え|シェア)(?:し|す)|最近(?:よく)?(?:話題|耳に|聞く|見かけ))/;
  const ABS_G = /(?:絶対|必ず|間違いなく|確実に|100\s?%|誰でも|誰もが|全員|常に|一切|完全に|断言|しかない|に違いない|唯一|最強|べき)/g;
  const HEDGE_G = /(?:かもしれ|と思う|と思います|気がする|個人的に|(?:私|僕|俺|自分)の場合|ことが多い|こともある|場合もある)/g;
  const HYPE_G = /(?:衝撃|驚愕|ヤバ|やば|革命|必見|知らないと損|超絶|爆速|激変|異次元|保存版|悲報|朗報|ガチ|神(?:ツール|アプリ|機能|サービス|回)|【[^】\n]{1,20}】|!{2,})/g;
  const CLOSE_G = /(?:いかがでしたか|参考になれば|参考にしてください|ぜひ(?:試し|やって|参考|チェック)|フォロー(?:して|お願い|よろしく)|いいね(?:して|お願い)|保存(?:して|推奨|がおすすめ)|シェア(?:して|お願い)|リポストして|拡散(?:して|お願い)|お役に立て|役に立ったら|以上(?:です|となります))/g;
  const EXAMPLE_G = /(?:例えば|たとえば|具体的に|実際に|実例|事例|\d+(?:[.,]\d+)?\s*(?:%|円|万|件|人|回|分|時間|日間|週間|ヶ月|か月|年間|倍|個|社|本|冊|割))/g;
  const EXP_G = /(?:(?:私|僕|俺|わたし|ぼく)(?:は|が|も|自身)|昨日|先日|先週|先月|今朝|この前|当時|初めて|はじめて|てみた|てみました|てきた|てきました|経験|体験|失敗し)/g;
  const EMOJI_G = /\p{Extended_Pictographic}/gu;
  const POLITE = /(?:です|ます|でした|ました|ません|でしょう|ください)[。!]*$/;
  const sents = (s) => (s.match(SEG_G) || []).map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
  const politeShare = (ss) => (ss.length < 2 ? null : ss.filter((x) => POLITE.test(x)).length / ss.length);

  function editTips(beforeText, afterText) {
    const clean = (v) => nfkc(str(v).replace(/\r\n?/g, '\n').slice(0, 10000)).replace(URL_G, ' ').replace(AT_G, ' ');
    const b = clean(beforeText), a = clean(afterText), cb = compact(b), ca = compact(a);
    if (!cb || !ca) return [];
    const same = cb === ca; // 文字は同じで改行・空白だけの手直しは、行の分け方の提案だけを返す
    const out = [], add = (key, tip) => { if (out.length < 6) out.push({ key, tip }); };
    const sb = sents(b), sa = sents(a), diff = (re) => count(re, a) - count(re, b);
    const f0 = sb.length > 1 ? compact(sb[0]) : '', s1 = sb.length > 1 ? compact(sb[1]) : '';
    const pre = !same && f0 && !ca.includes(f0) && (PREAMBLE.test(sb[0]) || (s1.length >= 8 && ca.startsWith(s1.slice(0, 12)))) ? f0.length : 0;
    if (pre) add('preamble', '前置きを省き、1文目から本題に入る');
    const rest = cb.length - pre;
    if (rest >= 30 && ca.length <= rest * 0.85 && rest - ca.length >= 10) add('shorten', '全体を短く削り、言いたいことを1つに絞る');
    const nl = (s) => s.split('\n').filter((l) => l.trim()).length, nb = nl(b), na = nl(a);
    const avg = (ss) => ss.reduce((t, x) => t + x.length, 0) / (ss.length || 1);
    if (na >= nb + 2 || (nb === 1 && na === 2)) add('lines', '改行で区切り、1行を短くして読みやすくする');
    else if ((nb >= 4 && na * 2 <= nb) || (same && na === 1 && nb >= 2)) add('joinLines', '改行を減らし、ひと続きの文章にまとめる');
    else if (!same && sa.length > sb.length && avg(sb) >= 25 && avg(sa) <= avg(sb) * 0.75) add('sentences', '長い1文を短い文に分ける');
    if (same) return out;
    const ab = count(ABS_G, b), aa = count(ABS_G, a);
    if (aa < ab || (aa === ab && diff(HEDGE_G) > 0)) add('absolute', '「絶対」「必ず」などの断定を控え、自分の実感の範囲で書く');
    if (diff(HYPE_G) < 0) add('hype', '大げさな言葉や見出し風の飾りを控える');
    if (diff(CLOSE_G) < 0) add('closing', '締めの決まり文句や呼びかけを省く');
    const xp = diff(EXP_G) > 0, ex = diff(EXAMPLE_G) > 0;
    if (xp) add('experience', '自分の体験や実際の場面を一つ入れる（本当にあったことだけ）');
    if (ex) add('example', '抽象的な話に具体例を一つ添える（事実の範囲で）');
    if (!xp && !ex && ca.length >= cb.length * 1.3 && ca.length - cb.length >= 20) add('detail', '背景や理由を一言書き足す');
    const qb = isQ(sb[0] || ''), qa = isQ(sa[0] || '');
    if (qb && !qa && !pre) add('statementOpen', '問いかけで始めず、言い切りから入る');
    else if (!qb && qa) add('questionOpen', '1文目を読者への問いかけにする');
    const pb = politeShare(sb), pa = politeShare(sa);
    if (pb != null && pa != null && pb >= 0.6 && pa <= 0.3) add('plain', '「です・ます」を使わず、常体で言い切る');
    else if (pb != null && pa != null && pb <= 0.3 && pa >= 0.6) add('polite', '「です・ます」調で丁寧に書く');
    if (count(TAG_G, b) > count(TAG_G, a)) add('hashtag', 'ハッシュタグを減らす');
    const eb = count(EMOJI_G, b), ea = count(EMOJI_G, a);
    if (eb - ea >= 2 || (eb > 0 && !ea)) add('emoji', '絵文字を控えめにする');
    return out;
  }

  // ---- 自分の読者の反応で並びを少しだけ調整（関連度が主、反応は小さな加減点） ----
  const VAGUE = '・反応が良かった投稿と重なる';
  function bound(a, x, upper) {
    let lo = 0, hi = a.length;
    while (lo < hi) { const md = (lo + hi) >> 1; if (upper ? a[md] <= x : a[md] < x) lo = md + 1; else hi = md; }
    return lo;
  }

  function rerankAll(entries, posts) {
    const list = (Array.isArray(entries) ? entries.slice(0, 500) : []).filter(isObj);
    const sel = pickMeasure(prep(posts, false));
    if (!sel.m || !list.length) return list; // 根拠が足りなければ元の順のまま
    const m = sel.m, vals = sel.rows.map((r) => r.v), byId = new Map(sel.rows.map((r) => [r.p.id, r.v]));
    const N = vals.length, base = midOf(vals), pct = (v) => (bound(vals, v) + bound(vals, v, true)) / 2 / N;
    let changed = false;
    const rows = list.map((e, i) => {
      let s0 = 0;
      try {
        s0 = typeof e.score === 'number' && isFinite(e.score) ? e.score : 0;
        const xs = [], seen = new Set();
        for (const mt of Array.isArray(e.matches) ? e.matches.slice(0, 50) : []) {
          const id = isObj(mt) && isObj(mt.post) ? str(mt.post.id).trim() : '';
          if (id && !seen.has(id) && byId.has(id)) { seen.add(id); xs.push(byId.get(id)); }
        }
        const k = xs.length;
        if (k < 2) return { e, i, s: s0 };
        // 自分の投稿全体の中での位置（0〜1）の平均。件数が少ないほど 0.5 に寄せる
        const eff = (xs.reduce((t, v) => t + pct(v), 0) / k - 0.5) * k / (k + 3);
        const up = eff > 0, hit = xs.filter((v) => (up ? v > base : v < base)).length;
        if (Math.abs(eff) < 0.08 || hit * 3 < k * 2) return { e, i, s: s0 };
        const s = r3(s0 + Math.max(-0.04, Math.min(0.05, eff * 0.2)));
        const ratio = base > 0 ? r1(midOf(xs.slice().sort((x, y) => x - y)) / base) : null;
        const note = m.name + '：関連' + k + '件中' + hit + '件が自分の中央値より' + (up ? '上' : '下') +
          (ratio != null && Math.abs(ratio - 1) >= 0.1 ? '（' + ratio + '倍）' : '');
        const prev = str(e.reason).replace(VAGUE, '');
        changed = true;
        return { e: Object.assign({}, e, { score: s, reason: prev ? prev + '・' + note : note }), i, s };
      } catch (err) {
        return { e, i, s: s0 };
      }
    });
    return changed ? rows.sort((x, y) => y.s - x.s || x.i - y.i).map((r) => r.e) : list;
  }

  root.YSignals = Object.freeze({
    analyze(posts) {
      try { return analyzeAll(posts); } catch (e) { return { ideas: [], patterns: [], measured: 0 }; }
    },
    edits(beforeText, afterText) {
      try { return editTips(beforeText, afterText); } catch (e) { return []; }
    },
    rerank(entries, posts) {
      try { return rerankAll(entries, posts); } catch (e) { return Array.isArray(entries) ? entries.slice() : []; }
    },
  });
})(typeof window !== 'undefined' ? window : globalThis);
