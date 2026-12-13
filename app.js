'use strict';

const drafts = [
  [1, 'AIの部下だけで事業を回す実験をしてる。最初につまずいたのはAIの性能じゃなく、僕が何を任せたいのか言語化できてなかったこと。'],
  [2, '本物の過去12年のデータで検証した。FX自動売買は100万→55万、ニュース自動買いは100万→11万、持ちっぱなしは100万→287万。「放置で儲かる」の売り文句は、僕の検証では詐欺だった。', ['相場のメモ帳', 'market_note', '毎月の成績が良くても、12年持たせると結果はどう変わるんだろう。']],
  [0, 'Levelaで新しい施策を始める前に、今週やめる仕事を一つ決める。空き時間がないのに新しいことを始めても、結局どれも中途半端になる。'],
  [5, '営業力は、人の行動や思考を誘導するコミュニケーション能力だと思う。押し切るんじゃなくて、相手が自分で次の一歩を決められる状態をつくる。', ['商談のふり返り', 'sales_log', '話す量を半分にしたら、相手から次の打ち合わせの日程を提案された。']],
  [3, '渋谷の新オフィス、まずホワイトボードを置いた。席の数より、その場で図を書いて話を決められる場所を増やしたかった。'],
  [4, '採用では成功談より、一度うまくいかなかった仕事を聞く。何を見落として、次に何を変えたか。そこに普段の仕事の仕方が出る。'],
  [1, 'AIに仕事を振るときは、納品物の見本を一つ渡す。指示を十行足すより、「この粒度で頼む」の一枚でだいぶ手戻りが減った。', ['チーム運営メモ', 'team_notes', '依頼文を書く前に成果物の見本を探すようにしたら、レビューが早くなった。']],
  [2, '自動売買の検証で一番見たかったのは利益じゃなく、連敗に何ヶ月耐える必要があるか。途中で手を止めるなら、最後のグラフは自分の成績にならない。'],
  [0, '今週からLevelaの定例は、数字が動いた理由から話す。数字を読み上げるだけなら事前に見ればいい。集まる時間は次に何を変えるかに使う。'],
  [4, '採用面談で「何でもやります」より、今すぐ任せてほしい仕事を一つ挙げてくれる人に興味がある。入社後の会話が想像できるから。', ['採用日誌', 'hire_diary', '面談の最後に「初日にぜひやりたいこと」を聞いてみた。']],
  [5, '商談の最後は「検討してください」で終えない。誰がいつ何を確認すれば判断できるか、一緒に書き出す。そこまでやると双方が楽になる。'],
  [3, '渋谷に移ってから、打ち合わせが終わった後の立ち話で意思決定することが増えた。いい椅子より、立ち止まれる余白にお金を使ってよかった。'],
];

const brainData = window.KOKI_BRAIN;
const brainVersion = 1;
const sourceTypes = { youtube: 'YouTube', appearance: '出演動画', interview: '記事', x: 'X' };
const watchTypes = { youtube: 'YouTube', x: 'X', keyword: 'キーワード', web: 'Webサイト' };
const frequencies = ['毎日1回', '週2回', '手動のみ'];
const allSources = [...brainData.sources, ...brainData.additionalAppearances];
const sourcesById = new Map(allSources.map(source => [source.id, source]));
const watchTargets = [
  ['youtube', brainData.watchTargets.youtubeChannels],
  ['x', brainData.watchTargets.xAccounts],
  ['keyword', brainData.watchTargets.searchKeywords],
  ['web', brainData.watchTargets.webPages],
].flatMap(([type, targets]) => targets.map(target => ({ ...target, type })));
let sourceFilter = '';
let checkingBrain = false;

const categories = ['AI活用', '経営', '営業', '投資', '日常'];
const themeCategories = ['経営', 'AI活用', '投資', '日常', '経営', '営業'];

const templates = [
  [['今週のLevelaは、前から続けていた会議を一つ減ら', '議題は先に文章で共有する'], ['Levelaの定例で決めることを一つに絞りま', '報告は先に読んでおく形にした']],
  [['AIに任せた仕事を、人が確認する順番から見直', '根拠と結論が同じ画面にあると確認しやすい'], ['AIの部下に、どこで僕を呼ぶかまで伝えま', '確認が必要な判断を先に決めておく']],
  [['自動売買の検証結果を、手数料込みで出し直', '12年分を並べると、勝った月だけでは見えない差が出る'], ['自動売買の検証では、最大の損失も表に入れま', '途中で続けられなくなると、最終成績に意味がない']],
  [['渋谷の新オフィスで、空いていた壁を打ち合わせに使い始めま', '図を残しておくと、翌日の議論が早い'], ['渋谷のオフィスで、短い相談の場を入口の近くに移', '席に戻る前に話ができると、返事が早い']],
  [['採用面談で、最近うまくいかなかった仕事を聞きま', '次の一手に、その人の考え方が出る'], ['採用面談の質問を、入社後に頼む仕事から考え直', '扱う課題を具体的に話すと、候補者からの質問も変わる']],
  [['商談の最後に、誰が次に動くかを書き出', '行動が決まるところまでが営業の仕事だと思う'], ['営業の振り返りで、相手が何を持ち帰ったかを聞きま', 'こちらが何を話したかより、次の行動を知りたい']],
];
const completions = {
  'した': '次に試すことを決めた。', 'だ': '今週の方針だ。', 'です': '今週の方針です。',
  'ます': '来週も確認します。', 'ました': 'そのまま続けることにしました。',
  'でした': '今週の試みでした。', 'よ': '続けるかは結果で決めるよ。', 'ね': '結果を見て決めたいね。',
};


const key = 'xswipe_v2';
// The Node server (server.js on port 3200) is the only host with /api/state.
// On static hosts (GitHub Pages etc.) skip /api calls and use localStorage only.
const useServer = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '3200';
const widths = { right: 156, left: 82 };
const endings = ['でした', 'ました', 'です', 'ます', 'した', 'だった', 'だ', 'よ', 'ね'];
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const toast = document.querySelector('#toast');
const undoButton = document.querySelector('#undo');
const sheet = document.querySelector('#sheet');
const editor = document.querySelector('#editor');
const copy = document.querySelector('#copy');
const categoryFilter = document.querySelector('#category-filter');
let selectedCategory = '';
let tab = 'candidates';

let state;
let openRow;
let gesture;
let dragged = false;
let editing;
let undoAction;
let toastTimer;
let scheduleTimer;
let saveQueue = Promise.resolve();

categoryFilter.innerHTML = ['', ...categories].map(category =>
  '<button type="button" data-category="' + category + '" aria-pressed="false">' + (category || 'すべて') + '</button>'
).join('');
document.querySelector('#category-options').innerHTML = categories.map(category =>
  '<label><input type="radio" name="category" value="' + category + '" required><span>' + category + '</span></label>'
).join('');

const mediaTypes = { diagram: '図解', slides: 'スライド', illustration: 'イラスト' };
const categoryColors = ['#7c5cbf', '#2f6fab', '#d9822b', '#2e8b62', '#5b6b78'];
const canvasFont = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
const mediaCache = new Map();

