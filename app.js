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
const MAX_IMAGES = 20;
// The Node server (server.js on port 3200) is the only host with /api/state.
// On static hosts (GitHub Pages etc.) skip /api calls and use localStorage only.
const useServer = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '3200';
const widths = { right: 156, replyRight: 234, left: 82 };
const replyLabels = { reply: 'リプ', quote: '引用' };
const endings = ['でした', 'ました', 'です', 'ます', 'した', 'だった', 'だ', 'よ', 'ね'];
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const toast = document.querySelector('#toast');
const undoButton = document.querySelector('#undo');
const sheet = document.querySelector('#sheet');
const editor = document.querySelector('#editor');
const replyMode = document.querySelector('#reply-mode');
const copy = document.querySelector('#copy');
const categoryFilter = document.querySelector('#category-filter');
const replyFilter = document.querySelector('#reply-filter');
const replyCount = document.querySelector('#reply-count');
let selectedCategory = '';
let selectedReplyFilter = 'all';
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
let serverQueue = Promise.resolve();
let mediaDB;
let savingPost = false;
let ready = false;
let undoImages = [];

categoryFilter.innerHTML = ['', ...categories].map(category =>
  '<button type="button" data-category="' + category + '" aria-pressed="false">' + (category || 'すべて') + '</button>'
).join('');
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
      return !draft || post.text !== draft[1] || post.media || post.images?.length || post.slot !== undefined
        || post.category !== themeCategories[draft[0]];
    }),
  ];
  value.brainVersion = brainVersion;
  value.brain = { ...initialBrain(), ...value.brain };
  return true;
}

function initialReplies() {
  return [
    ['reply', '商談メモのミナ', '@fable_sales_mina',
      '営業でAIを使いたいんですが、最初にどの作業から試すといいですか？',
      '20代のうちにAIと営業を経験して、課金してでも知見を貯める',
      '僕なら商談後の振り返りから始めます。次に何を聞くか一緒に整理するだけでも、使いどころが見えてきます。'],
    ['reply', '小さなチームのハル', '@fable_team_haru',
      'やりたい人に手を挙げてもらって、誰も手を挙げなかった仕事はどうしてますか？',
      '任せる仕事の中身を先に見せ、やりたい人に手を挙げてもらう',
      'まず、何を任せたいのか伝わってるか見直します。それでも必要な仕事なら、期限や負担も含めて相談しますね。'],
    ['reply', '練習中のソウ', '@fable_sales_sou',
      '件数だけ追ってた時より、先輩に商談後の感想を聞くようになってから手応えがあります。',
      '営業は量をこなしながら、仲間のフィードバックで質を上げる',
      '振り返る相手がいると、次に試すことが見えますよね。量をやった分だけ、その違いにも気づきやすくなると思います。'],
    ['reply', '現場ノートのユイ', '@fable_field_yui',
      '専門家に大丈夫と言われていたなら、現場の違和感は誰が拾うんですか？',
      '業務委託の運用を見直し、希望者の正社員化も含めて組織を直す',
      '現場の実態を確認するのも、経営側の仕事やと思ってます。引っかかったことを言える場も含めて見直したいです。'],
    ['quote', 'しごと帳のナギ', '@fable_work_nagi',
      '買収に限らず、責任者が替わったときに取引先との関係を誰がつなげるかって大事だと思う。',
      '会社を買うときは、事業を支える人が参画後も担える役割から見る',
      'その視点は大事ですね。数字を作ってきた関係が誰に支えられてるか、引き継いだあとまで考えておきたいです。'],
    ['quote', '家計ノートのトワ', '@fable_budget_towa',
      '格上にお金を払うって、払える人ほど有利ってだけでは？',
      '20代の自分に効いたのは、格上の人から学ぶ機会にお金を使うこと',
      '使える金額には差がありますよね。僕の場合は、何を聞いてそのあと何を試すかを決めてから払った方が、学びが残りました。'],
    ['quote', '夕方ノートのリツ', '@fable_evening_ritsu',
      '寄付の話で、受け入れてくれたスタッフへの感謝まで書いてあったのが印象に残った。',
      '育った児童養護施設へ会社として寄付し、若者の未来にお金を回す',
      '読んでくれてありがとうございます。会社で続けていくなら、普段の仕事を支えてくれてる人への感謝は忘れたくないです。'],
    ['quote', '週報を書くアオ', '@fable_weekly_ao',
      '社長がまず動くという話、目標を掲げる会議の最後に「今週、自分がやること」まで決めると現場でも使えそう。',
      '大きな目標を掲げるなら、まず社長がその言葉にふさわしい行動をする',
      '今週やることまで落とすの、いいですね。自分が何をやったか、次の週に話せるところまでやりたいです。'],
  ].map(([kind, author, handle, body, target, text]) => ({
    id: 'reaction-' + Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
    kind, author, handle, body, target, text, slot: '', images: [],
  }));
}

function initialState() {
  return {
    version: 2,
    serial: 0,
    candidates: initialBrainPosts(),
    replies: initialReplies(),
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
    if (typeof item.id === 'string' && typeof item.text === 'string' && !replyLabels[item.kind] && !categories.includes(item.category)) {
      item.category = inferCategory(item);
      changed = true;
    }
    for (const child of Object.values(item)) visit(child);
  }
  visit(value);
  return changed;
}

function statePosts(value) {
  return [...value.candidates, ...(value.replies || []), ...value.posted.map(entry => entry?.post)].filter(Boolean);
}

function openMediaDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('xswipe_media_v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
    request.onblocked = request.onerror = reject;
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function mediaTransaction(mode, run) {
  return new Promise((resolve, reject) => {
    const transaction = mediaDB.transaction('images', mode);
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onabort = () => reject(transaction.error);
    const result = run(transaction.objectStore('images'));
  });
}

async function restoreImages(value, readServer) {
  let stored = new Map();
  try {
    const entries = await mediaTransaction('readonly', store => store.getAll());
    stored = new Map(entries.map(image => [image.id, image.dataUrl]));
  } catch { /* Embedded images also work without IndexedDB. */ }

  const posts = statePosts(value);
  const missing = posts.some(post => Array.isArray(post.images) && post.images.some(image =>
    validImage(image) && !imageURL.test(image.dataUrl) && !imageURL.test(stored.get(image.id))));
  let changed = false;
  if (missing && readServer) {
    const remote = await loadServerState();
    if (remote) {
      for (const post of statePosts(remote)) {
        for (const image of post.images || []) {
          if (validImage(image) && imageURL.test(image.dataUrl) && !imageURL.test(stored.get(image.id))) {
            stored.set(image.id, image.dataUrl);
            changed = true;
          }
        }
      }
    }
  }

  for (const post of posts) {
    const legacy = Object.hasOwn(post, 'media');
    if (!legacy && !Object.hasOwn(post, 'images')) continue;
    const previous = post.images;
    const images = Array.isArray(previous) ? previous.filter(validImage).slice(0, MAX_IMAGES) : [];
    for (const image of images) {
      if (imageURL.test(image.dataUrl)) changed = true;
      else image.dataUrl = stored.get(image.id);
    }
    post.images = images.filter(image => imageURL.test(image.dataUrl));
    if (legacy || !Array.isArray(previous) || post.images.length !== previous.length) changed = true;
    delete post.media;
  }
  return changed;
}

function queueStorage(work) {
  const pending = saveQueue.then(() => navigator.locks
    ? navigator.locks.request(key, work) : work());
  saveQueue = pending.catch(() => {});
  return pending;
}

function cleanMedia(retainedImages = []) {
  if (!mediaDB) return;
  queueStorage(async () => {
    const saved = JSON.parse(localStorage.getItem(key));
    if (!isV2(saved)) return;
    const ids = new Set([...statePosts(saved).flatMap(post => post.images || []),
      ...(imageDraft?.images || []), ...undoImages, ...retainedImages].map(image => image.id));
    await mediaTransaction('readwrite', store => {
      const cursor = store.openKeyCursor();
      cursor.onsuccess = () => {
        if (!cursor.result) return;
        if (!ids.has(cursor.result.primaryKey)) store.delete(cursor.result.primaryKey);
        cursor.result.continue();
      };
    });
  }).catch(() => {});
}

async function loadServerState() {
  try {
    const response = await fetch('/api/state');
    const remote = response.ok ? await response.json() : null;
    if (isV2(remote)) return remote;
  } catch { /* Continue with browser or bundled data. */ }
}

const capacityMessage = '保存容量がいっぱいです。画像を減らしてください';

async function save(syncServer = useServer, retainedImages = []) {
  const snapshot = structuredClone(state);
  try {
    await queueStorage(async () => {
      const posts = statePosts(snapshot);
      let localBody;
      try {
        await mediaTransaction('readwrite', store => {
          for (const post of posts) {
            for (const { id, dataUrl } of post.images || []) store.put({ id, dataUrl });
          }
        });
        localBody = JSON.stringify(snapshot, (field, value) => field === 'images' && Array.isArray(value)
          ? value.map(({ id, source, prompt }) => ({ id, source, prompt })) : value);
      } catch {
        localBody = JSON.stringify(snapshot);
      }
      localStorage.setItem(key, localBody);
    });
  } catch (error) {
    const message = error.name === 'QuotaExceededError' ? capacityMessage : 'この端末に保存できませんでした';
    if (sheet.open) imageNotice(message);
    else showToast(message);
    return false;
  }
  if (syncServer) {
    serverQueue = serverQueue.then(async () => {
      const response = await fetch('/api/state', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw new Error();
    }).catch(() => {
      // Keep the undo available if the browser save succeeded.
      if (!undoAction) showToast('サーバーに保存できませんでした。この端末には保存されています');
    });
  }
  cleanMedia(retainedImages);
  return true;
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
    + '<p class="copy">' + escapeHTML(post.text) + '</p>' + postTags(post) + attachmentHTML(post) + quote + '</div></div></article>';
}

function replyBadge(kind) {
  return '<span class="reply-kind reply-kind-' + kind + '">' + replyLabels[kind] + '</span>';
}

function originHTML(origin, kind) {
  return '<blockquote class="reply-origin"><div class="byline">' + (kind ? replyBadge(kind) : '')
    + '<strong>' + escapeHTML(origin.author) + '</strong><span class="handle">' + escapeHTML(origin.handle)
    + '</span></div><p class="copy">' + escapeHTML(origin.body) + '</p>'
    + '<p class="reply-context">@koki_komai の『' + escapeHTML(origin.target) + '』へ</p></blockquote>';
}

function replyActionHTML(kind, className) {
  const label = replyLabels[kind];
  return '<button type="button" class="' + className + '" data-action="' + kind
    + '" aria-label="' + label + 'で返す">' + label + '</button>';
}

function replyRowHTML(post) {
  const isReply = post.kind === 'reply';
  const alternate = isReply ? 'quote' : 'reply';
  const handle = escapeHTML('@' + post.handle.replace(/^@+/, ''));
  const avatarColor = Array.from(post.handle).reduce((sum, char) => sum + char.codePointAt(0), 0) % 6;
  const origin = '<div class="incoming-post' + (isReply ? ' thread-origin' : ' quoted-origin') + '">'
    + '<span class="avatar avatar-c' + avatarColor + '" aria-hidden="true">'
    + escapeHTML(Array.from(post.author.trim())[0] || '?') + '</span>'
    + '<div class="post-body"><div class="byline"><strong>' + escapeHTML(post.author)
    + '</strong><span class="handle">' + handle + '</span></div>'
    + '<p class="copy">' + escapeHTML(post.body) + '</p></div></div>';
  const modeNote = post.mode === alternate
    ? '<p class="reply-context reply-mode-note">返し方: ' + replyLabels[alternate] + 'で返す予定</p>' : '';

  return '<article class="row reply-row" data-id="' + escapeHTML(post.id) + '" data-kind="' + post.kind + '">'
    + '<div class="row-bg"><div class="reveal reveal-left" inert>'
    + replyActionHTML(post.kind, 'reply-publish')
    + replyActionHTML(alternate, 'quote-publish')
    + '<button type="button" class="reply-edit" data-action="edit" aria-label="返答案を編集">編集</button></div>'
    + '<div class="reveal reveal-right" inert>'
    + '<button type="button" class="reply-dismiss" data-action="dismiss" aria-label="返答案をボツにする">ボツ</button></div></div>'
    + '<div class="row-fg" tabindex="0">' + (isReply ? origin : '')
    + '<div class="reply-draft"><span class="avatar" aria-hidden="true">康</span>'
    + '<div class="post-body"><div class="byline"><strong>康樹</strong><span class="handle">@koki_komai</span></div>'
    + (isReply ? '<p class="reply-context">返信先: ' + handle + '</p>' : '')
    + '<p class="copy">' + escapeHTML(post.text) + '</p>' + modeNote
    + attachmentHTML(post) + (isReply ? '' : origin) + '</div></div></div></article>';
}

function postedHTML({ post, kind = post.kind, origin = post.origin }) {
  const reaction = kind === 'reply' || kind === 'quote';
  const context = reaction && origin
    ? '<p class="reply-context">' + escapeHTML(origin.handle) + (kind === 'reply' ? ' へのリプ' : ' の投稿を引用') + '</p>'
    : '';
  return '<article class="posted">' + (reaction ? replyBadge(kind) + context : '')
    + '<p>' + escapeHTML(post.text) + '</p>' + (reaction ? '' : postTags(post)) + attachmentHTML(post)
    + (reaction && origin ? originHTML(origin) : '') + '</article>';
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
  const candidatePosts = state.posted.filter(({ post, kind }) => !kind && !post.kind);
  const accepted = candidatePosts.map(({ post }) => ({
    theme: post.theme, length: length(post.text), endings: endingCounts(post.text), removed: [], weight: 1,
  }));
  const adopted = new Map(categories.map(category => [category, 0]));
  for (const { post } of candidatePosts) {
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
  while (savingPost) await new Promise(resolve => setTimeout(resolve, 20));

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
  updateReplyCount();
  replyFilter.hidden = tab !== 'replies';
  for (const button of replyFilter.children) {
    button.setAttribute('aria-pressed', button.dataset.replyFilter === selectedReplyFilter);
  }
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
  } else if (tab === 'replies') {
    visiblePosts = state.replies.filter(post => selectedReplyFilter === 'all' || post.kind === selectedReplyFilter);
    main.innerHTML = visiblePosts.map(replyRowHTML).join('') || (state.replies.length
      ? '<p class="empty">この種類の未処理の反応はありません</p>'
      : '<div class="empty"><p>届いた反応はすべて処理しました</p>'
        + '<button type="button" class="publish" data-action="reload-replies">新しい届いた反応を読み込む</button></div>');
  } else if (tab === 'posted') {
    const posts = state.posted.filter(entry => entry.at <= Date.now()).slice().reverse();
    visiblePosts = posts.map(({ post }) => post);
    main.innerHTML = posts.map(postedHTML).join('')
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
      + '<button type="button" class="publish" data-action="generate">学習を反映して新しい案を3本つくる</button></section>' + brainHTML()
      + '<details class="ai-settings learn-ai-settings" id="ai-settings"></details>';
  }
  renderAttachments(visiblePosts);
  const settings = main.querySelector('#ai-settings');
  if (settings) mountAISettings(settings);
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

function updateReplyCount() {
  replyCount.textContent = state.replies.length;
  replyCount.hidden = !state.replies.length;
}

function rightWidth(row) {
  return row.classList.contains('reply-row') ? widths.replyRight : widths.right;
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
  if (lightbox.open || !event.isPrimary || event.button !== 0 || gesture) return;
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
  const offset = Math.max(-widths.left, Math.min(rightWidth(current.row), current.base + dx));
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

  const width = offset > 0 ? rightWidth(row) : widths.left;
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
  undoImages = [];
  cleanMedia();
  document.querySelector('#notice').textContent = message;
  undoButton.textContent = label || '';
  undoButton.hidden = !action;
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    undoAction = null;
    undoImages = [];
    cleanMedia();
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

function animateRemoval(row) {
  const height = row.getBoundingClientRect().height;
  row.inert = true;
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
}

async function decide(row, action, post, index, isReply) {
  const rejected = action === 'reject' || action === 'dismiss';
  const list = isReply ? state.replies : state.candidates;
  const [removed] = list.splice(index, 1);
  let published = post;
  if (isReply && !rejected) {
    const { id, text, slot, images, author, handle, body, target } = post;
    published = { id, theme: 0, text, slot, images, kind: action, origin: { author, handle, body, target } };
  }
  const entry = rejected ? null : { post: published, at: nextTime(post.slot) };
  if (entry) state.posted.push(entry);
  if (!await save(useServer, removed.images)) {
    cleanMedia();
    if (entry) state.posted.pop();
    list.splice(index, 0, removed);
    return false;
  }
  if (row) animateRemoval(row);
  openRow = null;
  updateReplyCount();
  refreshSchedule();
  const message = rejected ? 'ボツにしました' : isReply ? replyLabels[action] + 'しました'
    : post.slot ? post.slot + 'に予約しました' : '投稿しました';
  showToast(message, rejected ? '元に戻す' : '取り消す', async () => {
    if (entry) state.posted.splice(state.posted.indexOf(entry), 1);
    list.splice(index, 0, removed);
    if (!await save()) {
      list.splice(index, 1);
      if (entry) state.posted.push(entry);
    }
    refreshSchedule();
    render();
  });
  undoImages = removed.images || [];
  return true;
}

document.addEventListener('pointerdown', startPointer);
window.addEventListener('pointermove', movePointer, { passive: false });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  window.addEventListener(type, finishPointer);
}

for (const type of ['click', 'submit', 'change', 'cancel', 'paste']) {
  document.addEventListener(type, event => {
    if (ready && !savingPost) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

function updateReplyPublish(mode) {
  editor.querySelector('button[value="reply"]').hidden = mode !== 'reply';
  editor.querySelector('button[value="quote"]').hidden = mode !== 'quote';
}

replyMode.addEventListener('change', event => updateReplyPublish(event.target.value));

document.addEventListener('click', async event => {
  if (dragged && event.detail) {
    dragged = false;
    event.preventDefault();
    return;
  }
  const button = event.target.closest('button');
  const action = button?.dataset.action;
  const row = event.target.closest('.row');
  const attachment = button?.closest('.attachments');
  if (!action || row !== openRow?.row) closeRow();
  if (attachment) {
    if (!row?.inert) openLightbox(attachmentImages.get(attachment), Number(button.dataset.imageIndex));
    return;
  }
  if (button?.dataset.tab) switchTab(button.dataset.tab);
  if (button?.parentElement === categoryFilter && button.dataset.category !== selectedCategory) {
    selectedCategory = button.dataset.category;
    render();
    window.scrollTo(0, 0);
  }
  if (button?.parentElement === replyFilter && button.dataset.replyFilter !== selectedReplyFilter) {
    selectedReplyFilter = button.dataset.replyFilter;
    render();
    window.scrollTo(0, 0);
  }
  if (action === 'reload-replies' && !state.replies.length) {
    savingPost = true;
    state.replies = initialReplies();
    try {
      if (await save()) {
        selectedReplyFilter = 'all';
        render();
        showToast('届いた反応を読み込みました');
      } else {
        state.replies = [];
      }
    } finally { savingPost = false; }
  }
  if (action === 'generate') generate();
  if (!row || !action || row.inert) return;
  const isReply = row.classList.contains('reply-row');
  const list = isReply ? state.replies : state.candidates;
  const index = list.findIndex(post => post.id === row.dataset.id);
  if (index < 0) return;
  const post = list[index];
  if (action === 'edit') {
    closeRow();
    editing = { id: post.id, isReply };
    document.querySelector('#edit-label').textContent = isReply ? '返答案を編集' : '本文を編集';
    editor.querySelector('[value="post"]').hidden = isReply;
    replyMode.hidden = !isReply;
    replyMode.disabled = !isReply;
    const mode = isReply ? post.mode ?? post.kind : '';
    if (isReply) editor.elements.replyMode.value = mode;
    updateReplyPublish(mode);
    editor.querySelector('[value="save"]').textContent = isReply ? '下書き保存' : '保存';
    copy.value = post.text;
    copy.setCustomValidity('');
    editor.elements.slot.value = post.slot || '';
    resetImageEditor(post);
    sheet.showModal();
    sheet.scrollTop = 0;
  } else {
    savingPost = true;
    try { await decide(row, action, post, index, isReply); } finally { savingPost = false; }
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
  const offset = event.key === 'ArrowRight' ? rightWidth(row) : -widths.left;
  reveal(row, offset);
  row.querySelector(offset > 0 ? '.reveal-left button' : '.reveal-right button').focus();
});

copy.addEventListener('input', () => copy.setCustomValidity(''));
document.querySelector('#close-sheet').addEventListener('click', () => sheet.close());
editor.addEventListener('submit', async event => {
  event.preventDefault();
  const text = copy.value.trim();
  if (!text) {
    copy.setCustomValidity('本文を入力してください。');
    copy.reportValidity();
    return;
  }
  const { id, isReply } = editing;
  const list = isReply ? state.replies : state.candidates;
  const index = list.findIndex(post => post.id === id);
  if (index < 0) return sheet.close();
  const before = list[index];
  const draft = imageDraft;
  if (draft.uploading || draft.controller) {
    imageNotice('画像の追加が終わってから保存してください');
    return;
  }
  const after = { ...before, text, slot: editor.elements.slot.value, images: draft.images };
  const action = event.submitter?.value;
  const publish = isReply ? action === 'reply' || action === 'quote' : action === 'post';
  if (isReply && !publish) after.mode = editor.elements.replyMode.value;
  const editCount = state.edits.length;
  if (!isReply) recordEdit(before.text, after.text, after.theme);
  list[index] = after;
  const row = [...main.querySelectorAll('.row')].find(item => item.dataset.id === after.id);
  savingPost = true;
  let saved;
  try { saved = await (publish ? decide(row, action, after, index, isReply) : save()); }
  finally { savingPost = false; }
  if (!saved) {
    list[index] = before;
    state.edits.length = editCount;
    const savedIds = new Set((before.images || []).map(image => image.id));
    draft.images = draft.images.filter(image => savedIds.has(image.id));
    renderImageEditor();
    cleanMedia();
    return;
  }
  sheet.close();
  if (!publish) {
    render();
    showToast(isReply ? '下書きを保存しました' : '保存しました');
  }
});

undoButton.addEventListener('click', async () => {
  clearTimeout(toastTimer);
  toast.hidden = true;
  savingPost = true;
  try { await undoAction?.(); }
  finally {
    undoAction = null;
    undoImages = [];
    savingPost = false;
    cleanMedia();
  }
});

async function init() {
  try { mediaDB = await openMediaDB(); } catch { /* Use localStorage for image data. */ }
  const url = new URL(location.href);
  if (url.searchParams.get('reset') === '1') {
    state = initialState();
    await save();
    url.searchParams.delete('reset');
    history.replaceState(null, '', url);
  } else {
    let local;
    try { local = JSON.parse(localStorage.getItem(key)); } catch { /* Start with server state. */ }
    if (isV2(local)) state = local;
    if (!state && useServer) state = await loadServerState();
    const loaded = state;
    state ??= initialState();
    const categoriesChanged = migrateCategories(state);
    const brainChanged = migrateBrain(state);
    const repliesChanged = !Array.isArray(state.replies);
    if (repliesChanged) state.replies = initialReplies();
    const imagesChanged = await restoreImages(state, useServer && state === local);
    if (categoriesChanged || brainChanged || repliesChanged || imagesChanged || (loaded && state !== local)) {
      await save(useServer && state !== local && (categoriesChanged || brainChanged || repliesChanged));
    }
  }
  switchTab(tab);
  refreshSchedule();
  ready = true;
  cleanMedia();
}

const imageURL = /^data:image\/(jpeg|png|webp);base64,[a-z\d+/]+={0,2}$/i;
const attachmentImages = new WeakMap();
const imageList = document.querySelector('#image-list');
const imageFile = document.querySelector('#image-file');
const aiPrompt = document.querySelector('#ai-prompt');
const aiGenerate = document.querySelector('#ai-generate');
const copyFallback = document.querySelector('#ai-copy-fallback');
const editSettings = document.querySelector('#ai-settings-edit');
const lightbox = document.querySelector('#lightbox');
const lightboxPages = document.querySelector('#lightbox-pages');
const lightboxSave = document.querySelector('#lightbox-save');
const aiStorage = 'xswipe_ai';
const openAIURL = 'https://api.openai.com/v1/images/generations';
const geminiURL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const geminiGenerationURL = /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/?#]+:generateContent$/;
const aiModels = {
  openai: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst',
    'gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1-mini'],
  gemini: ['gemini-nano-banana-3', 'gemini-3-pro-image', 'gemini-nano-banana-2.1',
    'gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image'],
};
const modelID = /^[a-zA-Z0-9._-]{1,100}$/;
const imageLimit = '画像は最大' + MAX_IMAGES + '枚までです';
const aiExamples = [
  ['図解にまとめる', 'この投稿の要点を、白背景・青のアクセントで、見出しと3つのポイントが一目でわかる図解1枚にまとめてください。'],
  ['比較図にする', 'この投稿の内容を『Before / After』の2列の比較図にして、違いが一目でわかるようにしてください。'],
  ['イラストにする', 'この投稿の雰囲気に合う、親しみやすいフラットなイラスト1枚にしてください。文字は入れないでください。'],
  ['3枚のスライドにする', 'この投稿を、1枚目が表紙・2枚目と3枚目が要点の、シンプルなスライド画像3枚にまとめてください。'],
];
let imageDraft;
let lightboxImages;
let lightboxIndex;

function validImage(image) {
  return image && typeof image.id === 'string' && (image.source === 'upload' || image.source === 'ai');
}

function attachmentHTML(post) {
  return post.images?.length ? '<div class="attachments attachments-' + Math.min(post.images.length, 4) + '"></div>' : '';
}

function imageElement(image, index) {
  const img = document.createElement('img');
  img.alt = '添付画像 ' + (index + 1);
  img.draggable = false;
  img.src = image.dataUrl;
  return img;
}

function imagePreview(image, index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'image-preview';
  button.dataset.imageIndex = index;
  button.append(imageElement(image, index));
  return button;
}

function renderAttachments(posts) {
  const attached = posts.filter(post => post.images?.length);
  main.querySelectorAll('.attachments').forEach((grid, index) => {
    const images = attached[index].images;
    attachmentImages.set(grid, images);
    const previews = images.slice(0, 4).map(imagePreview);
    if (images.length > 4) {
      const extra = images.length - 4;
      const badge = document.createElement('span');
      badge.className = 'image-more';
      badge.textContent = '+' + extra;
      badge.setAttribute('aria-hidden', 'true');
      previews[3].setAttribute('aria-label', 'ほか' + extra + '枚');
      previews[3].append(badge);
    }
    grid.append(...previews);
  });
}

function imageNotice(message) {
  const notice = document.querySelector('#image-notice');
  notice.hidden = !message;
  notice.textContent = message;
}

function renderImageEditor() {
  const { images, controller } = imageDraft;
  document.querySelector('#image-count').textContent = images.length + '/' + MAX_IMAGES + '枚';
  imageList.replaceChildren(...images.map((image, index) => {
    const thumb = document.createElement('div');
    thumb.className = 'image-thumb';
    const preview = imagePreview(image, index);
    preview.addEventListener('click', () => openLightbox(images, index));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'image-remove';
    remove.setAttribute('aria-label', '画像を削除');
    const mark = document.createElement('span');
    mark.textContent = '×';
    remove.append(mark);
    remove.addEventListener('click', () => {
      images.splice(index, 1);
      imageNotice('');
      renderImageEditor();
    });
    thumb.append(preview, remove);
    return thumb;
  }));
  if (!images.length) {
    const empty = document.createElement('p');
    empty.className = 'image-hint';
    empty.textContent = 'まだ画像がありません';
    imageList.append(empty);
  }
  aiGenerate.disabled = Boolean(controller);
  aiGenerate.setAttribute('aria-busy', Boolean(controller));
  aiGenerate.textContent = controller ? '生成中…' : 'AIで画像を生成';
}

function resetImageEditor(post) {
  imageDraft?.controller?.abort();
  imageDraft = { images: [...(post.images || [])], uploading: false, controller: null };
  imageFile.value = '';
  aiPrompt.value = '';
  copyFallback.hidden = true;
  copyFallback.value = '';
  editSettings.open = false;
  refreshAISettings(editSettings);
  imageNotice('');
  renderImageEditor();
}

function updateLightbox() {
  lightboxIndex = Math.max(0, Math.min(lightboxIndex, lightboxImages.length - 1));
  const image = lightboxImages[lightboxIndex];
  document.querySelector('#lightbox-image').replaceChildren(imageElement(image, lightboxIndex));
  lightboxPages.hidden = lightboxImages.length < 2;
  lightboxPages.querySelector('span').textContent = (lightboxIndex + 1) + ' / ' + lightboxImages.length;
  lightboxPages.querySelector('[data-step="-1"]').disabled = lightboxIndex === 0;
  lightboxPages.querySelector('[data-step="1"]').disabled = lightboxIndex === lightboxImages.length - 1;
  lightboxSave.href = image.dataUrl;
  const extension = imageURL.exec(image.dataUrl)[1].toLowerCase();
  lightboxSave.download = '添付画像-' + (lightboxIndex + 1) + '.' + extension;
}

function openLightbox(images, index) {
  lightboxImages = images;
  lightboxIndex = index;
  updateLightbox();
  lightbox.showModal();
}

lightboxPages.addEventListener('click', event => {
  const step = Number(event.target.closest('button')?.dataset.step);
  if (!step) return;
  lightboxIndex += step;
  updateLightbox();
});
lightbox.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  lightboxIndex += event.key === 'ArrowLeft' ? -1 : 1;
  updateLightbox();
});
const lightboxImage = document.querySelector('#lightbox-image');
let lightboxSwipe;
lightboxImage.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  lightboxSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  lightboxImage.setPointerCapture(event.pointerId);
});
lightboxImage.addEventListener('pointerup', event => {
  if (lightboxSwipe?.id !== event.pointerId) return;
  const dx = event.clientX - lightboxSwipe.x;
  const dy = event.clientY - lightboxSwipe.y;
  lightboxSwipe = null;
  if (Math.abs(dx) < 35 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
  lightboxIndex -= Math.sign(dx);
  updateLightbox();
});
lightboxImage.addEventListener('lostpointercapture', () => { lightboxSwipe = null; });
lightbox.addEventListener('click', event => {
  if (event.target === lightbox) lightbox.close();
});
document.querySelector('#close-lightbox').addEventListener('click', () => lightbox.close());
lightbox.addEventListener('close', () => {
  if (lightbox.open) return;
  document.querySelector('#lightbox-image').replaceChildren();
  lightboxSave.removeAttribute('href');
  lightboxImages = null;
});

async function compressImage(input) {
  const url = typeof input === 'string' ? input : URL.createObjectURL(input);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1080 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    if (typeof input !== 'string') URL.revokeObjectURL(url);
  }
}

function activeDraft(draft) {
  return sheet.open && draft === imageDraft;
}

function appendImage(draft, dataUrl, source, prompt) {
  if (!activeDraft(draft)) return false;
  if (draft.images.length >= MAX_IMAGES) {
    imageNotice(source === 'ai' ? imageLimit + '。×で削除してください' : imageLimit);
    return false;
  }
  draft.images.push({ id: crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
    dataUrl, source, ...(source === 'ai' ? { prompt } : {}) });
  renderImageEditor();
  return true;
}

async function addFiles(files) {
  const draft = imageDraft;
  if (draft.uploading) {
    imageNotice('画像の読み込みが終わってから、もう一度追加してください');
    return;
  }
  draft.uploading = true;
  imageNotice('');
  const messages = new Set();
  try {
    for (const file of files) {
      if (!activeDraft(draft)) return;
      if (draft.images.length >= MAX_IMAGES) {
        messages.add(imageLimit);
        break;
      }
      if (!file.type.startsWith('image/')) {
        messages.add('写真や画像のファイルを選んでください');
        continue;
      }
      try {
        const dataUrl = await compressImage(file);
        if (!appendImage(draft, dataUrl, 'upload')) {
          messages.add(imageLimit);
          break;
        }
      } catch {
        messages.add('画像を読み込めませんでした。別の画像をお試しください');
      }
    }
  } finally {
    draft.uploading = false;
    if (activeDraft(draft) && messages.size) imageNotice([...messages].join('。'));
  }
}

document.querySelector('#choose-images').addEventListener('click', () => imageFile.click());
imageFile.addEventListener('change', () => {
  const files = [...imageFile.files];
  imageFile.value = '';
  if (sheet.open && files.length) addFiles(files);
});
document.addEventListener('paste', event => {
  if (!sheet.open || lightbox.open) return;
  const items = [...(event.clipboardData?.items || [])].filter(item => item.type.startsWith('image/'));
  if (!items.length) return;
  event.preventDefault();
  const files = items.map(item => item.getAsFile()).filter(Boolean);
  if (files.length) addFiles(files);
  else imageNotice('貼り付けた画像を読み込めませんでした');
});
sheet.addEventListener('close', () => {
  if (sheet.open) return;
  imageDraft?.controller?.abort();
  imageDraft = null;
  cleanMedia();
  imageList.replaceChildren();
  refreshAISettings(editSettings);
});

function savedModel(settings, provider) {
  const model = settings?.models?.[provider];
  return typeof model === 'string' && modelID.test(model) ? model : aiModels[provider][0];
}

function displayModelOptions(details, provider, model) {
  const select = details.querySelector('.ai-model');
  const custom = details.querySelector('.ai-custom-model');
  const models = aiModels[provider];
  select.replaceChildren(...models.map(id => new Option(id, id)), new Option('カスタム（モデル名を入力）', ''));
  select.value = models.includes(model) ? model : '';
  custom.value = select.value ? '' : model;
  custom.closest('label').hidden = Boolean(select.value);
}

function readAISettings() {
  try {
    const settings = JSON.parse(localStorage.getItem(aiStorage));
    if (['openai', 'gemini'].includes(settings?.provider) && typeof settings.key === 'string' && settings.key) return settings;
  } catch { /* Treat unavailable settings as empty. */ }
  return null;
}

function refreshAISettings(details) {
  const settings = readAISettings();
  const provider = settings?.provider || 'openai';
  details.querySelector('input[value="' + provider + '"]').checked = true;
  displayModelOptions(details, provider, savedModel(settings, provider));
  details.querySelector('.ai-key').value = '';
  details.querySelector('.ai-key-status').textContent = settings
    ? '保存済み（末尾4文字 ****' + (settings.key.length > 4 ? settings.key.slice(-4) : '****') + '）' : '';
  details.querySelector('[data-key-action="delete"]').disabled = !settings;
}

function mountAISettings(details) {
  details.append(document.querySelector('#ai-settings-template').content.cloneNode(true));
  refreshAISettings(details);
  const input = details.querySelector('.ai-key');
  const select = details.querySelector('.ai-model');
  const custom = details.querySelector('.ai-custom-model');
  details.addEventListener('change', event => {
    if (event.target.name === 'ai-provider') {
      const provider = event.target.value;
      displayModelOptions(details, provider, savedModel(readAISettings(), provider));
    } else if (event.target === select) {
      custom.closest('label').hidden = Boolean(select.value);
      if (!select.value) custom.focus();
    }
  });
  details.addEventListener('keydown', event => {
    if (![input, custom].includes(event.target) || event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    details.querySelector('[data-key-action="save"]').click();
  });
  details.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.keyAction;
    if (!action) return;
    const status = details.querySelector('.ai-key-status');
    const settings = readAISettings();
    const provider = details.querySelector('input[name="ai-provider"]:checked').value;
    const keyValue = input.value.trim() || (settings?.provider === provider ? settings.key : '');
    const model = select.value || custom.value;
    if (action === 'save' && !modelID.test(model)) {
      status.textContent = 'モデルIDは半角英数字と . - _ のみで、1〜100文字で入力してください';
      custom.focus();
      return;
    }
    if (action === 'save' && !keyValue) {
      status.textContent = '接続キーを入力してください';
      input.focus();
      return;
    }
    try {
      if (action === 'delete') {
        localStorage.removeItem(aiStorage);
      } else {
        const models = { openai: savedModel(settings, 'openai'), gemini: savedModel(settings, 'gemini') };
        models[provider] = model;
        localStorage.setItem(aiStorage, JSON.stringify({ provider, key: keyValue, models }));
      }
      document.querySelectorAll('.ai-settings').forEach(refreshAISettings);
      if (action === 'delete') status.textContent = '接続キーを削除しました';
    } catch {
      status.textContent = 'この端末のブラウザに接続設定を保存できませんでした';
    }
  });
}

function buildPrompt(text, instruction) {
  return '次のX投稿の内容を、指示どおりの画像にしてください。\n\n【投稿の本文】\n' + text
    + '\n\n【画像への指示】\n' + instruction + '\n\n画像内の日本語は読みやすく正確に。';
}

for (const [label, example] of aiExamples) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'edit';
  chip.textContent = label;
  chip.addEventListener('click', () => { aiPrompt.value = example; });
  document.querySelector('#ai-examples').append(chip);
}

