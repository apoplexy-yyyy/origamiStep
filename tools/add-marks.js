// 公開中の作品に、合わせる所の目印（align）を自動でつける
//
//   node tools/add-marks.js [作品のid …]     （id を省くと、js/models の公開中の作品すべて）
//
// 目印は、js/models/<id>.js のいちばん下に書き足す（もう一度動かすと、その部分だけ作り直す）。手順や説明文は変えない。
// 目印を手で消したい・直したいときは、書き足した行を直す。
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
global.window = global;
global.document = { addEventListener() {} };
const load = (f) => (0, eval)(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'editor/suggest']) load(f);
const O = global.Origami, E = O.Engine;
const HEAD = '\n// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）\n';
// 付けない手順（1 から）：袋を開いてつぶす、外へ開く、はみ出した所を折るなど、合わせて折るのではないもの。かぶとの3は、左右の矢印が不ぞろいになる
const SKIP = { kabuto: [3, 6, 7], crane: [4], habatakutori: [4], orihazuru: [4, 18, 25], hakama: [11] };

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ids = process.argv.length > 2 ? process.argv.slice(2) : [...html.matchAll(/js\/models\/([\w-]+)\.js/g)].map((m) => m[1]);
for (const id of ids) {
  const file = path.join(root, 'js/models', id + '.js');
  const src = fs.readFileSync(file, 'utf8'), nl = src.includes('\r\n') ? '\r\n' : '\n';
  const at = src.replace(/\r\n/g, '\n').indexOf(HEAD), base = at < 0 ? src.replace(/\r\n/g, '\n') : src.replace(/\r\n/g, '\n').slice(0, at);
  O.models = [];
  (0, eval)(base);
  const m = O.models.find((x) => x.id === id), c = E.compileModel(m), rows = [], steps = [];
  m.steps.forEach((s, i) => {
    if ((SKIP[id] || []).includes(i + 1) || E.alignOf(s).spots.length) return;
    const r = O.Suggest.markStep(c.shown[i], s);
    if (!r) return;
    steps.push(i + 1);
    (r.folds || [r]).forEach((f, k) => { if (f.align) rows.push([i, k, f.align.from, f.align.to]); });
  });
  if (!rows.length) { console.log(id, '目印なし'); continue; }
  const out = base.replace(/\n*$/, '\n') + HEAD + `(function (O) {
  const m = O.models.find((x) => x.id === '${id}');
  [
${rows.map((r) => '    ' + JSON.stringify(r) + ',').join('\n')}
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);
`;
  // 目印をつけても、形が変わらず、目印が全部使われることを確かめてから書く
  O.models = [];
  (0, eval)(out);
  const c2 = E.compileModel(O.models[0]);
  if (JSON.stringify(c.states) !== JSON.stringify(c2.states)) throw new Error(id + '：形が変わりました');
  const lost = steps.filter((n) => !E.alignOf(O.models[0].steps[n - 1]).spots.length);
  if (lost.length) throw new Error(id + '：使われない目印があります（手順 ' + lost + '）');
  fs.writeFileSync(file, out.replace(/\n/g, nl));
  console.log(id, '手順', steps.join(','));
}