function shorten(text, limit) {
  const chars = Array.from(graphemes.segment(text), part => part.segment);
  if (chars.length <= limit) return text;
  return chars.slice(0, limit - 1).join('').replace(/[「『（(、，：]+$/u, '') + '…';
}

function analyzeMedia(text) {
  const sentences = text.split(/[。！？!?\n]+/u).map(part => part.trim()).filter(Boolean);
  const first = sentences[0] || text.trim() || '投稿';
  const clauses = sentence => sentence.split(/[,、，；;]/u)
    .map(part => part.trim()).filter(Boolean);
  const rest = sentences.slice(1);
  const points = [...rest, ...clauses(first).slice(1)];
  if (points.length < 2) {
    const pieces = clauses(rest[0] || first);
    if (pieces.length >= 2) points.splice(0, points.length, ...pieces);
    else if (rest.length) points.unshift(first);
    else {
      const chars = Array.from(graphemes.segment(first), part => part.segment);
      const middle = Math.ceil(chars.length / 2);
      points.push(chars.slice(0, middle).join(''), chars.slice(middle).join('') || first);
    }
  }
  const amount = String.raw`[０-９\d]+(?:[.,．，][０-９\d]+)*(?:億|万|千)?(?:円|年|ヶ月|か月|月|日|時間|分|秒|つ|件|人|回|倍|[%％])?`;
  const pair = new RegExp('(' + amount + ')\\s*(?:→|から)\\s*(' + amount + ')', 'u').exec(text);
  const comparison = pair ? [pair[1], pair[2]] : text.split(/→|から/u, 2).map(part => part.trim());
  return {
    title: shorten(first, 22),
    points: points.slice(0, 4),
    conclusion: sentences.at(-1) || first,
    numbers: text.match(new RegExp(amount, 'gu')) || [],
    comparison: comparison.length === 2 && comparison.every(Boolean) ? comparison : null,
    steps: /まず|次に|最後|①/u.test(text),
  };
}

function countSlides(text) {
  return length(text) >= 80 && analyzeMedia(text).points.length >= 3 ? 4 : 3;
}

function normalizeMedia(post) {
  if (!Object.hasOwn(post, 'media')) return false;
  const raw = post.media;
  let normalized;
  if (raw && typeof raw.type === 'string' && Object.hasOwn(mediaTypes, raw.type)) {
    normalized = {
      type: raw.type,
      prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 60).replace(/[\uD800-\uDBFF]$/u, '') : '',
      variant: Number.isSafeInteger(raw.variant) && raw.variant >= 0 ? raw.variant : 0,
    };
    if (raw.type === 'slides') {
      normalized.slidesCount = [3, 4].includes(raw.slidesCount) ? raw.slidesCount : countSlides(post.text);
    }
  }
  if (normalized && Object.keys(raw).length === Object.keys(normalized).length
      && Object.entries(normalized).every(([field, value]) => raw[field] === value)) return false;
  if (normalized) post.media = normalized;
  else delete post.media;
  return true;
}

