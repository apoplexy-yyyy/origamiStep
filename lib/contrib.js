// GitHub のプルリクエストで送られた作品（contrib/<作品のid>.json）を読みこむ。
// ページの生成（tools/build-pages.js）と、プルリクエストの検査（tools/check-contrib.js）の両方で使う。
//
// ファイルの形（投稿ページの「GitHub 用のファイルを保存」で作れる）：
//   { "model": { "name", "author"?, "startFace", "paper": [[x,y],...], "steps": [...] },
//     "page"?:  { "level"?, "time"?, "paperText"?, "desc"?, "intro"?, "points"?, "faq"?, "finishText"?, "color"? } }
// page を省いた欄は、折り方から自動で作る（js/editor/autopage.js）。
// 投稿者の名前は、GitHub のアカウント名（tools/contrib-authors.js が調べ、環境変数 CONTRIB_AUTHORS_FILE のファイルで渡す）。
// そのファイルがないとき（手元での確認）だけ、model.author を使う。
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const DIR = path.join(root, 'contrib');
const ID = /^[a-z][a-z0-9-]{1,30}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

// エンジンと、文章を自動で作る部品を読みこむ（ブラウザ用のファイルを、そのまま node で動かす）
function origami() {
  const O = global.Origami;
  if (O && O.Engine && O.AutoPage) return O;
  global.window = global;
  for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'editor/autopage']) {
    // eslint-disable-next-line no-eval
    (0, eval)(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
  }
  return global.Origami;
}

function userError(msg) { const e = new Error(msg); e.userError = true; return e; }