document.querySelector('#ai-copy-prompt').addEventListener('click', async () => {
  const draft = imageDraft;
  const instruction = aiPrompt.value.trim();
  if (!instruction) return imageNotice('指示を入れてください');
  const prompt = buildPrompt(copy.value.trim(), instruction);
  try {
    await navigator.clipboard.writeText(prompt);
    if (!activeDraft(draft)) return;
    copyFallback.hidden = true;
    imageNotice('コピーしました。ChatGPTやGeminiに貼り付けてください');
  } catch {
    if (!activeDraft(draft)) return;
    copyFallback.value = prompt;
    copyFallback.hidden = false;
    copyFallback.focus();
    copyFallback.select();
    imageNotice('選択した指示文をコピーして、ChatGPTやGeminiに貼り付けてください');
  }
});

function fetchAI(url, options) {
  if (new URLSearchParams(location.search).get('mockai') !== '1' || (url !== openAIURL && !geminiGenerationURL.test(url))) {
    return fetch(url, options);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 200;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d9bf0';
  ctx.fillRect(0, 0, 200, 200);
  const data = canvas.toDataURL('image/png').split(',')[1];
  const payload = url === openAIURL ? { data: [{ b64_json: data }] }
    : { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data } }] } }] };
  return Promise.resolve(new Response(JSON.stringify(payload)));
}