function canvasBox(ctx, x, y, width, height, color, radius = 0) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function wrapCanvasText(ctx, text, width) {
  const lines = [];
  const opening = /[「『（［【〈《(]$/u;
  const closing = /^[、。，．！？）」』】］〉》〕ぁぃぅぇぉっゃゅょァィゥェォッャュョー…!?]/u;
  for (const paragraph of text.split('\n')) {
    let line = '';
    const segments = paragraph.split(/([０-９\d]+(?:[.,．，][０-９\d]+)*(?:億|万|千)?(?:円|年|ヶ月|か月|月|日|時間|分|秒|つ|件|人|回|倍|[%％])?)/u)
      .flatMap((part, index) => index % 2 && ctx.measureText(part).width <= width
        ? [part] : Array.from(graphemes.segment(part), item => item.segment));
    for (const segment of segments) {
      if (!line || ctx.measureText(line + segment).width <= width) {
        line += segment;
        continue;
      }
      const previous = Array.from(graphemes.segment(line), part => part.segment);
      let carry = '';
      while (previous.length > 1 && (opening.test(previous.at(-1)) || (closing.test(segment) && !carry))) {
        carry = previous.pop() + carry;
      }
      lines.push(previous.join('').trimEnd());
      line = (carry + segment).trimStart();
    }
    lines.push(line);
  }
  return lines;
}

function canvasText(ctx, text, x, y, width, height, options) {
  const { color, size, maxLines = 1, weight = 700, align = 'left' } = options;
  const min = Math.min(20, size);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const available = width - 8;
  let fontSize = size;
  let lines;
  const fits = () => lines.length <= maxLines && lines.length * fontSize * 1.3 <= height
    && lines.every(line => {
      const metrics = ctx.measureText(line);
      return metrics.width <= available
        && metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent <= fontSize * 1.3
        && (align === 'center'
          ? Math.max(metrics.actualBoundingBoxLeft, metrics.actualBoundingBoxRight) <= width / 2
          : metrics.actualBoundingBoxLeft <= 4 && metrics.actualBoundingBoxRight <= width - 4);
    });
  while (true) {
    ctx.font = weight + ' ' + fontSize + 'px ' + canvasFont;
    lines = wrapCanvasText(ctx, text, available);
    if (fits() || fontSize === min) break;
    fontSize = Math.max(min, fontSize - 2);
  }
  if (!fits()) {
    const limit = Math.min(maxLines, Math.floor(height / (fontSize * 1.3)));
    lines = lines.slice(0, limit);
    if (!lines.length) return;
    let last = Array.from(graphemes.segment(lines.pop()), item => item.segment);
    do {
      lines.push(last.join('').replace(/[「『（(]+$/u, '') + '…');
      if (fits()) break;
      lines.pop();
      last.pop();
      if (!last.length && lines.length) last = Array.from(lines.pop());
    } while (last.length);
    if (!fits()) return;
  }
  ctx.fillStyle = color;
  const lineHeight = fontSize * 1.3;
  lines.forEach((line, index) => {
    ctx.fillText(line, align === 'center' ? x + width / 2 : x + 4, y + (index + .5) * lineHeight);
  });
}

function drawingPalette(category, mode) {
  const accent = categoryColors[categories.indexOf(category)] || categoryColors[4];
  const blendWithWhite = fraction => '#' + accent.slice(1).match(/../gu).map(channel =>
    Math.round(Number.parseInt(channel, 16) * fraction + 255 * (1 - fraction)).toString(16).padStart(2, '0')
  ).join('');
  if (mode === 'dark') return { bg: '#121b30', card: '#263550', ink: '#ffffff', accent: blendWithWhite(.37), brand: accent };
  if (mode === 'brand') return { bg: accent, card: '#ffffff', ink: '#ffffff', accent: '#fff4cb', brand: accent };
  return { bg: mode === 'tint' ? blendWithWhite(.10) : '#f8fafc', card: '#ffffff', ink: '#142238', accent, brand: accent };
}

function drawSignature(ctx, post, palette, page) {
  canvasBox(ctx, 48, 48, 124, 38, palette.card, 19);
  canvasText(ctx, post.category, 48, 53, 124, 26, {
    color: palette.bg === '#121b30' ? '#ffffff' : '#142238', size: 20, align: 'center',
  });
  if (page) canvasText(ctx, page, 1060, 52, 92, 34, { color: palette.ink, size: 24, align: 'center' });
  canvasText(ctx, '@koki_komai', 958, 597, 194, 30, { color: palette.ink, size: 20, align: 'center' });
}

function drawDiagram(ctx, post, analysis) {
  const { variant, prompt } = post.media;
  let layout = variant % 4;
  if (/比較|ビフォー|前後/u.test(prompt)) layout = 1;
  else if (/ステップ|手順|流れ/u.test(prompt)) layout = 2;
  else if (!prompt && analysis.comparison && /→/u.test(post.text)) layout = (layout + 1) % 4;
  else if (!prompt && analysis.steps) layout = (layout + 2) % 4;
  const mode = ['light', 'tint', 'dark'][(variant + Math.floor(variant / 4)) % 3];
  const palette = drawingPalette(post.category, mode);
  const { bg, card, ink, accent } = palette;
  const number = analysis.numbers.find(token => /[^\d０-９]/u.test(token)) || analysis.numbers[0];
  const emphasis = /数字|大きく/u.test(prompt);
  const count = /2つ|２つ|二つ|シンプル/u.test(prompt) ? 2 : 3;
  const points = analysis.points.slice(0, count);
  if (points.length < count && (/3つ|３つ|三つ/u.test(prompt) || layout === 2 || layout === 3 && count === 3)) {
    points.push(analysis.title.replace(/…$/u, ''));
  }

  canvasBox(ctx, 0, 0, 1200, 675, bg);
  canvasBox(ctx, 48, 218, 64, 7, accent, 3);
  drawSignature(ctx, post, palette);
  canvasText(ctx, analysis.title, 48, 105, number && layout !== 1 && layout !== 3 ? 806 : 1104, 106,
    { color: ink, size: 55, maxLines: 2 });
  if (number && layout !== 1 && layout !== 3) {
    canvasText(ctx, number, 872, 115, 280, 94, { color: accent, size: emphasis ? 72 : 53, align: 'center' });
  }

  const drawCard = (point, index, x, y, w, h, heading, highlight) => {
    canvasBox(ctx, x, y, w, h, card, 25);
    if (heading) {
      canvasBox(ctx, x + 24, y + 22, 49, 49, accent, 25);
      canvasText(ctx, String(index + 1), x + 24, y + 30, 49, 35, { size: 25, color: bg, align: 'center' });
      canvasText(ctx, heading, x + 85, y + 27, w - 109, 45, { color: ink, size: 30 });
    }
    if (highlight) {
      canvasText(ctx, highlight, x + 24, y + 91, w - 48, 98, { color: accent, size: emphasis ? 75 : 60, align: 'center' });
    }
    const start = highlight ? 190 : heading ? 88 : 24;
    canvasText(ctx, point, x + 24, y + start, w - 48, h - start - 20,
      { color: ink, size: heading ? 34 : 29, maxLines: heading ? 5 : 3, weight: 600 });
  };

  if (layout === 1) {
    const [before, after] = analysis.comparison || points;
    [before, after].forEach((point, index) => {
      const highlight = point.match(/[０-９\d][０-９\d.,．，]*(?:万|億|年|円|分|つ|回|人)?/u)?.[0]
        || (!index ? number : '');
      drawCard(point === highlight ? '' : point, index, 48 + index * 604, 250, 500, 318, ['今まで', 'これから'][index], highlight);
    });
    canvasText(ctx, '→', 548, 362, 104, 70, { color: accent, size: 53, align: 'center' });
  } else if (layout === 3) {
    const side = points.length === 3;
    canvasBox(ctx, 393, 247, 414, 142, accent, 70);
    canvasText(ctx, number || shorten(analysis.title, 11), 418, 272, 364, 105,
      { color: bg, size: number ? (emphasis ? 80 : 70) : 43, maxLines: 2, align: 'center' });
    points.forEach((point, index) => {
      const w = side ? 352 : 530;
      drawCard(point, index, 48 + index * (side ? 376 : 574), side && index === 1 ? 420 : 394, w, 148);
    });
  } else {
    const step = layout === 2;
    const gap = step ? 62 : 24;
    const w = (1104 - gap * (points.length - 1)) / points.length;
    points.forEach((point, index) => {
      const x = 48 + index * (w + gap);
      drawCard(point, index, x, step ? 280 : 248, w, step ? 265 : 324,
        step ? 'ステップ' : shorten(point, 8));
      if (step && index < points.length - 1) {
        canvasText(ctx, '→', x + w, 383, gap, 57, { color: accent, size: 43, align: 'center' });
      }
    });
  }
}

function drawSlide(ctx, post, analysis, index) {
  const { variant, slidesCount, prompt } = post.media;
  const mode = ['light', 'brand', 'dark'][variant % 3];
  const palette = drawingPalette(post.category, mode);
  const { bg, card, ink, accent, brand } = palette;
  const alternate = variant % 2 === 1;
  const last = index === slidesCount - 1;
  const points = /2つ|二つ|シンプル/u.test(prompt) ? analysis.points.slice(0, 2) : analysis.points;
  canvasBox(ctx, 0, 0, 1200, 675, bg);
  canvasBox(ctx, alternate ? 1028 : 48, 115, 124, 9, accent, 4);
  drawSignature(ctx, post, palette, (index + 1) + '/' + slidesCount);

  if (index === 0) {
    const number = analysis.numbers[0];
    canvasText(ctx, analysis.title, 76, 165, number ? 865 : 1048, 224,
      { color: ink, size: 89, maxLines: 2, align: alternate && !number ? 'center' : 'left' });
    const extra = number || shorten(points[0], 24);
    canvasText(ctx, extra, 76, 408, 1048, 115,
      { color: accent, size: number ? (/数字|大きく/u.test(prompt) ? 84 : 67) : 37 });
  } else {
    const label = last ? 'まとめ' : String(index).padStart(2, '0');
    const point = last ? analysis.conclusion : points[index - 1];
    const detail = last ? '' : (points[index] || analysis.conclusion);
    const side = alternate && !last;
    canvasBox(ctx, 48, 145, 1104, 425, card, 30);
    canvasText(ctx, label, 76, 181, side ? 158 : 1048, side ? 164 : 92,
      { color: mode === 'brand' ? brand : accent, size: last ? 45 : side ? 110 : 64 });
    const bodyX = side ? 258 : 76;
    const bodyWidth = side ? 865 : 1048;
    const bodyY = side ? 191 : 282;
    const bodyColor = mode === 'brand' ? '#142238' : ink;
    canvasText(ctx, point, bodyX, bodyY, bodyWidth, last ? 247 : 168,
      { color: bodyColor, size: last ? 62 : 54, maxLines: 3 });
    if (detail && detail !== point) canvasText(ctx, detail, bodyX, 459, bodyWidth, 82,
      { color: bodyColor, size: 27, maxLines: 2, weight: 500 });
  }
}

function drawIllustration(ctx, post, analysis) {
  const { variant, prompt } = post.media;
  const taste = variant % 3;
  const dark = taste === 2;
  const pop = taste === 1;
  const palette = drawingPalette(post.category, dark ? 'dark' : pop ? 'brand' : 'tint');
  const { brand, ink } = palette;
  const motifs = [
    [/ロケット|宇宙/u, 'rocket'], [/電球|ひらめき/u, 'bulb'],
    [/チャート|株価|グラフ/u, 'chart'], [/会議|会話|チャット|吹き出し/u, 'speech'],
    [/ロボット|チップ/u, 'robot'], [/ターゲット|目標/u, 'target'],
    [/カード|リスト/u, 'cards'],
  ];
  const defaults = ['robot', 'cards', 'target', 'chart', 'bulb'];
  const motif = motifs.find(([pattern]) => pattern.test(prompt))?.[1]
    || motifs.find(([pattern]) => pattern.test(post.text))?.[1]
    || defaults[categories.indexOf(post.category)] || 'bulb';
  const reverse = Math.floor(variant / 3) % 2 === 1;
  const artX = reverse ? 325 : 875;
  const textX = reverse ? 575 : 48;
  const foreground = dark ? '#9cf6ff' : pop ? '#fff4c9' : brand;
  const surface = dark ? '#233255' : pop ? '#ffffff3d' : '#ffffff';
  const circle = (x, y, radius, fill) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const path = (points, fill, closed = false) => {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (closed) ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.stroke();
  };

  let background = palette.bg;
  if (dark) {
    background = ctx.createLinearGradient(0, 0, 1200, 675);
    background.addColorStop(0, '#10172d');
    background.addColorStop(1, brand);
  }
  canvasBox(ctx, 0, 0, 1200, 675, background);
  circle(artX, 333, pop ? 216 : 198, surface);
  if (pop) {
    ctx.beginPath();
    ctx.moveTo(0, 572);
    ctx.bezierCurveTo(286, 488, 670, 729, 1200, 582);
    ctx.lineTo(1200, 675);
    ctx.lineTo(0, 675);
    ctx.fillStyle = '#ffffff30';
    ctx.fill();
    circle(artX + 145, 178, 21, '#fff4c9');
  }
  if (!/シンプル/u.test(prompt)) {
    for (const [x, y, r] of [[-161, -146, 10], [143, 130, 12], [158, -103, 6], [-138, 152, 6]]) {
      circle(artX + x, 333 + y, r, foreground);
    }
  }
  ctx.save();
  ctx.translate(artX, 333);
  ctx.strokeStyle = foreground;
  ctx.lineWidth = 12;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const panel = (x, y, w, h) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20);
    ctx.fillStyle = surface;
    ctx.fill();
    ctx.stroke();
  };
  switch (motif) {
    case 'rocket':
      ctx.rotate(Math.PI / 5);
      ctx.beginPath();
      ctx.moveTo(0, -140);
      ctx.bezierCurveTo(60, -105, 73, -3, 46, 64);
      ctx.lineTo(-46, 64);
      ctx.bezierCurveTo(-73, -3, -60, -105, 0, -140);
      ctx.stroke();
      circle(0, -47, 24, foreground);
      path([[-57, -10], [-88, 67], [-47, 50]]);
      path([[57, -10], [88, 67], [47, 50]]);
      path([[-25, 84], [0, 132], [25, 84]]);
      break;
    case 'bulb':
      ctx.beginPath();
      ctx.moveTo(-44, 57);
      ctx.bezierCurveTo(-44, 21, -84, 10, -84, -43);
      ctx.bezierCurveTo(-84, -147, 84, -147, 84, -43);
      ctx.bezierCurveTo(84, 10, 44, 21, 44, 57);
      ctx.closePath();
      ctx.stroke();
      path([[-35, 82], [35, 82]]);
      path([[-20, 105], [20, 105]]);
      path([[-27, -38], [0, -12], [27, -38]]);
      path([[0, -12], [0, 52]]);
      break;
    case 'chart':
      path([[-126, -90], [-126, 93], [113, 93]]);
      path([[-98, 55], [-52, 8], [-4, 34], [87, -65]]);
      path([[42, -65], [87, -65], [87, -20]]);
      circle(91, 26, 27, foreground);
      circle(91, 26, 15, surface);
      break;
    case 'speech':
      panel(-50, -89, 169, 103);
      panel(-120, -26, 190, 113);
      path([[-88, 86], [-88, 120], [-44, 86]], surface);
      for (const x of [-77, -26, 25]) circle(x, 31, 10, foreground);
      break;
    case 'robot':
      panel(-105, -62, 210, 149);
      path([[0, -62], [0, -110]]);
      circle(0, -117, 15, foreground);
      circle(-38, -1, 17, foreground);
      circle(38, -1, 17, foreground);
      path([[-35, 49], [35, 49]]);
      path([[-105, -10], [-131, -10], [-131, 45], [-105, 45]]);
      path([[105, -10], [131, -10], [131, 45], [105, 45]]);
      break;
    case 'target':
      circle(0, 0, 110, foreground);
      circle(0, 0, 92, surface);
      circle(0, 0, 67, foreground);
      circle(0, 0, 48, surface);
      circle(0, 0, 25, foreground);
      path([[0, 0], [113, -113], [134, -114]]);
      path([[113, -113], [113, -134]]);
      break;
    case 'cards':
      panel(-71, -107, 174, 199);
      panel(-109, -79, 174, 199);
      for (const y of [-36, 12, 60]) {
        path([[-84, y], [-75, y + 9], [-61, y - 8]]);
        path([[-42, y], [37, y]]);
      }
      break;
  }
  ctx.restore();
  canvasBox(ctx, textX, 188, 62, 8, foreground, 4);
  canvasText(ctx, shorten(analysis.title, 20), textX, 221, 530, 226,
    { color: ink, size: 69, maxLines: 2 });
}