// ページの文章：HTML の記号は使えない。長さも制限する
function text(v, max, name) {
  if (typeof v !== 'string' || !v.trim()) throw userError(`page.${name} は文字で書いてください`);
  if (v.length > max) throw userError(`page.${name} が長すぎます（${max}文字まで）`);
  if (/[<>]/.test(v)) throw userError(`page.${name} に < > は使えません`);
  return v.trim();
}
function list(v, max, name, pair) {
  if (!Array.isArray(v) || v.length > max) throw userError(`page.${name} は ${max} 個までの並びで書いてください`);
  return v.map((x, i) => pair
    ? (Array.isArray(x) && x.length === 2 ? [text(x[0], 60, `${name}[${i}][0]`), text(x[1], 400, `${name}[${i}][1]`)] : (() => { throw userError(`page.${name}[${i}] は ["見出し", "本文"] の形で書いてください`); })())
    : text(x, 400, `${name}[${i}]`));
}
function readPage(p) {
  if (p == null) return {};
  if (typeof p !== 'object' || Array.isArray(p)) throw userError('page の形が正しくありません');
  const known = ['level', 'time', 'paperText', 'desc', 'intro', 'points', 'faq', 'finishText', 'color'];
  for (const k of Object.keys(p)) if (!known.includes(k)) throw userError(`page.${k} は使えない項目です（使えるのは ${known.join('・')}）`);
  const out = {};
  if (p.level != null) { if (![1, 2, 3].includes(p.level)) throw userError('page.level は 1・2・3 のどれかにしてください'); out.level = p.level; }
  if (p.time != null) { out.time = text(p.time, 20, 'time'); if (/[&"']/.test(out.time)) throw userError('page.time に & " \' は使えません'); }
  if (p.paperText != null) out.paperText = text(p.paperText, 60, 'paperText');
  if (p.desc != null) out.desc = text(p.desc, 200, 'desc');
  if (p.finishText != null) out.finishText = text(p.finishText, 60, 'finishText');
  if (p.color != null) { if (typeof p.color !== 'string' || !COLOR.test(p.color)) throw userError('page.color は #e05a47 のような6けたの色で書いてください'); out.color = p.color; }
  if (p.intro != null) out.intro = list(p.intro, 6, 'intro', false);
  if (p.points != null) out.points = list(p.points, 10, 'points', true);
  if (p.faq != null) out.faq = list(p.faq, 10, 'faq', true);
  return out;
}

// 1つのファイルを読み、作品データ（js/models と同じ形）とページの文章を返す。おかしなところがあれば userError を投げる
function readOne(file, reserved, authors) {
  const id = path.basename(file, '.json');
  if (!ID.test(id)) throw userError('ファイル名（作品のid）は、英小文字で始まる英小文字・数字・ハイフン（2〜31文字）にしてください。例：contrib/penguin.json');
  if (reserved.includes(id)) throw userError(`「${id}」は、すでにサイトで使っている名前です。別のファイル名にしてください`);
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw userError('JSON として読めませんでした：' + e.message); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw userError('ファイルの形が正しくありません');
  for (const k of Object.keys(raw)) if (!['model', 'page'].includes(k)) throw userError(`「${k}」は使えない項目です（使えるのは model と page）`);
  const { validateModel } = require('./submission.mjs');
  const sub = validateModel(raw.model);
  const pg = readPage(raw.page);

  const O = origami();
  // 投稿者：GitHub のアカウント名があればそれを使う
  const gh = authors && Object.prototype.hasOwnProperty.call(authors, id);
  sub.author = gh ? authors[id] : sub.author;
  if (!sub.author) delete sub.author;
  const auto = O.AutoPage.build(sub);
  const steps = sub.steps.map((st) => Object.assign({ text: O.Engine.autoText(st) }, st));
  const model = {
    id, name: sub.name, level: pg.level || auto.level, color: pg.color || '#e05a47',
    description: pg.desc || auto.desc, finishText: pg.finishText || auto.finishText,
    startFace: sub.startFace, paper: sub.paper, steps,
  };
  let compiled;
  try { compiled = O.Engine.compileModel(model); } catch (e) {
    // 折れなければ「手順n: …」のエラーになる。直すときの手がかりに、その手順の直前の形を付けておく
    const mm = /手順(\d+): /.exec(e.message);
    if (mm) {
      const k = +mm[1] - 1;
      try { e.before = O.Engine.compileModel(Object.assign({}, model, { steps: steps.slice(0, k) })).shown[k]; e.stepNo = k + 1; } catch (e2) { /* なし */ }
    }
    throw e;
  }
  const page = {
    id, name: model.name, author: sub.author || '', authorUrl: gh && sub.author ? 'https://github.com/' + sub.author : '', level: model.level, steps: steps.length,
    time: pg.time || auto.time, paperText: pg.paperText || auto.paperText, desc: model.description,
    intro: pg.intro || auto.intro, points: pg.points || auto.points, faq: pg.faq || auto.faq,
  };
  return { id, file, model, page, compiled };
}

// サイトですでに使っている名前（作品・ページ）。contrib の作品はこれと重ならないようにする
function reservedIds() {
  const ids = ['index', 'about', 'contact', 'privacy', 'submit', 'admin', 'sitemap', 'contrib'];
  for (const f of fs.readdirSync(path.join(root, 'js', 'models'))) if (f.endsWith('.js')) ids.push(f.slice(0, -3));
  const sub = path.join(root, 'tools', 'submitted.json');
  if (fs.existsSync(sub)) for (const e of JSON.parse(fs.readFileSync(sub, 'utf8'))) ids.push(e.id);
  return ids;
}

function files() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(DIR, f));
}

// すべて読む。ひとつでもおかしければ、まとめてエラーにする
function loadAll(reserved) {
  reserved = (reserved || []).concat(reservedIds());
  const af = process.env.CONTRIB_AUTHORS_FILE;
  const authors = af && fs.existsSync(af) ? JSON.parse(fs.readFileSync(af, 'utf8')) : null;
  const out = [], errors = [], failed = [];
  for (const f of files()) {
    try { out.push(readOne(f, reserved.concat(out.map((w) => w.id)), authors)); } catch (e) {
      errors.push(`contrib/${path.basename(f)}：${e.userError ? '' : '（折れませんでした）'}${e.message}`);
      if (e.before) failed.push({ file: path.basename(f), stepNo: e.stepNo, before: e.before });
    }
  }
  return { works: out, errors, failed };
}

// 作品データを、ページが読みこむスクリプトにする
function modelScript(w) {
  return `// contrib/${w.id}.json から自動で作ったファイル（直接書きかえない）\n` +
    `(function (O) {\n  (O.models = O.models || []).push(${JSON.stringify(w.model, null, 2).replace(/\n/g, '\n  ')});\n})(window.Origami = window.Origami || {});\n`;
}

module.exports = { DIR, files, readOne, loadAll, modelScript, reservedIds };
