'use strict';

window.POST_CHECK_LABELS = Object.freeze({
  hearsay: '人から聞いた話のような言い方',
  sourceLine: '「出典：」で始まる行',
  questionEnd: '問いかけで終わる文章',
  longFirstLine: '長い1行目',
  parrot: '相手の投稿と同じ言い回し',
});

window.checkPost = function checkPost(text, rules, opts) {
  const errors = [];
  const warnings = [];
  if (typeof text !== 'string' || !text.trim()) return { errors, warnings };

  const ngWords = rules?.ngWords;
  const checks = rules?.checks;
  if (ngWords?.enabled === true && Array.isArray(ngWords.words)) {
    const matches = [...new Set(ngWords.words.filter(word =>
      typeof word === 'string' && word.trim() && text.includes(word)))];
    if (matches.length) {
      errors.push({ code: 'ng', message: '使わないと決めた言葉'
        + matches.map(word => '「' + word + '」').join('、') + 'が入っています' });
    }
  }
  if (checks?.hearsay === true) {
    const matches = text.match(/(?<!それは)そうです|らしい(?:です)?/g) || [];
    if (matches.length) {
      (matches.length === 1 ? warnings : errors).push({ code: 'hearsay',
        message: '人から聞いた話のような言い方（〜そうです・〜らしい）が入っています。自分が見た・感じた形にすると伝わりやすくなります' });
    }
  }
  if (checks?.sourceLine === true && /^出典[：:]/m.test(text)) {
    warnings.push({ code: 'sourceLine', message: '本文に「出典：」の行があります' });
  }
  if (checks?.questionEnd === true && /(?:[？?]|でしょうか。|ますか。)\s*$/.test(text)) {
    warnings.push({ code: 'questionEnd', message: '問いかけで終わっています' });
  }
  if (checks?.longFirstLine === true && [...text.split(/\r?\n/, 1)[0]].length > 40) {
    warnings.push({ code: 'longFirstLine', message: '1行目が長めです。短く言い切ると目に止まりやすくなります' });
  }
  if (checks?.parrot === true && typeof opts?.origin === 'string') {
    const characters = [...text];
    for (let i = 0; i <= characters.length - 12; i++) {
      if (!opts.origin.includes(characters.slice(i, i + 12).join(''))) continue;
      warnings.push({ code: 'parrot', message: '相手の投稿とほぼ同じ言い回しがあります。自分の言葉や経験を足しましょう' });
      break;
    }
  }
  return { errors, warnings };
};