function mediaImages(post) {
  const { type, variant, prompt, slidesCount } = post.media;
  const key = JSON.stringify([type, variant, prompt, slidesCount, post.category, post.text]);
  if (mediaCache.has(key)) {
    const cached = mediaCache.get(key);
    mediaCache.delete(key);
    mediaCache.set(key, cached);
    return cached;
  }
  const analysis = analyzeMedia(post.text);
  const images = Array.from({ length: slidesCount || 1 }, (_, index) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (type === 'diagram') drawDiagram(ctx, post, analysis);
    if (type === 'slides') drawSlide(ctx, post, analysis, index);
    if (type === 'illustration') drawIllustration(ctx, post, analysis);
    return canvas;
  });
  if (mediaCache.size >= 18) mediaCache.delete(mediaCache.keys().next().value);
  mediaCache.set(key, images);
  return images;
}

function copyCanvas(source) {
  const canvas = source.cloneNode();
  canvas.getContext('2d').drawImage(source, 0, 0);
  return canvas;
}

function brainPost(id, text, category, sourceId, label) {
  return { id, theme: themeCategories.indexOf(category), category, text, source: { id: sourceId, label } };
}

function initialBrainPosts() {
  return brainData.generatedPosts.map(post =>
    brainPost('brain-' + post.id, post.text, post.category, post.sourceId, post.sourceLabel));
}

function initialBrain() {
  return {
    frequency: frequencies.find(frequency => brainData.watchTargets.suggestedSchedule.includes(frequency)) || frequencies[0],
    watch: {},
    sources: {},
    custom: [],
    used: [],
    lastCheck: null,
  };
}

function migrateBrain(value) {
  if (value.brainVersion === brainVersion) return false;
  const ids = new Set([...value.candidates, ...value.posted.map(entry => entry.post)].map(post => post.id));
  value.candidates = [
    ...initialBrainPosts().filter(post => !ids.has(post.id)),
    ...value.candidates.filter(post => {
      const match = /^draft-(0|[1-9][0-9]*)$/.exec(post.id);
      const draft = match && drafts[Number(match[1])];
      // The v4 editor always writes a slot, even when set to immediate.
      return !draft || post.text !== draft[1] || post.media || post.slot !== undefined
        || post.category !== themeCategories[draft[0]];
    }),
  ];
  value.brainVersion = brainVersion;
  value.brain = { ...initialBrain(), ...value.brain };
  return true;
}

function initialState() {
  return {
    version: 2,
    serial: 0,
    candidates: initialBrainPosts(),
    brainVersion,
    brain: initialBrain(),
    posted: [],
    edits: [],
  };
}

function isV2(value) {
  return value?.version === 2 && Number.isSafeInteger(value.serial)
    && ['candidates', 'posted', 'edits'].every(field => Array.isArray(value[field]));
}

function inferCategory(post) {
  const draft = /^draft-(0|[1-9][0-9]*)$/.exec(post.id);
  const theme = (draft && drafts[Number(draft[1])]) ? drafts[Number(draft[1])][0] : post.theme;
  if (Number.isInteger(theme) && theme >= 0 && theme < themeCategories.length) return themeCategories[theme];
  if (/AI/i.test(post.text)) return 'AI活用';
  if (/自動売買|FX|検証|投資/i.test(post.text)) return '投資';
  if (/営業|商談/.test(post.text)) return '営業';
  if (/採用|Levela|経営|会議|定例/i.test(post.text)) return '経営';
  return '日常';
}

function migrateCategories(value) {
  let changed = false;
  function visit(item) {
    if (!item || typeof item !== 'object') return;
    if (typeof item.id === 'string' && typeof item.text === 'string' && !categories.includes(item.category)) {
      item.category = inferCategory(item);
      changed = true;
    }
    for (const child of Object.values(item)) visit(child);
  }
  visit(value);
  for (const post of [...value.candidates, ...value.posted.map(entry => entry?.post)]) {
    if (post && typeof post.text === 'string' && normalizeMedia(post)) changed = true;
  }
  return changed;
}

function save(syncServer = useServer) {
  const body = JSON.stringify(state);
  try { localStorage.setItem(key, body); } catch { /* Server storage is still available. */ }
  if (!syncServer) return;
  saveQueue = saveQueue.then(async () => {
    const response = await fetch('/api/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    if (!response.ok) throw new Error('保存できませんでした');
  }).catch(error => console.warn(error.message));
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function categoryTag(category) {
  return '<span class="category-tag category-' + categories.indexOf(category) + '">' + category + '</span>';
}

function postTags(post) {
  return '<div class="post-tags">' + categoryTag(post.category)
    + (post.source?.label ? '<span class="source-label">' + escapeHTML(post.source.label) + '</span>' : '')
    + '</div>';
}

function rowHTML(post) {
  const quote = post.quote ? '<blockquote class="quote"><div class="byline"><strong>'
    + escapeHTML(post.quote[0]) + '</strong><span class="handle">@' + escapeHTML(post.quote[1])
    + '</span></div><p class="copy">' + escapeHTML(post.quote[2]) + '</p></blockquote>' : '';
  return '<article class="row" data-id="' + escapeHTML(post.id) + '">'
    + '<div class="reveal reveal-left" inert><button type="button" class="publish" data-action="post">投稿</button>'
    + '<button type="button" class="edit" data-action="edit">編集</button></div>'
    + '<div class="reveal reveal-right" inert><button type="button" class="reject" data-action="reject">ボツ</button></div>'
    + '<div class="row-fg" tabindex="0"><span class="avatar" aria-hidden="true">康</span>'
    + '<div class="post-body"><div class="byline"><strong>康樹</strong><span class="handle">@koki_komai</span></div>'
    + '<p class="copy">' + escapeHTML(post.text) + '</p>' + postTags(post) + mediaHTML(post) + quote + '</div></div></article>';
}

function length(text) {
  return Array.from(text).length;
}

function endingCounts(text) {
  const counts = {};
  for (const sentence of text.split(/[。！？!?\n]+/)) {
    const ending = endings.find(term => sentence.trim().endsWith(term));
    if (ending) counts[ending] = (counts[ending] || 0) + 1;
  }
  return counts;
}

function recordEdit(before, after, theme) {
  if (before === after) return;
  const oldEndings = endingCounts(before);
  const newEndings = endingCounts(after);
  state.edits.push({
    theme,
    length: length(after),
    delta: length(after) - length(before),
    endings: newEndings,
    removed: endings.filter(term => (oldEndings[term] || 0) > (newEndings[term] || 0)),
  });
}

function learning() {
  const edited = state.edits.map(edit => ({
    ...edit, weight: 2,
  }));
  const accepted = state.posted.map(({ post }) => ({
    theme: post.theme, length: length(post.text), endings: endingCounts(post.text), removed: [], weight: 1,
  }));
  const adopted = new Map(categories.map(category => [category, 0]));
  for (const { post } of state.posted) {
    adopted.set(post.category, adopted.get(post.category) + 1);
  }
  const samples = [...accepted, ...edited];
  const scores = new Map();
  const themes = new Map();
  let totalLength = 0;
  let totalWeight = 0;
  for (const sample of samples) {
    totalLength += sample.length * sample.weight;
    totalWeight += sample.weight;
    themes.set(sample.theme, (themes.get(sample.theme) || 0) + sample.weight);
    for (const [term, count] of Object.entries(sample.endings)) {
      scores.set(term, (scores.get(term) || 0) + count * sample.weight);
    }
    for (const term of sample.removed) scores.set(term, (scores.get(term) || 0) - 2);
  }
  return {
    adopted,
    average: totalWeight ? Math.round(totalLength / totalWeight) : 0,
    endings: [...scores].filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]).map(([term]) => term),
    themes: [...themes].sort((a, b) => b[1] - a[1]).map(([theme]) => theme),
  };
}