class ImageGenerationError extends Error {}

function responseMessage(status, payload, keyValue) {
  if (status === 401 || status === 403) return '接続キーが正しくないか、利用できる権限がありません';
  if (status === 429) return '利用上限に達しました。少し待ってからお試しください';
  const message = payload?.error?.message;
  if (status >= 400 && status < 500 && typeof message === 'string' && message) {
    const safeMessage = message.split(keyValue).join('****').replace(/\bBearer\s+\S+/gi, '****');
    return '画像を作れませんでした。' + Array.from(safeMessage).slice(0, 100).join('');
  }
  return '画像を作れませんでした。少し待ってからお試しください';
}

async function downloadGeneratedImage(value, signal) {
  try {
    const url = new URL(value);
    // The page's connection policy also applies to generated image URLs.
    if (![location.origin, new URL(openAIURL).origin, new URL(geminiURL).origin].includes(url.origin)) throw new Error();
    const response = await fetch(url, { signal, credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error();
    return await response.blob();
  } catch {
    throw new ImageGenerationError('生成した画像を取り込めませんでした。もう一度お試しください');
  }
}

async function generateImage(settings, prompt, signal) {
  const openai = settings.provider === 'openai';
  const model = savedModel(settings, settings.provider);
  const url = openai ? openAIURL : geminiURL + encodeURIComponent(model) + ':generateContent';
  const response = await fetchAI(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(openai ? { Authorization: 'Bearer ' + settings.key } : { 'x-goog-api-key': settings.key }),
    },
    body: JSON.stringify(openai
      ? { model, prompt, n: 1, size: '1024x1024', quality: 'medium' }
      : { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }),
    signal,
    credentials: 'omit',
    redirect: 'error',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ImageGenerationError(responseMessage(response.status, payload, settings.key));
  if (openai) {
    const image = payload?.data?.[0];
    if (image?.b64_json) {
      const dataUrl = 'data:image/png;base64,' + image.b64_json;
      if (imageURL.test(dataUrl)) return dataUrl;
    } else if (image?.url) {
      return downloadGeneratedImage(image.url, signal);
    }
  } else {
    for (const part of payload?.candidates?.[0]?.content?.parts || []) {
      const inline = part.inlineData || part.inline_data;
      if (!inline?.data) continue;
      const dataUrl = 'data:' + (inline.mimeType || inline.mime_type) + ';base64,' + inline.data;
      if (imageURL.test(dataUrl)) return dataUrl;
    }
  }
  throw new ImageGenerationError('画像が返ってきませんでした。指示を変えてもう一度お試しください');
}

aiGenerate.addEventListener('click', async () => {
  const draft = imageDraft;
  if (!draft || draft.controller) return;
  const instruction = aiPrompt.value.trim();
  if (!instruction) return imageNotice('指示を入れてください');
  if (draft.images.length >= MAX_IMAGES) return imageNotice(imageLimit + '。×で削除してください');
  const settings = readAISettings();
  if (!settings) {
    editSettings.open = true;
    const input = editSettings.querySelector('.ai-key');
    input.scrollIntoView({ block: 'center' });
    input.focus({ preventScroll: true });
    imageNotice('最初に接続キーを1回だけ保存してください。キーがなくても「指示文をコピー」でChatGPTやGeminiにそのまま貼れます');
    return;
  }
  const controller = new AbortController();
  draft.controller = controller;
  const timeout = setTimeout(() => controller.abort(), 120000);
  imageNotice('');
  renderImageEditor();
  try {
    const input = await generateImage(settings, buildPrompt(copy.value.trim(), instruction), controller.signal);
    let dataUrl;
    try {
      dataUrl = await compressImage(input);
    } catch {
      throw new ImageGenerationError('生成した画像を読み込めませんでした。もう一度お試しください');
    }
    controller.signal.throwIfAborted();
    if (appendImage(draft, dataUrl, 'ai', instruction)) imageNotice('画像を追加しました');
  } catch (error) {
    if (!activeDraft(draft)) return;
    if (controller.signal.aborted) imageNotice('画像の生成に時間がかかりすぎました。もう一度お試しください');
    else if (error instanceof ImageGenerationError) imageNotice(error.message);
    else imageNotice('通信できませんでした。電波とキーを確認してください');
  } finally {
    clearTimeout(timeout);
    draft.controller = null;
    if (activeDraft(draft)) renderImageEditor();
  }
});

mountAISettings(editSettings);
init();
