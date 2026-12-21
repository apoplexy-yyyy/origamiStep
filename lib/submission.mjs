// 投稿データの形を調べる（サーバーの API と、手元の取り込みツールの両方で使う）
//
// 投稿データ：{ model: { name, startFace, paper, steps } }
//   投稿者が入れるのは、折り方の指定に必要な最低限と、任意の投稿者の名前（author）だけ。手順は js/models/*.js と同じ形（説明文 text はなくてよい）。
//   色・難しさ・説明文・紹介文などは、取り込むときに管理者が決める。

export const LIMITS = { bytes: 100 * 1024, steps: 80, depth: 10, text: 300 };
const STEP_TYPES = ['fold', 'crease', 'collapse', 'flip', 'rotate', 'reverse', 'petal', 'pull', 'squash', 'open', 'sequence', 'decorate'];
// 図（SVG）にそのまま書き込まれる値は、決まった形の文字だけ許す
const COLOR = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;
const PATH_D = /^[MLQCZmlqcz0-9.\s,-]{1,400}$/;
// キー：英数字の名前のほか、tagSides などで使う部分の名前（日本語可）も通す。プロトタイプを書きかえる名前は不可
const KEY = /^[^\s"'<>&\\]{1,24}$/;
const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

function fail(msg) { const e = new Error(msg); e.userError = true; throw e; }
const str = (v, max, name, required) => {
  if (v == null || v === '') { if (required) fail(`${name}を入れてください`); return ''; }
  if (typeof v !== 'string') fail(`${name}の形が正しくありません`);
  if (v.length > max) fail(`${name}が長すぎます（${max}文字まで）`);
  return v.trim();
};

// 手順データの中身：数値・文字・配列・オブジェクトだけ。キーの名前、深さ、文字数を制限する
function checkValue(v, depth, key) {
  if (depth > LIMITS.depth) fail('手順データが深すぎます');
  if (v === null || typeof v === 'boolean') return;
  if (typeof v === 'number') { if (!Number.isFinite(v) || Math.abs(v) > 1e4) fail('手順データに使えない数があります'); return; }
  if (typeof v === 'string') {
    if (v.length > LIMITS.text) fail('手順データの文字が長すぎます');
    if ((key === 'color' || key === 'fill') && !COLOR.test(v)) fail('色の指定が正しくありません');
    if (key === 'd' && !PATH_D.test(v)) fail('描き込みの線の指定が正しくありません');
    return;
  }
  if (Array.isArray(v)) { if (v.length > 200) fail('手順データの項目が多すぎます'); v.forEach((x) => checkValue(x, depth + 1, key)); return; }
  if (typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length > 40) fail('手順データの項目が多すぎます');
    for (const k of keys) {
      if (!KEY.test(k) || BAD_KEYS.includes(k)) fail('手順データに使えない名前があります');
      checkValue(v[k], depth + 1, k);
    }
    return;
  }
  fail('手順データの形が正しくありません');
}

const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 10);

export function validateModel(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('作品データがありません');
  const out = {
    name: str(m.name, 30, '作品名', true),
    author: str(m.author, 20, '投稿者の名前', false),
    startFace: m.startFace === 'back' ? 'back' : 'front',
    paper: Array.isArray(m.paper) && m.paper.length >= 3 && m.paper.length <= 8 && m.paper.every(isPt) ? m.paper : fail('紙の形が正しくありません'),
    steps: m.steps,
  };
  // 作品名はページの見出しやリンクにそのまま出るので、HTML の記号は使えない
  if (/[<>&"'`]/.test(out.name)) fail('作品名に < > & " \' ` は使えません');
  if (/[<>&"'`]/.test(out.author)) fail('投稿者の名前に < > & " \' ` は使えません');
  if (!out.author) delete out.author;
  if (!Array.isArray(m.steps) || !m.steps.length) fail('手順がありません');
  if (m.steps.length > LIMITS.steps) fail(`手順が多すぎます（${LIMITS.steps}手まで）`);
  m.steps.forEach((s, i) => {
    if (!s || typeof s !== 'object' || !STEP_TYPES.includes(s.type)) fail(`手順 ${i + 1} の種類が正しくありません`);
    checkValue(s, 0, '');
  });
  return out;
}

export function validateSubmission(body) {
  if (!body || typeof body !== 'object') fail('データがありません');
  return { model: validateModel(body.model) };
}