function brainEnabled(group, item) {
  return state.brain[group][item.id] ?? item.enabled;
}

function brainSwitch(group, item, label) {
  return '<label class="brain-switch"><input type="checkbox" role="switch" data-brain-group="' + group
    + '" data-brain-id="' + escapeHTML(item.id) + '" aria-label="' + escapeHTML(label) + 'の取り込み"'
    + (brainEnabled(group, item) ? ' checked' : '') + '><span aria-hidden="true"></span></label>';
}

function watchRows() {
  return [...watchTargets, ...state.brain.custom].map(target => {
    const label = target.query || target.label;
    const handle = target.username ? '@' + target.username : target.url?.match(/\/(@[^/]+)$/)?.[1];
    return '<li class="brain-row"><div class="brain-item"><small>' + watchTypes[target.type] + '</small><div>'
      + escapeHTML(label) + (handle && !target.custom ? ' ' + escapeHTML(handle) : '') + '</div>'
      + (target.note ? '<small>' + escapeHTML(target.note) + '</small>' : '') + '</div>'
      + brainSwitch('watch', target, label)
      + (target.custom ? '<button type="button" class="edit" data-remove-watch="' + escapeHTML(target.id)
        + '" aria-label="' + escapeHTML(label) + 'を削除">削除</button>' : '') + '</li>';
  }).join('');
}

function sourceRows() {
  function rows(sources) {
    return sources.filter(source => !sourceFilter || source.type === sourceFilter).map(source => {
      const title = escapeHTML(source.title);
      const notes = source.extractedInsights?.length
        ? '<ul>' + source.extractedInsights.map(note => '<li>' + escapeHTML(note) + '</li>').join('') + '</ul>'
        : '<p>' + escapeHTML(source.note || '字幕は未精読のため思考メモなし') + '</p>';
      return '<li class="brain-source' + (brainEnabled('sources', source) ? '' : ' brain-off') + '">'
        + '<div class="brain-row"><div class="brain-item"><small>' + sourceTypes[source.type] + '</small>'
        + '<a class="brain-source-link" href="' + escapeHTML(source.url) + '" target="_blank" rel="noopener"><span>'
        + title + '</span></a><small>' + escapeHTML(source.channelOrMedia) + (source.publishedAt ? ' · ' + escapeHTML(source.publishedAt) : '')
        + '</small></div>' + brainSwitch('sources', source, source.title) + '</div>'
        + '<details><summary>思考メモ</summary>' + notes + '</details></li>';
    }).join('');
  }
  const extra = rows(brainData.additionalAppearances);
  return '<ul class="brain-list">' + rows(brainData.sources) + '</ul>'
    + (extra ? '<h4>別枠：本人確認がまだの出演候補</h4><ul class="brain-list">' + extra + '</ul>' : '');
}

function sourceCount() {
  return brainData.sources.length + '件中 '
    + brainData.sources.filter(source => brainEnabled('sources', source)).length + '件ON';
}

function checkResult() {
  const check = state.brain.lastCheck;
  if (!check) return '';
  const date = new Date(check.at);
  const stamp = (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + date.getHours() + ':'
    + String(date.getMinutes()).padStart(2, '0');
  return '<p>' + (check.added ? check.added + '件を新しく取り込みました（確認したソース ' + check.found
    + '件）' : '新着はもうありません') + '</p><p class="brain-note">最終チェック：' + stamp + '</p>';
}

function brainHTML() {
  const frequencyOptions = frequencies.map(frequency => '<label><input type="radio" name="brain-frequency" value="'
    + frequency + '"' + (state.brain.frequency === frequency ? ' checked' : '') + '><span>'
    + frequency + '</span></label>').join('');
  const filterOptions = [['', 'すべて'], ...Object.entries(sourceTypes)].map(([type, label]) =>
    '<button type="button" data-source-filter="' + type + '" aria-pressed="' + (sourceFilter === type)
      + '">' + label + '</button>').join('');
  const pillars = brainData.thinkingPillars.map((pillar, index) =>
    '<details class="brain-pillar"><summary><strong>' + (index + 1) + '. ' + escapeHTML(pillar.title)
      + '</strong><span>' + escapeHTML(pillar.summary) + '</span><small>根拠 ' + pillar.evidenceSourceIds.length
      + '件</small></summary><ul>' + pillar.evidenceSourceIds.map(id => '<li>' + escapeHTML(sourcesById.get(id)?.title || id)
      + '</li>').join('') + '</ul></details>').join('');
  return '<section class="brain"><h2>思考インプット</h2>'
    + '<p>過去のYouTube・インタビュー・出演をたどって、あなたらしいネタを集めます</p>'
    + '<section><h3>定期巡回</h3><fieldset><legend>巡回頻度</legend><div class="slots">' + frequencyOptions
    + '</div></fieldset><h4>巡回する場所と言葉</h4><ul id="brain-watch-list" class="brain-list">' + watchRows() + '</ul>'
    + '<form id="brain-watch-form"><input name="target" type="text" maxlength="60" aria-label="URLやキーワード"'
    + ' placeholder="URLやキーワード"><button class="edit" type="submit">追加</button></form>'
    + '<p id="brain-watch-error" class="brain-note" role="status"></p>'
    + '<button type="button" id="brain-check" class="publish"' + (checkingBrain ? ' disabled>確認中…' : '>今すぐ新着をチェック')
    + '</button><div id="brain-result" role="status">' + checkResult() + '</div>'
    + '<button type="button" class="edit" id="brain-see-candidates"' + (state.brain.lastCheck?.added ? '' : ' hidden')
    + '>候補を見る</button>'
    + '<p class="brain-note">テスト版：実際の自動巡回は本番でログイン後に行います。今回は集めた公開ソースから取り込みを体験できます。</p></section>'
    + '<section><h3>読み込み済みソース一覧</h3><p class="brain-note">同姓同名や使いたくない記事は、スイッチをOFFにすると取り込まれません</p>'
    + '<div class="brain-filters" role="group" aria-label="ソースの種類">' + filterOptions + '</div>'
    + '<p class="brain-note" id="brain-source-count">' + sourceCount() + '</p><div id="brain-source-list">' + sourceRows()
    + '</div></section><section><h3>あなたの思考の軸（8つ）</h3>' + pillars + '</section>'
    + '<p class="brain-note">テスト版：実在する公開ソース24件をもとに表示しています（本番ではログイン後、あなたのアカウントで毎日自動巡回します）</p></section>';
}

function watchInput(value) {
  if (!/^[a-z][a-z\d+.-]*:|^\/\//i.test(value)) return { type: 'keyword', value };
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const type = /(^|\.)(youtube\.com|youtu\.be)$/.test(host) ? 'youtube'
      : /(^|\.)(x\.com|twitter\.com)$/.test(host) ? 'x' : 'web';
    return { type, value: url.href };
  } catch {
    return null;
  }
}

function addWatchTarget(form) {
  const input = form.elements.target;
  const value = input.value.trim();
  const error = document.querySelector('#brain-watch-error');
  error.textContent = '';
  if (!value || length(value) > 60) return;
  const parsed = watchInput(value);
  if (!parsed) {
    error.textContent = 'http(s)のURLか言葉を入れてください';
    return;
  }
  const duplicate = [...watchTargets, ...state.brain.custom].some(target =>
    watchInput(target.url || target.query || target.label)?.value === parsed.value);
  if (duplicate) return;
  const target = { id: 'watch-custom-' + parsed.value, label: value, type: parsed.type, enabled: true, custom: true };
  if (parsed.type !== 'keyword') target.url = parsed.value;
  state.brain.custom.push(target);
  save();
  input.value = '';
  updateWatchRows();
}

function updateWatchRows() {
  document.querySelector('#brain-watch-list').innerHTML = watchRows();
}

function sourceLabel(source) {
  const medium = source.channelOrMedia;
  if (source.type === 'x') return 'Xの過去ポストより';
  if (source.type === 'youtube') return 'YouTube ' + (medium.match(/@[\w.-]+/)?.[0] || medium) + 'より';
  return medium + (source.type === 'interview' ? 'インタビューより' : '出演回より');
}

function showBrainCandidates() {
  selectedCategory = '';
  switchTab('candidates');
}

async function checkBrain() {
  if (checkingBrain) return;
  checkingBrain = true;
  const button = document.querySelector('#brain-check');
  button.disabled = true;
  button.textContent = '確認中…';
  await new Promise(resolve => setTimeout(resolve, 1000));

  const sources = allSources.filter(source => brainEnabled('sources', source) && source.extractedInsights?.length);
  const used = new Set(state.brain.used);
  const next = sources.flatMap(source => source.extractedInsights.map((text, index) =>
    ({ source, text, key: source.id + '#' + index }))).filter(note => !used.has(note.key)).slice(0, 3);
  const ids = new Set([...state.candidates, ...state.posted.map(entry => entry.post)].map(post => post.id));
  let serial = used.size + 1;
  const posts = next.map(({ source, text, key }) => {
    let id;
    do { id = 'brain-new-' + serial++; } while (ids.has(id));
    state.brain.used.push(key);
    const body = /[。！？!?…]$/.test(text) ? text : text + '。';
    return brainPost(id, body, inferCategory({ id, text: body }), source.id, sourceLabel(source));
  });
  state.candidates.unshift(...posts);
  state.brain.lastCheck = { at: Date.now(), found: sources.length, added: posts.length };
  checkingBrain = false;
  save();

  if (tab === 'learn') {
    const currentButton = document.querySelector('#brain-check');
    currentButton.disabled = false;
    currentButton.textContent = '今すぐ新着をチェック';
    document.querySelector('#brain-result').innerHTML = checkResult();
    document.querySelector('#brain-see-candidates').hidden = !posts.length;
  } else if (tab === 'candidates') {
    render();
  }
  if (posts.length) showToast('候補に' + posts.length + '本追加しました', '候補を見る', showBrainCandidates);
}

main.addEventListener('submit', event => {
  if (event.target.id !== 'brain-watch-form') return;
  event.preventDefault();
  addWatchTarget(event.target);
});

main.addEventListener('change', event => {
  const input = event.target;
  const { brainGroup, brainId } = input.dataset;
  if (input.name === 'brain-frequency') {
    state.brain.frequency = input.value;
  } else if (brainGroup) {
    state.brain[brainGroup][brainId] = input.checked;
    if (brainGroup === 'sources') {
      input.closest('.brain-source').classList.toggle('brain-off', !input.checked);
      document.querySelector('#brain-source-count').textContent = sourceCount();
    }
  } else {
    return;
  }
  save();
});

main.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { sourceFilter: filter, removeWatch } = button.dataset;
  if (filter !== undefined) {
    sourceFilter = filter;
    for (const option of button.parentElement.children) {
      option.setAttribute('aria-pressed', option === button);
    }
    document.querySelector('#brain-source-list').innerHTML = sourceRows();
  } else if (removeWatch) {
    state.brain.custom = state.brain.custom.filter(target => target.id !== removeWatch);
    delete state.brain.watch[removeWatch];
    save();
    updateWatchRows();
  } else if (button.id === 'brain-check') {
    checkBrain();
  } else if (button.id === 'brain-see-candidates') {
    showBrainCandidates();
  }
});

function render() {
  closeRow();
  let visiblePosts = [];
  categoryFilter.hidden = tab !== 'candidates';
  for (const button of categoryFilter.children) {
    button.setAttribute('aria-pressed', button.dataset.category === selectedCategory);
  }
  if (tab === 'candidates') {
    const posts = selectedCategory
      ? state.candidates.filter(post => post.category === selectedCategory)
      : state.candidates;
    visiblePosts = posts;
    main.innerHTML = posts.map(rowHTML).join('') || '<p class="empty">'
      + (selectedCategory ? 'このカテゴリーの候補はありません' : '候補はありません') + '</p>';
  } else if (tab === 'posted') {
    const posts = state.posted.filter(entry => entry.at <= Date.now()).slice().reverse();
    visiblePosts = posts.map(({ post }) => post);
    main.innerHTML = posts.map(({ post }) => '<article class="posted"><p>' + escapeHTML(post.text) + '</p>' + postTags(post) + mediaHTML(post) + '</article>').join('')
      || '<p class="empty">投稿済みの本文はありません</p>';
  } else {
    const rules = learning();
    const summary = rules.average
      ? '<p>よく使う語尾は' + (rules.endings.length ? '「' + escapeHTML(rules.endings.slice(0, 3).join('」「')) + '」です。' : 'まだ見つかっていません。')
        + '</p><p>本文は平均' + rules.average + '文字です。</p>'
      : '<p>投稿したり本文を直したりすると、語尾や文字数の好みがここに表示されます。</p>';
    const mostAdopted = Math.max(...rules.adopted.values());
    const favorites = categories.filter(category => rules.adopted.get(category) === mostAdopted);
    const adoption = mostAdopted
      ? 'よく採用しているのは「' + favorites.join('」「') + '」です。'
      : '投稿すると、よく採用するカテゴリーがここに表示されます。';
    main.innerHTML = '<section class="learn">' + summary + '<p>' + adoption + '</p>'
      + '<button type="button" class="publish" data-action="generate">学習を反映して新しい案を3本つくる</button></section>' + brainHTML();
  }
  queueMedia(visiblePosts);
}

function switchTab(next) {
  tab = next;
  for (const button of nav.querySelectorAll('button')) {
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  render();
  window.scrollTo(0, 0);
}

function generate() {
  const rules = learning();
  const generation = state.serial++;
  const rotation = generation % templates.length;
  const themes = [...templates.keys()];
  const rotated = [...themes.slice(rotation), ...themes.slice(0, rotation)];
  const topics = [...new Set([...rules.themes.filter(theme => themes.includes(theme)), ...rotated])];
  topics.sort((a, b) => rules.adopted.get(themeCategories[b]) - rules.adopted.get(themeCategories[a]));
  // Use three distinct categories while giving the most adopted categories priority.
  const seen = new Set();
  const categoryTopics = topics.filter(theme => {
    const category = themeCategories[theme];
    if (seen.has(category)) return false;
    seen.add(category);
    return true;
  });
  const target = rules.average || 65;
  const ending = rules.endings[0];
  const posts = Array.from({ length: 3 }, (_, index) => {
    const theme = categoryTopics[index];
    const [stem, detail] = templates[theme][(generation + index) % templates[theme].length];
    const plain = stem.replace(/絞りま$/, '絞っ').replace(/聞きま$/, '聞い')
      .replace(/([めえれ])ま$/, '$1').replace(/(減ら|見直|出し直|考え直|移|書き出)$/, '$1し') + 'た。';
    const polite = stem + (stem.endsWith('ま') ? 'した。' : 'しました。');
    const first = ['です', 'でした', 'ます', 'ました'].includes(ending) ? polite : plain;
    const last = ending === 'した' ? 'その場で次の一手を決めた。' : ending === 'だった' ? '手応えのある試みだった。' : completions[ending] || '';
    const options = [first + last, first + detail + '。' + last,
      first + detail + '。次に試すことも、その場で一つ決めた。' + last];
    const text = options.sort((a, b) => Math.abs(length(a) - target) - Math.abs(length(b) - target))[0];
    return { id: 'generated-' + generation + '-' + index, theme, text, category: themeCategories[theme] };
  });
  state.candidates.unshift(...posts);
  save();
  switchTab('candidates');
}

function setOffset(row, offset) {
  row.style.setProperty('--offset', offset + 'px');
}

function reveal(row, offset) {
  for (const panel of row.querySelectorAll('.reveal')) {
    panel.inert = !(offset > 0 && panel.classList.contains('reveal-left')
      || offset < 0 && panel.classList.contains('reveal-right'));
  }
  setOffset(row, offset);
  openRow = offset ? { row, offset } : null;
}

function closeRow() {
  if (openRow) reveal(openRow.row, 0);
}

function startPointer(event) {
  dragged = false;
  if (!event.isPrimary || event.button !== 0 || gesture) return;
  const row = event.target.closest('.row-fg')?.closest('.row');
  if (!row) return;
  gesture = {
    row, id: event.pointerId, x: event.clientX, y: event.clientY,
    base: openRow?.row === row ? openRow.offset : 0,
    mode: null, samples: [{ x: event.clientX, time: event.timeStamp }],
  };
}

function movePointer(event) {
  const current = gesture;
  if (!current || current.id !== event.pointerId) return;
  const dx = event.clientX - current.x;
  const dy = event.clientY - current.y;
  if (!current.mode) {
    if (Math.hypot(dx, dy) < 9) return;
    current.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'horizontal' : 'vertical';
    dragged = true;
    if (current.mode === 'horizontal') {
      if (openRow?.row !== current.row) closeRow();
      const fg = current.row.querySelector('.row-fg');
      // Start at the current visual position if a snap is still running.
      current.base = new DOMMatrixReadOnly(getComputedStyle(fg).transform).m41;
      current.row.classList.add('dragging');
      current.row.setPointerCapture(event.pointerId);
    }
  }

  if (current.mode !== 'horizontal') return;
  if (event.cancelable) event.preventDefault();
  const offset = Math.max(-widths.left, Math.min(widths.right, current.base + dx));
  current.offset = offset;
  setOffset(current.row, offset);
  current.samples.push({ x: event.clientX, time: event.timeStamp });
  while (current.samples.length > 2 && event.timeStamp - current.samples[0].time > 90) current.samples.shift();
}

function finishPointer(event) {
  const current = gesture;
  if (!current || current.id !== event.pointerId) return;
  // Moving capture from the touched child to the row also fires lostpointercapture on that child.
  if (event.type === 'lostpointercapture' && event.target !== current.row) return;
  gesture = null;
  if (current.mode !== 'horizontal') return;

  const { row, offset, samples } = current;
  if (event.type === 'pointerup' && event.cancelable) event.preventDefault();
  row.classList.remove('dragging');
  if (event.type !== 'pointerup') {
    setOffset(row, openRow?.row === row ? openRow.offset : 0);
    return;
  }

  const width = offset > 0 ? widths.right : widths.left;
  const sample = samples[0];
  const elapsed = event.timeStamp - sample.time;
  const velocity = elapsed > 0 && elapsed <= 110 ? (event.clientX - sample.x) / elapsed : 0;
  const direction = Math.sign(offset);
  const projectedSpeed = velocity * direction;
  const shouldOpen = offset !== 0 && (projectedSpeed > 0.5
    || (projectedSpeed >= -0.5 && Math.abs(offset) > width * 0.4));
  reveal(row, shouldOpen ? width * direction : 0);
}

function showToast(message, label, action) {
  clearTimeout(toastTimer);
  undoAction = action;
  document.querySelector('#notice').textContent = message;
  undoButton.textContent = label || '';
  undoButton.hidden = !action;
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    undoAction = null;
  }, 5000);
}

function nextTime(slot) {
  if (!slot) return Date.now();
  const [hour, minute] = slot.split(':').map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
  return date.getTime();
}

function refreshSchedule() {
  clearTimeout(scheduleTimer);
  const now = Date.now();
  const next = Math.min(...state.posted.map(entry => entry.at).filter(at => at > now));
  if (Number.isFinite(next)) {
    scheduleTimer = setTimeout(() => {
      if (tab === 'posted') render();
      refreshSchedule();
    }, Math.min(next - now, 2147483647));
  }
}

function removeCandidate(row, index) {
  const height = row.getBoundingClientRect().height;
  row.inert = true;
  const removed = state.candidates.splice(index, 1)[0];
  const finish = () => {
    if (!row.isConnected) return;
    row.remove();
    if (!main.children.length) render();
  };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    row.animate([{ height: height + 'px' }, { height: '0px', borderBottomWidth: '0px' }], {
      duration: 180, easing: 'ease-out', fill: 'forwards',
    }).onfinish = finish;
  } else {
    finish();
  }
  return removed;
}

function decide(row, action, post, index) {
  const rejected = action === 'reject';
  const removed = removeCandidate(row, index);
  const entry = rejected ? null : { post, at: nextTime(post.slot) };
  if (entry) state.posted.push(entry);
  openRow = null;
  save();
  refreshSchedule();
  const message = rejected ? 'ボツにしました' : post.slot ? post.slot + 'に予約しました' : '投稿しました';
  showToast(message, rejected ? '元に戻す' : '取り消す', () => {
    if (entry) state.posted.splice(state.posted.indexOf(entry), 1);
    state.candidates.splice(index, 0, removed);
    save();
    refreshSchedule();
    render();
  });
}

document.addEventListener('pointerdown', startPointer);
window.addEventListener('pointermove', movePointer, { passive: false });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  window.addEventListener(type, finishPointer);
}

document.addEventListener('click', event => {
  if (dragged && event.detail) {
    dragged = false;
    event.preventDefault();
    return;
  }
  const button = event.target.closest('button');
  const action = button?.dataset.action;
  const row = event.target.closest('.row');
  const attachment = button?.closest('.media');
  const wasOpen = Boolean(openRow);
  if (!action || row !== openRow?.row) closeRow();
  if (attachment) {
    const post = mediaPosts.get(attachment);
    if (!wasOpen && post && !row?.inert) openLightbox(post, Number(button.dataset.slide));
    return;
  }
  if (button?.dataset.tab) switchTab(button.dataset.tab);
  if (button?.parentElement === categoryFilter && button.dataset.category !== selectedCategory) {
    selectedCategory = button.dataset.category;
    render();
    window.scrollTo(0, 0);
  }
  if (action === 'generate') generate();
  if (!row || !action || row.inert) return;
  const index = state.candidates.findIndex(post => post.id === row.dataset.id);
  if (index < 0) return;
  const post = state.candidates[index];
  if (action === 'edit') {
    closeRow();
    editing = post.id;
    copy.value = post.text;
    copy.setCustomValidity('');
    editor.elements.slot.value = post.slot || '';
    editor.elements.category.value = post.category;
    resetMediaEditor(post);
    sheet.showModal();
    sheet.scrollTop = 0;
  } else {
    decide(row, action, post, index);
  }
});

main.addEventListener('keydown', event => {
  const row = event.target.closest('.row');
  if (!row) return;
  if (event.key === 'Escape') {
    closeRow();
    row.querySelector('.row-fg').focus();
  }
  if (!event.target.classList.contains('row-fg') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  closeRow();
  const offset = event.key === 'ArrowRight' ? widths.right : -widths.left;
  reveal(row, offset);
  row.querySelector(offset > 0 ? '.reveal-left button' : '.reveal-right button').focus();
});

copy.addEventListener('input', () => copy.setCustomValidity(''));
document.querySelector('#close-sheet').addEventListener('click', () => sheet.close());
editor.addEventListener('submit', event => {
  event.preventDefault();
  const text = copy.value.trim();
  if (!text) {
    copy.setCustomValidity('本文を入力してください。');
    copy.reportValidity();
    return;
  }
  const index = state.candidates.findIndex(post => post.id === editing);
  if (index < 0) return sheet.close();
  const before = state.candidates[index];
  const after = { ...before, text, slot: editor.elements.slot.value, category: editor.elements.category.value };
  const media = readMediaEditor(text);
  if (media) after.media = media;
  else delete after.media;
  recordEdit(before.text, after.text, after.theme);
  state.candidates[index] = after;
  sheet.close();
  if (event.submitter.value === 'post') {
    const row = [...main.querySelectorAll('.row')].find(item => item.dataset.id === after.id);
    decide(row, 'post', after, index);
  } else {
    save();
    render();
    showToast('保存しました');
  }
});

undoButton.addEventListener('click', () => {
  clearTimeout(toastTimer);
  toast.hidden = true;
  undoAction?.();
  undoAction = null;
});

async function init() {
  const url = new URL(location.href);
  if (url.searchParams.get('reset') === '1') {
    state = initialState();
    save();
    url.searchParams.delete('reset');
    history.replaceState(null, '', url);
  } else {
    let local;
    try { local = JSON.parse(localStorage.getItem(key)); } catch { /* Start with server state. */ }
    if (isV2(local)) state = local;
    if (!state && useServer) {
      try {
        const response = await fetch('/api/state');
        const remote = response.ok ? await response.json() : null;
        if (isV2(remote)) state = remote;
      } catch { /* Start with the bundled candidates. */ }
    }
    state ??= initialState();
    const categoriesChanged = migrateCategories(state);
    const brainChanged = migrateBrain(state);
    if (categoriesChanged || brainChanged) save(useServer && state !== local);
  }
  switchTab(tab);
  refreshSchedule();
}

const mediaOptions = document.querySelector('#media-options');
const mediaPrompt = document.querySelector('#media-prompt');
const mediaPreview = document.querySelector('#media-preview');
const previewPages = document.querySelector('#preview-pages');
const thumbnails = document.querySelector('#media-thumbnails');
const lightbox = document.querySelector('#lightbox');
const lightboxPages = document.querySelector('#lightbox-pages');
const saveAllPNG = document.querySelector('#save-all-png');
const mediaPosts = new WeakMap();
let timelineFrame;
let previewTimer;
let originalMediaPost;
let editorVariant = 0;
let previewIndex = 0;
let lightboxPost;
let lightboxIndex = 0;

function mediaHTML(post) {
  if (!post.media) return '';
  const { type, slidesCount } = post.media;
  const count = slidesCount || 1;
  const grid = count === 3 ? ' media-three' : count === 4 ? ' media-four' : '';
  const label = mediaTypes[type];
  const buttons = Array.from({ length: count }, (_, index) => '<button type="button" data-slide="' + index
    + '" aria-label="' + (slidesCount ? label + ' ' + (index + 1) + '枚目' : label) + 'を拡大"></button>').join('');
  const badge = slidesCount ? '<span class="media-badge" aria-hidden="true">スライド ' + count + '枚</span>' : '';
  return '<div class="media' + grid + '">' + buttons + badge + '</div>';
}

function queueMedia(posts) {
  cancelAnimationFrame(timelineFrame);
  const attachments = main.querySelectorAll('.media');
  const attached = posts.filter(post => post.media);
  attachments.forEach((element, index) => mediaPosts.set(element, attached[index]));
  let index = 0;
  function drawNext() {
    const element = attachments[index++];
    if (!element) return;
    if (element.isConnected && !element.closest('[inert]')) {
      const images = mediaImages(mediaPosts.get(element));
      element.querySelectorAll('button').forEach((button, slide) => button.append(copyCanvas(images[slide])));
    }
    if (index < attachments.length) timelineFrame = requestAnimationFrame(drawNext);
  }
  if (attachments.length) timelineFrame = requestAnimationFrame(drawNext);
}

function readMediaEditor(text) {
  const type = editor.elements.mediaType.value;
  if (!type) return undefined;
  const media = { type, prompt: mediaPrompt.value.slice(0, 60), variant: editorVariant };
  if (type === 'slides') {
    media.slidesCount = text === originalMediaPost.text && originalMediaPost.media?.slidesCount
      ? originalMediaPost.media.slidesCount : countSlides(text);
  }
  return media;
}

function currentMediaPost() {
  const text = copy.value.trim();
  return { text, category: editor.elements.category.value, media: readMediaEditor(text) };
}

function updatePages(controls, index, count) {
  controls.hidden = count < 2;
  controls.querySelector('span').textContent = (index + 1) + '/' + count;
  const [prev, next] = controls.querySelectorAll('button');
  prev.disabled = index === 0;
  next.disabled = index >= count - 1;
}

function updatePreview() {
  clearTimeout(previewTimer);
  const post = currentMediaPost();
  mediaOptions.hidden = !post.media;
  if (!post.media) {
    mediaPreview.replaceChildren();
    thumbnails.replaceChildren();
    return;
  }
  document.querySelector('#pattern-number').textContent = 'パターン ' + (editorVariant + 1);
  document.querySelector('#media-tastes').hidden = post.media.type !== 'illustration';
  editor.elements.taste.value = String(editorVariant % 3);
  const images = mediaImages(post);
  const count = images.length;
  previewIndex = Math.min(previewIndex, count - 1);
  mediaPreview.replaceChildren(copyCanvas(images[previewIndex]));
  const focused = thumbnails.contains(document.activeElement);
  thumbnails.replaceChildren();
  if (count > 1) {
    images.forEach((canvas, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.slide = index;
      button.setAttribute('aria-label', 'スライド ' + (index + 1) + '枚目');
      button.setAttribute('aria-pressed', index === previewIndex);
      button.append(copyCanvas(canvas));
      thumbnails.append(button);
    });
    if (focused) thumbnails.children[previewIndex].focus({ preventScroll: true });
  }
  updatePages(previewPages, previewIndex, count);
  saveAllPNG.hidden = count < 2;
}

function resetMediaEditor(post) {
  originalMediaPost = post;
  editor.elements.mediaType.value = post.media?.type || '';
  mediaPrompt.value = post.media?.prompt || '';
  editorVariant = post.media?.variant || 0;
  previewIndex = 0;
  updatePreview();
}

function debouncePreview() {
  clearTimeout(previewTimer);
  if (!mediaOptions.hidden) previewTimer = setTimeout(updatePreview, 250);
}

function showLightboxImage() {
  const images = mediaImages(lightboxPost);
  lightboxIndex = Math.max(0, Math.min(lightboxIndex, images.length - 1));
  document.querySelector('#lightbox-image').replaceChildren(copyCanvas(images[lightboxIndex]));
  updatePages(lightboxPages, lightboxIndex, images.length);
}

function openLightbox(post, index) {
  lightboxPost = post;
  lightboxIndex = index;
  showLightboxImage();
  lightbox.showModal();
}

function downloadPNG(canvas, filename) {
  return new Promise(resolve => {
    canvas.toBlob(blob => {
      if (!blob) return resolve();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}

async function saveMediaPNG(post, index, all = false) {
  if (!post.media) return;
  const images = mediaImages(post);
  const type = post.media.type;
  const selected = Math.min(index, images.length - 1);
  const indexes = all ? images.map((_, i) => i) : [selected];
  for (const i of indexes) {
    const suffix = type === 'slides' ? 'slide-' + (i + 1) : type;
    await downloadPNG(images[i], 'x-post-' + suffix + '.png');
  }
}

main.addEventListener('contextmenu', event => {
  if (event.target.closest('.media')) event.preventDefault();
});
copy.addEventListener('input', debouncePreview);
mediaPrompt.addEventListener('input', debouncePreview);
mediaPrompt.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
});
editor.addEventListener('change', event => {
  const { name, value } = event.target;
  if (name === 'mediaType') {
    previewIndex = 0;
    updatePreview();
  } else if (name === 'taste') {
    const group = Math.floor(editorVariant / 3) * 3;
    editorVariant = group + Number(value);
    if (!Number.isSafeInteger(editorVariant)) editorVariant = Number(value);
    updatePreview();
  } else if (name === 'category' && !mediaOptions.hidden) {
    updatePreview();
  }
});
document.querySelector('#new-pattern').addEventListener('click', () => {
  editorVariant = editorVariant === Number.MAX_SAFE_INTEGER ? 0 : editorVariant + 1;
  updatePreview();
});
sheet.addEventListener('close', () => {
  if (!sheet.open) clearTimeout(previewTimer);
});
thumbnails.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  previewIndex = Number(button.dataset.slide);
  updatePreview();
});
previewPages.addEventListener('click', event => {
  const step = Number(event.target.closest('button')?.dataset.step);
  if (!step) return;
  previewIndex = Math.max(0, previewIndex + step);
  updatePreview();
});
document.querySelector('#save-png').addEventListener('click', () => saveMediaPNG(currentMediaPost(), previewIndex));
saveAllPNG.addEventListener('click', () => saveMediaPNG(currentMediaPost(), previewIndex, true));
lightboxPages.addEventListener('click', event => {
  const step = Number(event.target.closest('button')?.dataset.step);
  if (!step) return;
  lightboxIndex += step;
  showLightboxImage();
});
lightbox.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  lightboxIndex += event.key === 'ArrowLeft' ? -1 : 1;
  showLightboxImage();
});
lightbox.addEventListener('click', event => {
  if (event.target === lightbox) lightbox.close();
});
document.querySelector('#close-lightbox').addEventListener('click', () => lightbox.close());
document.querySelector('#lightbox-save').addEventListener('click', () => saveMediaPNG(lightboxPost, lightboxIndex));
lightbox.addEventListener('close', () => {
  if (lightbox.open) return;
  document.querySelector('#lightbox-image').replaceChildren();
  lightboxPost = null;
});

init();
